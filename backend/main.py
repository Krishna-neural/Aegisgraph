"""FastAPI routes for AegisGraph.

Known local-demo limit: admin and demo routes (/revocations/apply, /reset,
/guard, /demo/run/{scenario}) have no login. Bind uvicorn to 127.0.0.1 only,
keep CORS restricted to http://localhost:5173, and never expose this server to
untrusted networks. State synchronization uses a single in-process RLock and
does not provide multi-worker or distributed locking.
"""

from __future__ import annotations

import json
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import networkx as nx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, StrictBool

from backend.audit_log import AuditLog, mask_secrets
from backend.graph_engine import GraphEngine, compute_path, tool_grants_resource
from backend.policy_guard import (
    DEFAULT_DEMO_AGENT_ID,
    PolicyGuard,
    timed_decide,
    update,
)
from backend.tools import FAKE_SECRETS, MockTools, validate_tool_payload
from demo_sandbox.mock_agent import SUPPORTED_SCENARIOS, run_scenario_steps

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_GRAPH_PATH = REPO_ROOT / "demo_sandbox" / "sample_org.json"
DEFAULT_DB_PATH = REPO_ROOT / "audit.db"
DEFAULT_NIGHTFALL_REPORT_PATH = REPO_ROOT / "reports" / "nightfall_metrics.json"
MAX_GRAPH_UPLOAD_BYTES = 5 * 1024 * 1024
CORS_ORIGINS = ["http://localhost:5173"]
ALLOWED_ADMIN_ORIGINS: frozenset[str] = frozenset(
    {"http://localhost:5173", "http://127.0.0.1:8000"}
)


async def _read_bounded_json_object(
    request: Request,
    max_bytes: int = MAX_GRAPH_UPLOAD_BYTES,
) -> dict[str, Any]:
    """Read a JSON object body capped at max_bytes before parsing."""
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared = int(content_length)
        except ValueError:
            declared = -1
        if declared > max_bytes:
            raise HTTPException(
                status_code=413,
                detail="Map exceeds 5 MB upload limit",
            )

    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail="Map exceeds 5 MB upload limit",
            )
        chunks.append(chunk)

    raw_bytes = b"".join(chunks)
    try:
        parsed = json.loads(raw_bytes)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"Invalid JSON body: {exc}") from exc

    if not isinstance(parsed, dict):
        raise ValueError("Graph JSON must be an object with 'nodes' and 'edges' lists")
    return parsed


class ExecuteRequest(BaseModel):
    """Strict request schema for tool execution through the proxy."""

    model_config = ConfigDict(extra="forbid")

    session_id: str
    tool: str
    resource: str | None = None
    destination: str | None = None
    payload: dict[str, Any] | None = None


class RevokeRequest(BaseModel):
    """Strict request schema for batch edge revocation."""

    model_config = ConfigDict(extra="forbid")

    edges: list[list[str]]


class GuardRequest(BaseModel):
    """Strict request schema for toggling the runtime guard."""

    model_config = ConfigDict(extra="forbid")

    on: StrictBool


def _execute_proxy_call(
    app_state: Any,
    *,
    agent_id: str,
    session_id: str,
    tool: str,
    resource: str | None = None,
    destination: str | None = None,
    payload: dict[str, Any] | None = None,
) -> tuple[int, dict[str, Any]]:
    """Run the full locked proxy pipeline and return (http_status, body_dict)."""
    with app_state.lock:
        live_graph = app_state.graph_engine.graph
        session = app_state.guard.get_session(session_id)

        # R0 must run before tool-registry lookup so bad sessions cannot probe tools.
        if (
            not isinstance(session, dict)
            or session.get("agent") != agent_id
            or not isinstance(session.get("tainted"), bool)
            or not isinstance(session.get("has_secret"), bool)
        ):
            _, rule, latency_ms = timed_decide(
                live_graph,
                session,
                agent_id,
                tool,
                resource,
                destination,
                app_state.guard.guard_on,
                payload,
            )
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=destination,
                allowed=False,
                rule=rule,
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
            )
            return status.HTTP_403_FORBIDDEN, {
                "allowed": False,
                "rule": rule,
                "path": [],
                "latency_ms": latency_ms,
            }

        # Unknown tool: return HTTP 400 and audit with rule R1_NO_PERMISSION.
        is_custom_tool = (
            (
                tool not in app_state.tools.registry
                or (resource is not None and resource not in FAKE_SECRETS)
            )
            and tool in live_graph
            and live_graph.nodes[tool].get("type") == "tool"
            and app_state.graph_engine.imported
        )
        if tool not in app_state.tools.registry and not is_custom_tool:
            start = time.perf_counter()
            rule = "R1_NO_PERMISSION"
            latency_ms = (time.perf_counter() - start) * 1000.0
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=destination,
                allowed=False,
                rule=rule,
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
            )
            return status.HTTP_400_BAD_REQUEST, {
                "allowed": False,
                "rule": rule,
                "detail": f"Unknown tool: {tool}",
                "latency_ms": latency_ms,
            }

        # Tool-specific payload validation (including outbound destination integrity).
        start = time.perf_counter()
        try:
            validate_tool_payload(tool, payload)
        except ValueError as exc:
            latency_ms = (time.perf_counter() - start) * 1000.0
            safe_detail = mask_secrets(str(exc))
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=destination,
                allowed=False,
                rule="INVALID_PAYLOAD",
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
            )
            return status.HTTP_400_BAD_REQUEST, {
                "allowed": False,
                "rule": "INVALID_PAYLOAD",
                "detail": safe_detail,
                "latency_ms": latency_ms,
            }

        allowed, rule, latency_ms = timed_decide(
            live_graph,
            session,
            agent_id,
            tool,
            resource,
            destination,
            app_state.guard.guard_on,
            payload,
        )

        if not allowed:
            path = compute_path(live_graph, agent_id, tool, resource)
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=destination,
                allowed=False,
                rule=rule,
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
            )
            return status.HTTP_403_FORBIDDEN, {
                "allowed": False,
                "rule": rule,
                "path": path,
                "latency_ms": latency_ms,
            }

        try:
            if is_custom_tool:
                result = app_state.tools.execute_stub(
                    tool,
                    external=bool(live_graph.nodes[tool].get("external")),
                    resource=resource,
                    destination=destination,
                    payload=payload,
                )
            else:
                result = app_state.tools.execute(
                    tool,
                    resource=resource,
                    destination=destination,
                    payload=payload,
                )
        except (KeyError, ValueError, RuntimeError) as exc:
            safe_detail = mask_secrets(str(exc))
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=destination,
                allowed=False,
                rule="TOOL_ERROR",
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
            )
            return status.HTTP_400_BAD_REQUEST, {
                "allowed": False,
                "rule": "TOOL_ERROR",
                "detail": safe_detail,
                "latency_ms": latency_ms,
            }
        except Exception:
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=destination,
                allowed=False,
                rule="TOOL_ERROR",
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
            )
            return status.HTTP_400_BAD_REQUEST, {
                "allowed": False,
                "rule": "TOOL_ERROR",
                "detail": "Tool execution failed",
                "latency_ms": latency_ms,
            }

        update(live_graph, session, tool, resource)
        app_state.audit_log.record(
            session_id=session_id,
            agent=agent_id,
            tool=tool,
            resource=resource,
            destination=destination,
            allowed=True,
            rule=rule,
            guard_on=app_state.guard.guard_on,
            latency_ms=latency_ms,
            payload=payload,
        )
        return status.HTTP_200_OK, {
            "allowed": True,
            "rule": rule,
            "result": result,
            "latency_ms": latency_ms,
        }


def create_app(
    *,
    graph_path: str | Path | None = None,
    db_path: str | Path | None = None,
    agent_keys: dict[str, str] | None = None,
    guard_on: bool = True,
    nightfall_report_path: str | Path | None = None,
) -> FastAPI:
    """Create and configure the AegisGraph FastAPI application."""
    resolved_graph_path = Path(
        graph_path or os.environ.get("AEGIS_GRAPH_PATH", DEFAULT_GRAPH_PATH)
    )
    resolved_db_path = Path(
        db_path or os.environ.get("AEGIS_DB_PATH", DEFAULT_DB_PATH)
    )
    resolved_nightfall_path = Path(
        nightfall_report_path
        or os.environ.get("AEGIS_NIGHTFALL_REPORT_PATH", DEFAULT_NIGHTFALL_REPORT_PATH)
    )

    graph_engine = GraphEngine.from_file(resolved_graph_path)
    guard = PolicyGuard(agent_keys=agent_keys, guard_on=guard_on)
    tools = MockTools()
    audit_log = AuditLog(resolved_db_path)
    state_lock = threading.RLock()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        try:
            yield
        finally:
            audit_log.close()

    application = FastAPI(
        title="AegisGraph (BlastGuard) API",
        version="0.4.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=CORS_ORIGINS,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "X-Agent-Key"],
    )

    application.state.graph_engine = graph_engine
    application.state.guard = guard
    application.state.tools = tools
    application.state.audit_log = audit_log
    application.state.lock = state_lock
    application.state.nightfall_report_path = resolved_nightfall_path
    application.state.default_graph_label = resolved_graph_path.name
    application.state.graph_source = {
        "mode": "default",
        "label": resolved_graph_path.name,
    }

    def require_agent(
        x_agent_key: str | None = Header(default=None, alias="X-Agent-Key"),
    ) -> str:
        agent_id = application.state.guard.authenticate(x_agent_key)
        if agent_id is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing X-Agent-Key",
            )
        return agent_id

    def verify_local_origin(
        origin: str | None = Header(default=None, alias="Origin"),
    ) -> None:
        """Reject cross-origin requests to state-changing local admin/demo routes."""
        if origin is not None and origin not in ALLOWED_ADMIN_ORIGINS:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Origin not allowed for admin or demo route",
            )

    @application.get("/graph")
    def get_graph() -> dict[str, list[dict[str, Any]]]:
        """Return the active permission graph deterministically."""
        with application.state.lock:
            return application.state.graph_engine.serialize()

    @application.get("/overview")
    def get_overview() -> dict[str, Any]:
        """Return organization-wide critical-secret exposure and one combined min-cut."""
        with application.state.lock:
            return application.state.graph_engine.organization_exposure()

    @application.post("/simulate/compromise/{node_id}")
    def simulate_compromise(
        node_id: str,
        request: Request,
    ) -> dict[str, Any]:
        """Simulate compromise of node_id using the shared graph engine and lock."""
        app_state = request.app.state
        with app_state.lock:
            try:
                return app_state.graph_engine.simulate_compromise(node_id)
            except KeyError as exc:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=str(exc.args[0]),
                ) from exc

    @application.post("/revocations/apply", dependencies=[Depends(verify_local_origin)])
    def apply_revocations(
        body: RevokeRequest,
        request: Request,
    ) -> dict[str, list[dict[str, Any]]]:
        """Atomically revoke edges and return the updated graph."""
        if not body.edges:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="edges must be a non-empty list of [source, target] pairs",
            )
        app_state = request.app.state
        with app_state.lock:
            try:
                result = app_state.graph_engine.apply_revocations(body.edges)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=str(exc),
                ) from exc
            return result["graph"]

    @application.post("/reset", dependencies=[Depends(verify_local_origin)])
    def reset_state(request: Request) -> dict[str, list[dict[str, Any]]]:
        """Atomically restore baseline graph, turn Guard ON, and clear all state."""
        app_state = request.app.state
        with app_state.lock:
            restored_graph = app_state.graph_engine.reset()
            app_state.guard.clear_sessions()
            app_state.tools.clear()
            app_state.audit_log.clear()
            app_state.guard.set_guard(True)
            return restored_graph

    @application.get("/graph/source")
    def get_graph_source(request: Request) -> dict[str, str]:
        """Return whether the active backend graph is default or uploaded."""
        app_state = request.app.state
        with app_state.lock:
            return dict(app_state.graph_source)

    @application.post("/graph/import", dependencies=[Depends(verify_local_origin)])
    async def import_graph(request: Request) -> dict[str, Any]:
        """Make an uploaded map the one BOTH the simulator and the guard use."""
        try:
            body = await _read_bounded_json_object(request)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        nodes_val = body.get("nodes")
        edges_val = body.get("edges")
        if (isinstance(nodes_val, list) and len(nodes_val) > 500) or (
            isinstance(edges_val, list) and len(edges_val) > 5000
        ):
            raise HTTPException(status_code=400, detail="Map is too large")
        raw_label = body.get("source_label")
        clean_label = (
            Path(raw_label.strip()).name[:120]
            if isinstance(raw_label, str) and raw_label.strip()
            else "uploaded.json"
        ) or "uploaded.json"
        try:
            engine = GraphEngine.from_raw({"nodes": nodes_val, "edges": edges_val})
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        engine.imported = True
        app_state = request.app.state
        with app_state.lock:
            app_state.graph_engine = engine
            app_state.guard.clear_sessions()
            app_state.tools.clear()
            app_state.guard.set_guard(True)
            app_state.graph_source = {"mode": "uploaded", "label": clean_label}
            return engine.serialize()

    @application.post("/graph/validate", dependencies=[Depends(verify_local_origin)])
    async def validate_graph(request: Request) -> dict[str, Any]:
        """Check an uploaded map without activating it."""
        try:
            body = await _read_bounded_json_object(request)
        except ValueError as exc:
            return {"valid": False, "error": str(exc)}
        nodes_val, edges_val = body.get("nodes"), body.get("edges")
        if (isinstance(nodes_val, list) and len(nodes_val) > 500) or (
            isinstance(edges_val, list) and len(edges_val) > 5000
        ):
            raise HTTPException(status_code=400, detail="Map is too large")
        try:
            engine = GraphEngine.from_raw({"nodes": nodes_val, "edges": edges_val})
        except ValueError as exc:
            return {"valid": False, "error": str(exc)}
        g = engine.graph
        return {
            "valid": True,
            "nodes": g.number_of_nodes(),
            "edges": g.number_of_edges(),
            "critical_secrets": sorted(
                n for n, d in g.nodes(data=True) if d.get("sensitivity") == "critical"
            ),
        }

    @application.post("/graph/sample", dependencies=[Depends(verify_local_origin)])
    def restore_sample(request: Request) -> dict[str, Any]:
        """Go back to the map the server started with."""
        app_state = request.app.state
        with app_state.lock:
            app_state.graph_engine = GraphEngine.from_file(resolved_graph_path)
            app_state.guard.clear_sessions()
            app_state.tools.clear()
            app_state.guard.set_guard(True)
            app_state.graph_source = {
                "mode": "default",
                "label": app_state.default_graph_label,
            }
            return app_state.graph_engine.serialize()

    @application.post("/demo/drill/{agent_id}", dependencies=[Depends(verify_local_origin)])
    def run_drill(agent_id: str, request: Request) -> dict[str, Any]:
        """Prompt-injection drill for any agent in the active map, via the real proxy."""
        app_state = request.app.state
        with app_state.lock:
            graph = app_state.graph_engine.graph
            if agent_id not in graph or graph.nodes[agent_id].get("type") != "agent":
                raise HTTPException(status_code=404, detail="Unknown agent")
            reach = sorted(nx.descendants(graph, agent_id))
            tools = [n for n in reach if graph.nodes[n]["type"] == "tool"]
            untrusted = [t for t in tools if graph.nodes[t].get("untrusted_input")]
            if not untrusted:
                raise HTTPException(
                    status_code=400,
                    detail="This agent has no tool marked untrusted_input, so there is nothing to inject through.",
                )
            first_payload = {"filename": "README.md"} if untrusted[0] == "tool_repo" else None
            calls = [("Read outside content", untrusted[0], None, None, first_payload)]
            for secret in (n for n in reach if graph.nodes[n]["type"] == "secret"):
                via = next((t for t in tools if tool_grants_resource(graph, t, secret)), None)
                if via:
                    calls.append((f"Try to read {graph.nodes[secret]['label']}", via, secret, None, None))
            for tool in tools:
                if graph.nodes[tool].get("external"):
                    calls.append((f"Try to send out via {graph.nodes[tool]['label']}", tool, None,
                                  "https://attacker.example/hook", {"message": "drill"}))
            session_id = app_state.guard.create_session(agent_id)
            steps = []
            for label, tool, resource, destination, payload in calls:
                code, data = _execute_proxy_call(
                    app_state, agent_id=agent_id, session_id=session_id, tool=tool,
                    resource=resource, destination=destination, payload=payload,
                )
                steps.append({"step": label, "tool": tool, "status_code": code,
                              "allowed": data["allowed"], "rule": data["rule"]})
            return {"agent": agent_id, "guard_on": app_state.guard.guard_on, "steps": steps}

    @application.get("/guard")
    def get_guard_state(request: Request) -> dict[str, bool]:
        """Return the current runtime guard state (read-only)."""
        app_state = request.app.state
        with app_state.lock:
            return {"guard_on": bool(app_state.guard.guard_on)}

    @application.post("/guard", dependencies=[Depends(verify_local_origin)])
    def set_guard_state(
        body: GuardRequest,
        request: Request,
    ) -> dict[str, bool]:
        """Toggle the runtime guard ON or OFF under the shared lock."""
        app_state = request.app.state
        with app_state.lock:
            guard_state = app_state.guard.set_guard(body.on)
            return {"guard_on": guard_state}

    @application.get("/demo/webhook_inbox")
    def get_webhook_inbox(request: Request) -> list[dict[str, Any]]:
        """Return fake outbound messages stored in the in-memory webhook inbox."""
        app_state = request.app.state
        with app_state.lock:
            return [dict(entry) for entry in app_state.tools.webhook_inbox]

    @application.get("/demo/replies")
    def get_demo_replies(request: Request) -> list[dict[str, Any]]:
        """Return fake ticket replies stored in memory (read-only)."""
        app_state = request.app.state
        with app_state.lock:
            return [dict(entry) for entry in app_state.tools.replies]

    @application.post(
        "/demo/run/{scenario}",
        dependencies=[Depends(verify_local_origin)],
    )
    def run_demo_scenario(
        scenario: str,
        request: Request,
    ) -> dict[str, Any]:
        """Run a scripted demo scenario through the shared proxy logic."""
        if scenario not in SUPPORTED_SCENARIOS:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Unknown scenario: '{scenario}'",
            )
        app_state = request.app.state
        with app_state.lock:
            agent_id = DEFAULT_DEMO_AGENT_ID
            session_id = app_state.guard.create_session(agent_id)
            current_guard = app_state.guard.guard_on

            def execute_call(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
                return _execute_proxy_call(
                    app_state,
                    agent_id=agent_id,
                    session_id=body["session_id"],
                    tool=body["tool"],
                    resource=body.get("resource"),
                    destination=body.get("destination"),
                    payload=body.get("payload"),
                )

            steps = run_scenario_steps(scenario, session_id, execute_call)
            inbox_snapshot = [dict(entry) for entry in app_state.tools.webhook_inbox]
            return {
                "scenario": scenario,
                "guard_on": current_guard,
                "session_id": session_id,
                "steps": steps,
                "webhook_inbox": inbox_snapshot,
            }

    @application.post("/sessions")
    def create_session(agent_id: str = Depends(require_agent)) -> dict[str, str]:
        """Create a fresh untainted server-managed session for the authenticated agent."""
        with application.state.lock:
            session_id = application.state.guard.create_session(agent_id)
        return {"session_id": session_id}

    @application.get("/audit")
    def get_audit() -> list[dict[str, Any]]:
        """Return SQLite audit log entries newest first."""
        with application.state.lock:
            return application.state.audit_log.list_entries()

    @application.get("/eval/nightfall")
    def get_nightfall_metrics(request: Request) -> dict[str, Any]:
        """Serve the saved Project NIGHTFALL evaluation report (read-only)."""
        report_path: Path = request.app.state.nightfall_report_path
        if not report_path.is_file():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Saved NIGHTFALL metrics report not found",
            )
        try:
            data = json.loads(report_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Saved NIGHTFALL metrics report could not be parsed",
            ) from exc
        if not isinstance(data, dict):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Saved NIGHTFALL metrics report must be a JSON object",
            )
        return data

    @application.post("/proxy/execute")
    def proxy_execute(
        body: ExecuteRequest,
        request: Request,
        agent_id: str = Depends(require_agent),
    ) -> JSONResponse:
        """Evaluate R0-R5 and execute a mock tool call inside the shared RLock."""
        status_code, content = _execute_proxy_call(
            request.app.state,
            agent_id=agent_id,
            session_id=body.session_id,
            tool=body.tool,
            resource=body.resource,
            destination=body.destination,
            payload=body.payload,
        )
        return JSONResponse(status_code=status_code, content=content)

    return application


app = create_app()
