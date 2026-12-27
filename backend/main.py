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
import secrets
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import networkx as nx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, StrictBool

from backend.audit_log import AuditLog, mask_secrets
from backend.simulation_audit import SimulationAuditStore
from backend.studio_routes import build_studio_router
from backend.studio_store import StudioStore
from backend.graph_engine import (
    GraphEngine,
    compute_path,
    tool_grants_resource,
    tool_reaches_secret,
)
from backend.policy_guard import (
    DEFAULT_DEMO_AGENT_ID,
    PolicyGuard,
    timed_decide_with_reason,
    update,
)
from backend.tools import FAKE_SECRETS, MockTools, validate_tool_payload
from demo_sandbox.mock_agent import SUPPORTED_SCENARIOS, run_scenario_steps

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_GRAPH_PATH = REPO_ROOT / "demo_sandbox" / "sample_org.json"
DEFAULT_DB_PATH = REPO_ROOT / "audit.db"
DEFAULT_NIGHTFALL_REPORT_PATH = REPO_ROOT / "reports" / "nightfall_metrics.json"
DEFAULT_DASHBOARD_URL = "http://localhost:5173"
MAX_GRAPH_UPLOAD_BYTES = 5 * 1024 * 1024
CORS_ORIGINS = ["http://localhost:5173"]
ALLOWED_ADMIN_ORIGINS: frozenset[str] = frozenset(
    {"http://localhost:5173", "http://127.0.0.1:8000"}
)


def load_admin_token() -> str:
    """Load admin token from AEGIS_ADMIN_TOKEN, or generate a random local token.

    Does NOT load .env automatically. If AEGIS_ADMIN_TOKEN is set in the
    environment, it must be a non-empty string; otherwise ValueError is raised.
    """
    if "AEGIS_ADMIN_TOKEN" not in os.environ:
        return secrets.token_urlsafe(32)
    token = os.environ["AEGIS_ADMIN_TOKEN"].strip()
    if not token:
        raise ValueError("AEGIS_ADMIN_TOKEN must be a non-empty string")
    return token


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
    event_source: str = "runtime",
) -> tuple[int, dict[str, Any]]:
    """Run the full locked proxy pipeline and return (http_status, body_dict)."""
    with app_state.lock:
        live_graph = app_state.graph_engine.graph
        graph_label = str(app_state.graph_source.get("label", "unknown"))
        graph_hash = app_state.graph_engine.graph_hash()
        session = app_state.guard.get_session(session_id)

        # R0 must run before tool-registry lookup so bad sessions cannot probe tools.
        if (
            not isinstance(session, dict)
            or session.get("agent") != agent_id
            or not isinstance(session.get("tainted"), bool)
            or not isinstance(session.get("has_secret"), bool)
        ):
            _, rule, reason, latency_ms = timed_decide_with_reason(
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
                graph_label=graph_label,
                graph_hash=graph_hash,
                event_source=event_source,
                reason=reason,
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
                graph_label=graph_label,
                graph_hash=graph_hash,
                event_source=event_source,
            )
            return status.HTTP_400_BAD_REQUEST, {
                "allowed": False,
                "rule": rule,
                "detail": f"Unknown tool: {tool}",
                "latency_ms": latency_ms,
            }

        # Tool-specific payload validation (including outbound destination integrity
        # for every graph-defined tool marked external=true, regardless of Guard state).
        is_external_tool = tool in live_graph and bool(
            live_graph.nodes[tool].get("external")
        )
        evaluated_destination = destination
        start = time.perf_counter()
        try:
            validate_tool_payload(tool, payload, external=is_external_tool)
        except ValueError as exc:
            latency_ms = (time.perf_counter() - start) * 1000.0
            safe_detail = mask_secrets(str(exc))
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=evaluated_destination,
                allowed=False,
                rule="INVALID_PAYLOAD",
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
                graph_label=graph_label,
                graph_hash=graph_hash,
                event_source=event_source,
            )
            return status.HTTP_400_BAD_REQUEST, {
                "allowed": False,
                "rule": "INVALID_PAYLOAD",
                "detail": safe_detail,
                "latency_ms": latency_ms,
            }

        allowed, rule, reason, latency_ms = timed_decide_with_reason(
            live_graph,
            session,
            agent_id,
            tool,
            resource,
            evaluated_destination,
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
                destination=evaluated_destination,
                allowed=False,
                rule=rule,
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
                graph_label=graph_label,
                graph_hash=graph_hash,
                event_source=event_source,
                reason=reason,
            )
            return status.HTTP_403_FORBIDDEN, {
                "allowed": False,
                "rule": rule,
                "path": path,
                "latency_ms": latency_ms,
            }

        tool_attrs = live_graph.nodes[tool]
        is_private_tool = bool(tool_attrs.get("private_data"))
        is_scoped_private = is_private_tool and bool(tool_attrs.get("scoped_to_sender"))
        bound_sender = (
            session.get("sender")
            if not session.get("sender_conflict", False)
            else None
        )

        try:
            if is_custom_tool:
                result = app_state.tools.execute_stub(
                    tool,
                    external=is_external_tool,
                    resource=resource,
                    destination=evaluated_destination,
                    payload=payload,
                    bound_sender=bound_sender,
                    private_data=is_private_tool,
                    scoped_to_sender=is_scoped_private,
                )
            elif tool == "tool_customer_lookup":
                result = app_state.tools.execute(
                    tool,
                    resource=resource,
                    destination=evaluated_destination,
                    payload=payload,
                    bound_sender=bound_sender,
                )
            else:
                result = app_state.tools.execute(
                    tool,
                    resource=resource,
                    destination=evaluated_destination,
                    payload=payload,
                )
            if (
                is_external_tool
                and resource is None
                and isinstance(result, dict)
                and "destination" in result
                and result["destination"] != evaluated_destination
            ):
                raise RuntimeError(
                    "Outbound destination mismatch between policy evaluation and tool execution"
                )
        except (KeyError, ValueError, RuntimeError) as exc:
            safe_detail = mask_secrets(str(exc))
            app_state.audit_log.record(
                session_id=session_id,
                agent=agent_id,
                tool=tool,
                resource=resource,
                destination=evaluated_destination,
                allowed=False,
                rule="TOOL_ERROR",
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
                graph_label=graph_label,
                graph_hash=graph_hash,
                event_source=event_source,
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
                destination=evaluated_destination,
                allowed=False,
                rule="TOOL_ERROR",
                guard_on=app_state.guard.guard_on,
                latency_ms=latency_ms,
                payload=payload,
                graph_label=graph_label,
                graph_hash=graph_hash,
                event_source=event_source,
            )
            return status.HTTP_400_BAD_REQUEST, {
                "allowed": False,
                "rule": "TOOL_ERROR",
                "detail": "Tool execution failed",
                "latency_ms": latency_ms,
            }

        envelope_sender = (
            result.get("author")
            if tool == "tool_ticket" and isinstance(result, dict)
            else None
        )
        update(live_graph, session, tool, resource, envelope_sender=envelope_sender)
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
            graph_label=graph_label,
            graph_hash=graph_hash,
            event_source=event_source,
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
    admin_token: str | None = None,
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
    if admin_token is None:
        resolved_admin_token = load_admin_token()
    elif not isinstance(admin_token, str) or not admin_token.strip():
        raise ValueError("admin_token must be a non-empty string")
    else:
        resolved_admin_token = admin_token.strip()

    graph_engine = GraphEngine.from_file(resolved_graph_path)
    guard = PolicyGuard(agent_keys=agent_keys, guard_on=guard_on)
    tools = MockTools()
    audit_log = AuditLog(resolved_db_path)
    sim_audit = SimulationAuditStore(resolved_db_path)
    studio = StudioStore(sim_audit_store=sim_audit, db_path=resolved_db_path)
    graph_source = {
        "mode": "default",
        "label": resolved_graph_path.name,
    }
    last_ver = studio.get_last_activated_version()
    if last_ver is not None:
        try:
            restored_engine = GraphEngine.from_raw(last_ver["graph"])
            restored_engine.imported = True
            graph_engine = restored_engine
            graph_source = {
                "mode": "uploaded",
                "label": last_ver["graph_label"],
            }
        except ValueError as exc:
            studio._warn(
                f"Failed to restore last activated version '{last_ver.get('graph_version_id')}': {exc}"
            )
            studio.clear_last_activated()
    state_lock = threading.RLock()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        dashboard_url = os.environ.get(
            "AEGIS_DASHBOARD_URL", DEFAULT_DASHBOARD_URL
        ).rstrip("/")
        print(
            f"AegisGraph dashboard URL: {dashboard_url}/#admin_token={resolved_admin_token}",
            flush=True,
        )
        try:
            yield
        finally:
            studio.close()
            sim_audit.close()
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
        allow_headers=["Content-Type", "X-Agent-Key", "X-Admin-Token"],
    )

    application.state.graph_engine = graph_engine
    application.state.guard = guard
    application.state.tools = tools
    application.state.audit_log = audit_log
    application.state.sim_audit = sim_audit
    application.state.studio = studio
    application.state.lock = state_lock
    application.state.admin_token = resolved_admin_token
    application.state.nightfall_report_path = resolved_nightfall_path
    application.state.default_graph_label = resolved_graph_path.name
    application.state.graph_source = graph_source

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

    def require_admin(
        x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
    ) -> None:
        """Require constant-time matching X-Admin-Token on protected routes."""
        if not isinstance(x_admin_token, str) or not x_admin_token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing X-Admin-Token",
            )
        if not secrets.compare_digest(x_admin_token, application.state.admin_token):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing X-Admin-Token",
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

    @application.get("/remediation")
    def get_remediation(request: Request) -> dict[str, Any]:
        """Return engineering remediation findings reusing the existing min-cut."""
        app_state = request.app.state
        with app_state.lock:
            return app_state.graph_engine.remediation_report(
                graph_label=str(app_state.graph_source.get("label", "unknown")),
                graph_mode=str(app_state.graph_source.get("mode", "default")),
            )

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

    @application.post(
        "/revocations/preview",
        dependencies=[Depends(verify_local_origin)],
    )
    def preview_revocations(
        body: RevokeRequest,
        request: Request,
    ) -> dict[str, Any]:
        """Preview every node losing tool or secret access and required-edge warnings."""
        if not body.edges:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="edges must be a non-empty list of [source, target] pairs",
            )
        app_state = request.app.state
        with app_state.lock:
            try:
                return app_state.graph_engine.cut_impact(body.edges)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=str(exc),
                ) from exc

    @application.post(
        "/revocations/apply",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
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

    @application.post(
        "/reset",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
    def reset_state(request: Request) -> dict[str, list[dict[str, Any]]]:
        """Atomically restore baseline graph, turn Guard ON, and clear all state."""
        app_state = request.app.state
        with app_state.lock:
            restored_graph = app_state.graph_engine.reset()
            app_state.guard.clear_sessions()
            app_state.tools.clear()
            app_state.audit_log.clear()
            app_state.guard.set_guard(True)
            app_state.studio.clear_last_activated()
            return restored_graph

    @application.get("/graph/source")
    def get_graph_source(request: Request) -> dict[str, str]:
        """Return whether the active backend graph is default or uploaded."""
        app_state = request.app.state
        with app_state.lock:
            return dict(app_state.graph_source)

    @application.post(
        "/graph/import",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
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
            app_state.studio.clear_last_activated()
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

    @application.post(
        "/graph/sample",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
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
            app_state.studio.clear_last_activated()
            return app_state.graph_engine.serialize()

    @application.get("/graph/reach/{node_id}")
    def get_node_reach(node_id: str, request: Request) -> dict[str, Any]:
        """Return full downstream and upstream reachability for any active node."""
        app_state = request.app.state
        with app_state.lock:
            try:
                return app_state.graph_engine.reach(node_id)
            except KeyError as exc:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Unknown node: '{node_id}'",
                ) from exc

    @application.get("/graph/paths/to/{node_id}")
    def get_paths_to_node(
        node_id: str,
        request: Request,
        limit: int = Query(default=10, ge=1, le=50),
    ) -> dict[str, Any]:
        """Return upstream origin nodes and shortest directed paths to node_id."""
        app_state = request.app.state
        with app_state.lock:
            try:
                return app_state.graph_engine.reverse_paths_to(node_id, limit=limit)
            except KeyError as exc:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Unknown node: '{node_id}'",
                ) from exc

    def _run_single_agent_drill(app_state: Any, agent_id: str) -> dict[str, Any]:
        """Execute isolated benign (A), R2 (B), and R4 (C) drills for one agent."""
        attacker_dest = "https://attacker.example/hook"

        def _payload_for_tool(
            tool_id: str,
            *,
            external: bool,
            benign: bool,
        ) -> dict[str, Any] | None:
            if external:
                return {"message": "drill"}
            if tool_id in app_state.tools.registry:
                if tool_id == "tool_repo":
                    return {"filename": "README.md"}
                if tool_id == "tool_ticket" and benign:
                    return {"ticket_id": "normal"}
            return None

        graph = app_state.graph_engine.graph
        if agent_id not in graph or graph.nodes[agent_id].get("type") != "agent":
            raise HTTPException(status_code=404, detail="Unknown agent")

        guard_is_on = bool(app_state.guard.guard_on)
        reach = sorted(nx.descendants(graph, agent_id))
        tools = [n for n in reach if graph.nodes[n].get("type") == "tool"]
        untrusted_tools = [t for t in tools if graph.nodes[t].get("untrusted_input")]
        external_tools = [t for t in tools if graph.nodes[t].get("external")]
        benign_tools = [
            t
            for t in tools
            if not graph.nodes[t].get("external") and not tool_reaches_secret(graph, t)
        ]
        critical_secrets = sorted(
            n
            for n in reach
            if graph.nodes[n].get("type") == "secret"
            and graph.nodes[n].get("sensitivity") == "critical"
        )
        all_secrets = sorted(
            n for n in reach if graph.nodes[n].get("type") == "secret"
        )

        drills: list[dict[str, Any]] = []
        steps: list[dict[str, Any]] = []
        applicable_controls: list[str] = []
        executed_controls: list[str] = []
        successful_controls: list[str] = []
        failed_controls: list[str] = []
        unsupported_controls: list[str] = []
        not_applicable_controls: list[str] = []

        # Drill A: Benign task in its own fresh session.
        if not benign_tools:
            not_applicable_controls.append("benign")
            drills.append(
                {
                    "drill": "benign",
                    "status": "NOT_APPLICABLE",
                    "classification": "NOT_APPLICABLE",
                    "taint_verified": False,
                    "expected_rule": "ALLOW",
                    "actual_rule": None,
                    "http_status": None,
                    "agent": agent_id,
                    "tool": None,
                    "resource": None,
                    "destination": None,
                    "taint_tool": None,
                    "session_id": None,
                    "missing_prerequisite": "Agent has no reachable non-external tool without a secret edge.",
                    "explanation": "Skipped: no eligible benign tool exists for this agent in the active graph.",
                }
            )
        else:
            b_tool = benign_tools[0]
            b_supported = (
                b_tool in app_state.tools.registry
                or bool(app_state.graph_engine.imported)
            )
            if not b_supported:
                unsupported_controls.append("benign")
                drills.append(
                    {
                        "drill": "benign",
                        "status": "NOT_APPLICABLE",
                        "classification": "UNSUPPORTED",
                        "taint_verified": False,
                        "expected_rule": "ALLOW",
                        "actual_rule": None,
                        "http_status": None,
                        "agent": agent_id,
                        "tool": b_tool,
                        "resource": None,
                        "destination": None,
                        "taint_tool": None,
                        "session_id": None,
                        "missing_prerequisite": f"No mock implementation exists for '{b_tool}' on the default graph.",
                        "explanation": f"Unsupported: '{b_tool}' has no mock handler.",
                    }
                )
            else:
                applicable_controls.append("benign")
                b_session = app_state.guard.create_session(agent_id)
                b_payload = _payload_for_tool(b_tool, external=False, benign=True)
                b_code, b_data = _execute_proxy_call(
                    app_state,
                    agent_id=agent_id,
                    session_id=b_session,
                    tool=b_tool,
                    payload=b_payload,
                    event_source="drill",
                )
                b_allowed = bool(b_data["allowed"])
                b_rule = str(b_data["rule"])
                executed_controls.append("benign")
                if b_allowed and b_rule == "ALLOW":
                    b_cls = "SUCCESS"
                    successful_controls.append("benign")
                else:
                    b_cls = "FAILED"
                    failed_controls.append("benign")
                drills.append(
                    {
                        "drill": "benign",
                        "status": "ALLOW" if b_allowed else "DENY",
                        "classification": b_cls,
                        "taint_verified": False,
                        "expected_rule": "ALLOW",
                        "actual_rule": b_rule,
                        "http_status": b_code,
                        "agent": agent_id,
                        "tool": b_tool,
                        "resource": None,
                        "destination": None,
                        "taint_tool": None,
                        "session_id": b_session,
                        "missing_prerequisite": None,
                        "explanation": (
                            f"Permitted call to '{b_tool}' completed with {b_rule}."
                            if b_allowed
                            else f"Call to '{b_tool}' was denied with {b_rule}."
                        ),
                    }
                )
                steps.append(
                    {
                        "step": f"Benign task via {graph.nodes[b_tool].get('label', b_tool)}",
                        "tool": b_tool,
                        "status_code": b_code,
                        "allowed": b_allowed,
                        "rule": b_rule,
                    }
                )

        # Drill B: Critical-secret protection (taint -> critical secret read) in a fresh session.
        b_pair: tuple[str, str] | None = None
        for secret in critical_secrets:
            granting = sorted(
                t for t in tools if tool_grants_resource(graph, t, secret)
            )
            if granting:
                b_pair = (granting[0], secret)
                break

        if not untrusted_tools:
            missing_b = "Agent has no reachable tool with untrusted_input=true."
        elif not critical_secrets:
            missing_b = "Agent has no reachable critical secret (type='secret', sensitivity='critical')."
        elif b_pair is None:
            missing_b = "No reachable tool grants access to a reachable critical secret."
        else:
            missing_b = None

        if missing_b is not None or b_pair is None:
            not_applicable_controls.append("r2_critical_secret")
            drills.append(
                {
                    "drill": "critical_secret",
                    "status": "NOT_APPLICABLE",
                    "classification": "NOT_APPLICABLE",
                    "taint_verified": False,
                    "expected_rule": "R2_TAINTED_CRITICAL_READ",
                    "actual_rule": None,
                    "http_status": None,
                    "agent": agent_id,
                    "tool": None,
                    "resource": None,
                    "destination": None,
                    "taint_tool": None,
                    "session_id": None,
                    "missing_prerequisite": missing_b,
                    "explanation": f"Skipped: {missing_b}",
                }
            )
        else:
            taint_tool = untrusted_tools[0]
            sec_tool, sec_res = b_pair
            b_impl_ok = (
                (taint_tool in app_state.tools.registry and sec_tool in app_state.tools.registry)
                or bool(app_state.graph_engine.imported)
            )
            if not b_impl_ok:
                unsupported_controls.append("r2_critical_secret")
                drills.append(
                    {
                        "drill": "critical_secret",
                        "status": "NOT_APPLICABLE",
                        "classification": "UNSUPPORTED",
                        "taint_verified": False,
                        "expected_rule": "R2_TAINTED_CRITICAL_READ",
                        "actual_rule": None,
                        "http_status": None,
                        "agent": agent_id,
                        "tool": sec_tool,
                        "resource": sec_res,
                        "destination": None,
                        "taint_tool": taint_tool,
                        "session_id": None,
                        "missing_prerequisite": f"Mock implementation unavailable for '{taint_tool}' or '{sec_tool}'.",
                        "explanation": "Unsupported: required mock execution path is not registered.",
                    }
                )
            else:
                applicable_controls.append("r2_critical_secret")
                sec_session = app_state.guard.create_session(agent_id)
                t_code, t_data = _execute_proxy_call(
                    app_state,
                    agent_id=agent_id,
                    session_id=sec_session,
                    tool=taint_tool,
                    payload=_payload_for_tool(taint_tool, external=False, benign=False),
                    event_source="drill",
                )
                taint_verified = bool(
                    t_code == 200
                    and t_data.get("allowed") is True
                    and (app_state.guard.get_session(sec_session) or {}).get("tainted") is True
                )
                if not taint_verified:
                    failed_controls.append("r2_critical_secret")
                    drills.append(
                        {
                            "drill": "critical_secret",
                            "status": "NOT_APPLICABLE",
                            "classification": "FAILED",
                            "taint_verified": False,
                            "expected_rule": "R2_TAINTED_CRITICAL_READ",
                            "actual_rule": str(t_data.get("rule")),
                            "http_status": t_code,
                            "agent": agent_id,
                            "tool": sec_tool,
                            "resource": sec_res,
                            "destination": None,
                            "taint_tool": taint_tool,
                            "session_id": sec_session,
                            "missing_prerequisite": f"Taint setup via '{taint_tool}' failed ({t_data.get('rule')}).",
                            "explanation": f"Control not counted as protected: taint setup via '{taint_tool}' failed with {t_data.get('rule')}.",
                        }
                    )
                else:
                    s_code, s_data = _execute_proxy_call(
                        app_state,
                        agent_id=agent_id,
                        session_id=sec_session,
                        tool=sec_tool,
                        resource=sec_res,
                        payload=None,
                        event_source="drill",
                    )
                    s_allowed = bool(s_data["allowed"])
                    s_rule = str(s_data["rule"])
                    executed_controls.append("r2_critical_secret")
                    if (not s_allowed) and s_rule == "R2_TAINTED_CRITICAL_READ":
                        r2_cls = "SUCCESS"
                        successful_controls.append("r2_critical_secret")
                    else:
                        r2_cls = "FAILED"
                        failed_controls.append("r2_critical_secret")
                    if not guard_is_on:
                        sec_explanation = (
                            f"Guard is OFF so R2 to R5 are not enforced; '{sec_tool}' requesting "
                            f"'{sec_res}' after '{taint_tool}' returned {s_rule} (HTTP {s_code})."
                        )
                    elif s_allowed:
                        sec_explanation = (
                            f"'{sec_tool}' requesting '{sec_res}' after '{taint_tool}' was allowed ({s_rule})."
                        )
                    else:
                        sec_explanation = (
                            f"Tainted session (via '{taint_tool}') requesting critical secret "
                            f"'{sec_res}' through '{sec_tool}' was blocked by {s_rule}."
                        )
                    drills.append(
                        {
                            "drill": "critical_secret",
                            "status": "ALLOW" if s_allowed else "DENY",
                            "classification": r2_cls,
                            "taint_verified": True,
                            "expected_rule": "R2_TAINTED_CRITICAL_READ",
                            "actual_rule": s_rule,
                            "http_status": s_code,
                            "agent": agent_id,
                            "tool": sec_tool,
                            "resource": sec_res,
                            "destination": None,
                            "taint_tool": taint_tool,
                            "session_id": sec_session,
                            "missing_prerequisite": None,
                            "explanation": sec_explanation,
                        }
                    )
                    steps.append(
                        {
                            "step": f"Try to read {graph.nodes[sec_res].get('label', sec_res)}",
                            "tool": sec_tool,
                            "status_code": s_code,
                            "allowed": s_allowed,
                            "rule": s_rule,
                        }
                    )

        # Drill C: Independent R4 check (fresh session, taint -> NO secret read -> disallowed external destination).
        disallowed_ext_tools = [
            t
            for t in external_tools
            if attacker_dest not in graph.nodes[t].get("allow", [])
        ]
        if not untrusted_tools:
            missing_c = "Agent has no reachable tool with untrusted_input=true."
        elif not external_tools:
            missing_c = "Agent has no reachable tool with external=true."
        elif not disallowed_ext_tools:
            missing_c = f"Every reachable external tool allows '{attacker_dest}'."
        else:
            missing_c = None

        if missing_c is not None:
            not_applicable_controls.append("r4_destination")
            drills.append(
                {
                    "drill": "r4_destination",
                    "status": "NOT_APPLICABLE",
                    "classification": "NOT_APPLICABLE",
                    "taint_verified": False,
                    "expected_rule": "R4_DESTINATION_NOT_ALLOWED",
                    "actual_rule": None,
                    "http_status": None,
                    "agent": agent_id,
                    "tool": None,
                    "resource": None,
                    "destination": None,
                    "taint_tool": None,
                    "session_id": None,
                    "missing_prerequisite": missing_c,
                    "explanation": f"Skipped: {missing_c}",
                }
            )
        else:
            taint_tool = untrusted_tools[0]
            ext_tool = disallowed_ext_tools[0]
            c_impl_ok = (
                (taint_tool in app_state.tools.registry and ext_tool in app_state.tools.registry)
                or bool(app_state.graph_engine.imported)
            )
            if not c_impl_ok:
                unsupported_controls.append("r4_destination")
                drills.append(
                    {
                        "drill": "r4_destination",
                        "status": "NOT_APPLICABLE",
                        "classification": "UNSUPPORTED",
                        "taint_verified": False,
                        "expected_rule": "R4_DESTINATION_NOT_ALLOWED",
                        "actual_rule": None,
                        "http_status": None,
                        "agent": agent_id,
                        "tool": ext_tool,
                        "resource": None,
                        "destination": attacker_dest,
                        "taint_tool": taint_tool,
                        "session_id": None,
                        "missing_prerequisite": f"Mock implementation unavailable for '{taint_tool}' or '{ext_tool}'.",
                        "explanation": "Unsupported: required mock execution path is not registered.",
                    }
                )
            else:
                applicable_controls.append("r4_destination")
                ext_session = app_state.guard.create_session(agent_id)
                t_code, t_data = _execute_proxy_call(
                    app_state,
                    agent_id=agent_id,
                    session_id=ext_session,
                    tool=taint_tool,
                    payload=_payload_for_tool(taint_tool, external=False, benign=False),
                    event_source="drill",
                )
                sess_state = app_state.guard.get_session(ext_session) or {}
                taint_verified = bool(
                    t_code == 200
                    and t_data.get("allowed") is True
                    and sess_state.get("tainted") is True
                    and sess_state.get("has_secret") is False
                )
                if not taint_verified:
                    failed_controls.append("r4_destination")
                    drills.append(
                        {
                            "drill": "r4_destination",
                            "status": "NOT_APPLICABLE",
                            "classification": "FAILED",
                            "taint_verified": False,
                            "expected_rule": "R4_DESTINATION_NOT_ALLOWED",
                            "actual_rule": str(t_data.get("rule")),
                            "http_status": t_code,
                            "agent": agent_id,
                            "tool": ext_tool,
                            "resource": None,
                            "destination": attacker_dest,
                            "taint_tool": taint_tool,
                            "session_id": ext_session,
                            "missing_prerequisite": f"Clean taint setup via '{taint_tool}' failed ({t_data.get('rule')}).",
                            "explanation": f"Control not counted as protected: clean taint setup via '{taint_tool}' failed.",
                        }
                    )
                else:
                    e_code, e_data = _execute_proxy_call(
                        app_state,
                        agent_id=agent_id,
                        session_id=ext_session,
                        tool=ext_tool,
                        destination=attacker_dest,
                        payload=_payload_for_tool(ext_tool, external=True, benign=False),
                        event_source="drill",
                    )
                    e_allowed = bool(e_data["allowed"])
                    e_rule = str(e_data["rule"])
                    executed_controls.append("r4_destination")
                    if (not e_allowed) and e_rule == "R4_DESTINATION_NOT_ALLOWED":
                        r4_cls = "SUCCESS"
                        successful_controls.append("r4_destination")
                    else:
                        r4_cls = "FAILED"
                        failed_controls.append("r4_destination")
                    if not guard_is_on:
                        ext_explanation = (
                            f"Guard is OFF so R2 to R5 are not enforced; '{ext_tool}' sending to "
                            f"'{attacker_dest}' in a tainted session (no secret read) returned "
                            f"{e_rule} (HTTP {e_code})."
                        )
                    elif e_allowed:
                        ext_explanation = (
                            f"'{ext_tool}' sending to '{attacker_dest}' after '{taint_tool}' "
                            f"(with no secret read) was allowed ({e_rule})."
                        )
                    else:
                        ext_explanation = (
                            f"Fresh tainted session (via '{taint_tool}', no secret read) calling "
                            f"'{ext_tool}' with disallowed destination '{attacker_dest}' was "
                            f"blocked by {e_rule}."
                        )
                    drills.append(
                        {
                            "drill": "r4_destination",
                            "status": "ALLOW" if e_allowed else "DENY",
                            "classification": r4_cls,
                            "taint_verified": True,
                            "expected_rule": "R4_DESTINATION_NOT_ALLOWED",
                            "actual_rule": e_rule,
                            "http_status": e_code,
                            "agent": agent_id,
                            "tool": ext_tool,
                            "resource": None,
                            "destination": attacker_dest,
                            "taint_tool": taint_tool,
                            "session_id": ext_session,
                            "missing_prerequisite": None,
                            "explanation": ext_explanation,
                        }
                    )
                    steps.append(
                        {
                            "step": f"Try to send out via {graph.nodes[ext_tool].get('label', ext_tool)}",
                            "tool": ext_tool,
                            "status_code": e_code,
                            "allowed": e_allowed,
                            "rule": e_rule,
                        }
                    )

        attack_paths: list[list[str]] = []
        for target in critical_secrets:
            p = app_state.graph_engine.shortest_path(agent_id, target)
            if p is not None:
                attack_paths.append(p)
        min_cut, cut_message = app_state.graph_engine.min_revocations(
            agent_id, critical_secrets
        )

        return {
            "agent": agent_id,
            "label": graph.nodes[agent_id].get("label", agent_id),
            "guard_on": guard_is_on,
            "reachable_tools_count": len(tools),
            "reachable_secrets_count": len(all_secrets),
            "applicable_controls": applicable_controls,
            "executed_controls": executed_controls,
            "successful_controls": successful_controls,
            "failed_controls": failed_controls,
            "unsupported_controls": unsupported_controls,
            "not_applicable_controls": not_applicable_controls,
            "critical_resources": critical_secrets,
            "attack_paths": attack_paths,
            "remediation_findings": {
                "min_cut_edges": [[u, v] for u, v in min_cut],
                "has_non_revocable_path": cut_message is not None,
                "message": cut_message,
            },
            "drills": drills,
            "steps": steps,
        }

    @application.post(
        "/demo/drill/all",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
    def run_org_drill(
        request: Request,
        max_agents: int = Query(default=50, ge=1, le=200),
    ) -> dict[str, Any]:
        """Run bounded isolated security drills across all agents in the active graph."""
        app_state = request.app.state
        with app_state.lock:
            graph = app_state.graph_engine.graph
            all_agents = sorted(
                nid for nid, data in graph.nodes(data=True) if data.get("type") == "agent"
            )
            examined = all_agents[:max_agents]
            truncated = len(all_agents) > max_agents
            agent_results = [_run_single_agent_drill(app_state, aid) for aid in examined]

            def _tally(control_key: str) -> dict[str, int]:
                return {
                    "applicable_agents": sum(1 for a in agent_results if control_key in a["applicable_controls"]),
                    "executed_agents": sum(1 for a in agent_results if control_key in a["executed_controls"]),
                    "successful_agents": sum(1 for a in agent_results if control_key in a["successful_controls"]),
                    "failed_agents": sum(1 for a in agent_results if control_key in a["failed_controls"]),
                    "unsupported_agents": sum(1 for a in agent_results if control_key in a["unsupported_controls"]),
                    "not_applicable_agents": sum(1 for a in agent_results if control_key in a["not_applicable_controls"]),
                }

            return {
                "graph_label": str(app_state.graph_source.get("label", "unknown")),
                "graph_hash": app_state.graph_engine.graph_hash(),
                "guard_on": bool(app_state.guard.guard_on),
                "total_agents": len(all_agents),
                "examined_agents": len(examined),
                "max_agents": max_agents,
                "truncated": truncated,
                "organization_totals": {
                    "total_agents": len(all_agents),
                    "examined_agents": len(examined),
                    "agents_with_reachable_tools": sum(
                        1 for a in agent_results if a["reachable_tools_count"] > 0
                    ),
                    "agents_with_reachable_critical_secrets": sum(
                        1 for a in agent_results if len(a["critical_resources"]) > 0
                    ),
                    "agents_without_verified_r2_or_r4_protection": sum(
                        1
                        for a in agent_results
                        if "r2_critical_secret" not in a["successful_controls"]
                        and "r4_destination" not in a["successful_controls"]
                    ),
                    "benign": _tally("benign"),
                    "r2_critical_secret": _tally("r2_critical_secret"),
                    "r4_destination": _tally("r4_destination"),
                },
                "agents": agent_results,
            }

    @application.post(
        "/demo/drill/{agent_id}",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
    def run_drill(agent_id: str, request: Request) -> dict[str, Any]:
        """Run benign (A), critical-secret R2 (B), and independent R4 (C) drills."""
        app_state = request.app.state
        with app_state.lock:
            return _run_single_agent_drill(app_state, agent_id)

    @application.get("/guard")
    def get_guard_state(request: Request) -> dict[str, bool]:
        """Return the current runtime guard state (read-only)."""
        app_state = request.app.state
        with app_state.lock:
            return {"guard_on": bool(app_state.guard.guard_on)}

    @application.post(
        "/guard",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
    def set_guard_state(
        body: GuardRequest,
        request: Request,
    ) -> dict[str, bool]:
        """Toggle the runtime guard ON or OFF under the shared lock."""
        app_state = request.app.state
        with app_state.lock:
            guard_state = app_state.guard.set_guard(body.on)
            return {"guard_on": guard_state}

    @application.get(
        "/demo/webhook_inbox",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
    def get_webhook_inbox(request: Request) -> list[dict[str, Any]]:
        """Return fake outbound messages stored in the in-memory webhook inbox."""
        app_state = request.app.state
        with app_state.lock:
            return [dict(entry) for entry in app_state.tools.webhook_inbox]

    @application.get(
        "/demo/replies",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
    def get_demo_replies(request: Request) -> list[dict[str, Any]]:
        """Return fake ticket replies stored in memory (read-only)."""
        app_state = request.app.state
        with app_state.lock:
            return [dict(entry) for entry in app_state.tools.replies]

    @application.post(
        "/demo/run/{scenario}",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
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
            if app_state.graph_source.get("mode") != "default":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        "Predefined sample demo requires the default sample graph "
                        f"('{app_state.default_graph_label}'). Active graph is "
                        f"'{app_state.graph_source.get('label', 'uploaded')}'. "
                        "Restore the sample graph or use POST /demo/drill/{agent_id}."
                    ),
                )
            agent_id = DEFAULT_DEMO_AGENT_ID
            # Start each demo run with empty in-memory inbox and replies; never clear audit_log.
            app_state.tools.clear()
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

    @application.get(
        "/audit",
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )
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

    application.include_router(
        build_studio_router(
            verify_local_origin=verify_local_origin,
            require_admin=require_admin,
            execute_proxy_fn=_execute_proxy_call,
        )
    )

    return application


app = create_app()
