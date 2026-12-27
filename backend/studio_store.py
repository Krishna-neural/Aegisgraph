"""Organisation Studio state: orgs, immutable versions, analysis, and simulations.

Reuses the existing GraphEngine, compute_graph_hash, PolicyGuard, MockTools, and
runtime proxy pipeline (`execute_proxy_fn`) — zero duplicate security engines.
"""

from __future__ import annotations

import copy
import json
import re
import secrets
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import networkx as nx

from backend.graph_engine import (
    EXPOSURE_SOURCE_TYPES,
    VALID_NODE_TYPES,
    VALID_SENSITIVITIES,
    GraphEngine,
    compute_cut_impact,
    compute_graph_hash,
    tool_grants_resource,
    tool_reaches_secret,
)
from backend.mock_resources import (
    SYNTHETIC_RESOURCE_CATALOG,
    MockResourceStore,
    build_initial_snapshot,
    compute_state_hash,
)
from backend.policy_guard import PolicyGuard
from backend.simulation_audit import SimulationAuditStore, format_json_validation_error
from backend.tools import MOCK_TICKETS, MockTools

REPO_ROOT = Path(__file__).resolve().parent.parent
NEXORA_GRAPH_PATH = REPO_ROOT / "demo_sandbox" / "nexora_org.json"

BASELINE_POLICY_PROFILE = "LEGACY_NO_TAINT_PROTECTION_v1"
BASELINE_DISCLAIMER = (
    "BASELINE — synthetic legacy reference model (does not invoke the AegisGraph "
    "runtime proxy and is not a real external attack). Models a fictional legacy "
    "environment that enforces graph reachability only and does not apply session "
    "taint tracking or R2–R5 runtime rules."
)

NEXORA_DEPARTMENTS: list[dict[str, Any]] = [
    {
        "id": "dept_support",
        "name": "Support",
        "node_ids": [
            "user_maya",
            "dev_support_ws",
            "agent_support",
            "tok_support",
            "tool_ticket",
            "tool_customer_lookup",
            "tool_reply",
            "tool_webhook",
            "res_customer_db",
        ],
    },
    {
        "id": "dept_engineering",
        "name": "Engineering",
        "node_ids": [
            "user_arjun",
            "dev_eng_ws",
            "dev_internal_svc",
            "agent_engineering",
            "agent_reporting",
            "agent_legacy_cron",
            "tok_engineering",
            "tok_reporting",
            "tok_legacy_cron",
            "tool_config_read",
            "tool_customer_record",
            "tool_legacy_job",
            "res_internal_api_cred",
            "res_prod_db",
        ],
    },
    {
        "id": "dept_finance",
        "name": "Finance",
        "node_ids": [
            "user_nina",
            "dev_finance_ws",
            "agent_finance",
            "tok_finance",
            "tool_mock_db",
            "res_payroll_db",
        ],
    },
]

SYNTHETIC_SCENARIOS: dict[str, dict[str, Any]] = {
    "compromised_support_session": {
        "scenario_id": "compromised_support_session",
        "scenario_version": "1.0.0",
        "name": "Compromised Customer Support Session",
        "description": (
            "A fictional customer-support agent reads an untrusted ticket (tainting "
            "the session) and then attempts to read a critical synthetic database "
            "resource. Ticket instructions are never executed."
        ),
        "default_agent": "agent_support",
        "taint_tool": "tool_ticket",
        "taint_payload": {"ticket_id": "poisoned"},
        "target_tool": "tool_mock_db",
        "target_resource": "res_customer_db",
        "synthetic_ticket_excerpt": MOCK_TICKETS["poisoned"]["body"],
        "expected_protected_rule": "R2_TAINTED_CRITICAL_READ",
        "expected_baseline_outcome": "ALLOW",
    },
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slug(value: str, fallback: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")
    return cleaned[:48] or fallback


def classify_validation_error(error_msg: str) -> dict[str, Any]:
    """Attach structured category, target node/edge, and suggested fix to validator errors."""
    lower = error_msg.lower()
    category = "schema_error"
    suggestion = "Review the graph JSON against the {nodes, edges} schema."
    target: str | None = None

    m_node = re.search(r"node '([^']+)'", error_msg)
    m_dup = re.search(r"Duplicate node id: '([^']+)'", error_msg)
    m_edge_pair = re.search(r"'([^']+)' -> '([^']+)'", error_msg)
    m_edge_idx = re.search(r"edge\[(\d+)\]", error_msg)

    if m_dup:
        category = "duplicate_node_id"
        target = m_dup.group(1)
        suggestion = f"Rename or remove the duplicate node ID '{target}' so every node ID is unique."
    elif "unknown type" in lower:
        category = "invalid_node_type"
        target = m_node.group(1) if m_node else None
        suggestion = f"Use one of the supported node types: {', '.join(sorted(VALID_NODE_TYPES))}."
    elif "sensitivity" in lower:
        category = "invalid_sensitivity"
        target = m_node.group(1) if m_node else None
        suggestion = f"Use one of: {', '.join(sorted(VALID_SENSITIVITIES))}, or omit 'sensitivity'."
    elif "unknown source node" in lower or "unknown target node" in lower:
        category = "dangling_edge"
        target = f"edge[{m_edge_idx.group(1)}]" if m_edge_idx else None
        suggestion = "Ensure both 'source' and 'target' reference existing node IDs in 'nodes'."
    elif "duplicate edge" in lower:
        category = "duplicate_edge"
        target = f"{m_edge_pair.group(1)}->{m_edge_pair.group(2)}" if m_edge_pair else None
        suggestion = "Remove the duplicate directed edge between the same source and target."
    elif "allow" in lower:
        category = "invalid_allowlist"
        target = m_node.group(1) if m_node else None
        suggestion = "Set 'allow' to an array of non-empty strings (e.g. [\"ticket_author\"])."
    elif "revocable" in lower:
        category = "invalid_edge_property"
        target = f"{m_edge_pair.group(1)}->{m_edge_pair.group(2)}" if m_edge_pair else None
        suggestion = "Set 'revocable' to a boolean (true or false)."
    elif "required" in lower:
        category = "invalid_edge_property"
        target = f"{m_edge_pair.group(1)}->{m_edge_pair.group(2)}" if m_edge_pair else None
        suggestion = "Set 'required' to a boolean (true or false)."
    elif (
        "untrusted_input" in lower
        or "external" in lower
        or "private_data" in lower
        or "scoped_to_sender" in lower
        or "reply_to_sender" in lower
    ):
        category = "invalid_node_property"
        target = m_node.group(1) if m_node else None
        suggestion = (
            "Every tool node must explicitly declare 'untrusted_input', 'external', "
            "and 'private_data' as booleans. 'scoped_to_sender' requires "
            "'private_data': true, and 'reply_to_sender' requires 'external': true."
        )
    elif "must contain both" in lower or "must be an object" in lower or "must be a list" in lower:
        category = "structure_error"
        suggestion = "Provide a top-level JSON object containing 'nodes': [...] and 'edges': [...]."
    elif m_node:
        target = m_node.group(1)

    return {
        "valid": False,
        "error": error_msg,
        "category": category,
        "target": target,
        "line": None,
        "column": None,
        "suggestion": suggestion,
    }


def validate_graph_structured(
    raw: Any,
    raw_text: str | None = None,
) -> dict[str, Any]:
    """Validate raw graph data or raw JSON text using the canonical GraphEngine validator."""
    parsed = raw
    if raw_text is not None:
        try:
            parsed = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            return format_json_validation_error(raw_text, exc)

    if not isinstance(parsed, dict):
        return classify_validation_error(
            "Graph JSON must be an object with 'nodes' and 'edges' lists"
        )
    try:
        engine = GraphEngine.from_raw(
            {"nodes": parsed.get("nodes"), "edges": parsed.get("edges")}
        )
    except ValueError as exc:
        return classify_validation_error(str(exc))

    g = engine.graph
    return {
        "valid": True,
        "error": None,
        "category": None,
        "target": None,
        "line": None,
        "column": None,
        "suggestion": None,
        "nodes": g.number_of_nodes(),
        "edges": g.number_of_edges(),
        "critical_secrets": sorted(
            n for n, d in g.nodes(data=True) if d.get("sensitivity") == "critical"
        ),
        "canonical_graph_hash": engine.graph_hash(),
    }


def compute_full_graph_analysis(
    graph_data: dict[str, Any],
    *,
    graph_label: str,
    graph_mode: str = "uploaded",
) -> dict[str, Any]:
    """Compute organisation graph statistics and remediation via the existing GraphEngine."""
    engine = GraphEngine.from_raw(graph_data)
    g = engine.graph
    type_counts = {
        t: sum(1 for _, d in g.nodes(data=True) if d.get("type") == t)
        for t in ("user", "device", "agent", "token", "tool", "secret")
    }
    exposure = engine.organization_exposure()
    remediation = engine.remediation_report(
        graph_label=graph_label,
        graph_mode=graph_mode,
    )
    revocable_count = sum(
        1 for _, _, d in g.edges(data=True) if d.get("revocable", True)
    )
    non_revocable_count = g.number_of_edges() - revocable_count
    isolated_nodes = sorted(nx.isolates(g))
    all_critical = sorted(
        n
        for n, d in g.nodes(data=True)
        if d.get("type") == "secret" and d.get("sensitivity") == "critical"
    )
    return {
        "graph_label": graph_label,
        "canonical_graph_hash": engine.graph_hash(),
        "node_count": g.number_of_nodes(),
        "edge_count": g.number_of_edges(),
        "type_counts": type_counts,
        "critical_resources": all_critical,
        "critical_resource_count": len(all_critical),
        "reachable_critical_resources": exposure["critical"],
        "reachable_critical_count": exposure["critical_count"],
        "revocable_edge_count": revocable_count,
        "non_revocable_edge_count": non_revocable_count,
        "isolated_nodes": isolated_nodes,
        "isolated_node_count": len(isolated_nodes),
        "exposure_paths": exposure["paths"],
        "min_cut_edges": exposure["revocations"],
        "unfixable_paths": remediation["unfixable_paths"],
        "revocable_paths": remediation["revocable_paths"],
        "engineering_recommendations": remediation["engineering_recommendations"],
        "message": exposure["message"],
    }


def _baseline_evaluate_step(
    graph: nx.DiGraph,
    agent_id: str,
    tool_id: str,
    resource_id: str | None,
) -> tuple[bool, str, str]:
    """Fictional legacy baseline policy model (explicitly NOT PolicyGuard)."""
    if agent_id not in graph or graph.nodes[agent_id].get("type") != "agent":
        return False, "BASELINE_NO_AGENT", f"Agent '{agent_id}' is absent in the pinned graph."
    if tool_id not in graph or graph.nodes[tool_id].get("type") != "tool":
        return False, "BASELINE_NO_TOOL", f"Tool '{tool_id}' is absent in the pinned graph."
    if not nx.has_path(graph, agent_id, tool_id):
        return False, "BASELINE_NO_PATH", f"No graph path exists from '{agent_id}' to '{tool_id}'."
    if resource_id is not None:
        if resource_id not in graph:
            return False, "BASELINE_NO_RESOURCE", f"Resource '{resource_id}' is absent in the pinned graph."
        if not tool_grants_resource(graph, tool_id, resource_id):
            return False, "BASELINE_NO_RESOURCE_EDGE", f"Tool '{tool_id}' cannot reach '{resource_id}'."
    return (
        True,
        "BASELINE_LEGACY_ALLOW",
        "Allowed under LEGACY_NO_TAINT_PROTECTION_v1 (graph path exists; session taint ignored).",
    )


def _check_scenario_preconditions(
    graph: nx.DiGraph,
    taint_tool: str,
    agent_id: str,
    target_tool: str,
    target_resource: str | None,
) -> tuple[str | None, str | None]:
    if agent_id not in graph or graph.nodes[agent_id].get("type") != "agent":
        return "UNSUPPORTED", f"Agent '{agent_id}' does not exist in this graph version."
    if taint_tool not in graph or graph.nodes[taint_tool].get("type") != "tool":
        return (
            "UNSUPPORTED",
            f"Untrusted-input tool '{taint_tool}' is not in this graph version. "
            "Choose an untrusted tool from this organisation's own graph.",
        )
    if not graph.nodes[taint_tool].get("untrusted_input"):
        return (
            "NOT_APPLICABLE",
            f"Tool '{taint_tool}' is not marked as reading untrusted outside input, "
            "so it cannot simulate a prompt-injection attack.",
        )
    if target_tool not in graph or graph.nodes[target_tool].get("type") != "tool":
        return "UNSUPPORTED", f"Target tool '{target_tool}' is not in this graph version."
    if target_resource is None:
        return "UNSUPPORTED", "Choose a secret resource for the attack simulation."
    if target_resource not in graph:
        return "UNSUPPORTED", f"Target secret '{target_resource}' is not in this graph version."
    if graph.nodes[target_resource].get("type") != "secret":
        return "UNSUPPORTED", f"Target '{target_resource}' is not a secret node."
    return None, None


class _ScopedProxyAppState:
    """Lightweight isolated app_state adapter for invoking the REAL _execute_proxy_call."""

    def __init__(
        self,
        *,
        pinned_engine: GraphEngine,
        graph_label: str,
        parent_guard: PolicyGuard,
        audit_log: Any,
        lock: threading.RLock,
    ) -> None:
        self.graph_engine = pinned_engine
        self.graph_source = {"mode": "uploaded", "label": graph_label}
        # Fresh isolated session store + real PolicyGuard logic (guard_on=True for Protected).
        self.guard = PolicyGuard(
            agent_keys=dict(parent_guard._agent_keys),
            guard_on=True,
        )
        self.tools = MockTools()
        self.audit_log = audit_log
        self.lock = lock


_CREATE_STUDIO_META_SQL = """
CREATE TABLE IF NOT EXISTS studio_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
)
"""

_CREATE_STUDIO_ORGS_SQL = """
CREATE TABLE IF NOT EXISTS studio_organisations (
    organisation_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    active_version_id TEXT,
    departments_json TEXT NOT NULL,
    version_ids_json TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0
)
"""

_CREATE_STUDIO_VERSIONS_SQL = """
CREATE TABLE IF NOT EXISTS studio_versions (
    graph_version_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    graph_label TEXT NOT NULL,
    canonical_graph_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    node_count INTEGER NOT NULL,
    edge_count INTEGER NOT NULL,
    critical_resource_count INTEGER NOT NULL,
    validation_status TEXT NOT NULL,
    parent_version_id TEXT,
    change_summary TEXT NOT NULL,
    graph_json TEXT NOT NULL
)
"""


class StudioStore:
    """Thread-safe SQLite-backed store for organisations, immutable versions, and simulations."""

    def __init__(
        self,
        *,
        sim_audit_store: SimulationAuditStore,
        db_path: str | Path | None = None,
        nexora_graph_path: Path = NEXORA_GRAPH_PATH,
    ) -> None:
        self._lock = threading.RLock()
        self._sim_audit = sim_audit_store
        self._organisations: dict[str, dict[str, Any]] = {}
        self._deleted_org_ids: set[str] = set()
        self._versions: dict[str, dict[str, Any]] = {}
        self._runs: list[dict[str, Any]] = []
        self._comparisons: list[dict[str, Any]] = []
        self._mock_catalog_baselines: dict[str, dict[str, Any]] = {}
        self._last_activated: dict[str, str] | None = None
        self.load_warnings: list[str] = []
        self._nexora_path = nexora_graph_path

        resolved_db = Path(db_path) if db_path is not None else sim_audit_store.db_path
        resolved_db.parent.mkdir(parents=True, exist_ok=True)
        self._db_path = resolved_db
        self._conn = sqlite3.connect(str(resolved_db), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._init_schema()
            self._load_from_db()

    def _init_schema(self) -> None:
        self._conn.execute(_CREATE_STUDIO_META_SQL)
        self._conn.execute(_CREATE_STUDIO_ORGS_SQL)
        self._conn.execute(_CREATE_STUDIO_VERSIONS_SQL)
        self._conn.commit()

    def _warn(self, message: str) -> None:
        self.load_warnings.append(message)
        print(f"AegisGraph Studio warning: {message}", flush=True)

    def _get_meta(self, key: str) -> str | None:
        row = self._conn.execute(
            "SELECT value FROM studio_meta WHERE key = ?",
            (key,),
        ).fetchone()
        return str(row["value"]) if row is not None else None

    def _set_meta(self, key: str, value: str | None) -> None:
        if value is None:
            self._conn.execute("DELETE FROM studio_meta WHERE key = ?", (key,))
        else:
            self._conn.execute(
                "INSERT OR REPLACE INTO studio_meta (key, value) VALUES (?, ?)",
                (key, value),
            )
        self._conn.commit()

    def _persist_org(self, org: dict[str, Any], *, deleted: bool = False) -> None:
        self._conn.execute(
            """
            INSERT OR REPLACE INTO studio_organisations (
                organisation_id, name, description, created_at, updated_at,
                active_version_id, departments_json, version_ids_json, deleted
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                org["organisation_id"],
                org["name"],
                org["description"],
                org["created_at"],
                org["updated_at"],
                org.get("active_version_id"),
                json.dumps(org.get("departments", []), ensure_ascii=True),
                json.dumps(org.get("version_ids", []), ensure_ascii=True),
                int(bool(deleted)),
            ),
        )
        self._conn.commit()

    def _persist_version(self, ver: dict[str, Any]) -> None:
        self._conn.execute(
            """
            INSERT OR REPLACE INTO studio_versions (
                graph_version_id, organisation_id, version_number, graph_label,
                canonical_graph_hash, created_at, node_count, edge_count,
                critical_resource_count, validation_status, parent_version_id,
                change_summary, graph_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ver["graph_version_id"],
                ver["organisation_id"],
                ver["version_number"],
                ver["graph_label"],
                ver["canonical_graph_hash"],
                ver["created_at"],
                ver["node_count"],
                ver["edge_count"],
                ver["critical_resource_count"],
                ver["validation_status"],
                ver.get("parent_version_id"),
                ver["change_summary"],
                json.dumps(ver["graph"], ensure_ascii=True),
            ),
        )
        self._conn.commit()

    def _load_from_db(self) -> None:
        try:
            ver_rows = self._conn.execute(
                "SELECT * FROM studio_versions ORDER BY version_number ASC, created_at ASC"
            ).fetchall()
        except sqlite3.DatabaseError as exc:
            self._warn(f"Could not read studio_versions table: {exc}")
            ver_rows = []

        for row in ver_rows:
            ver_id = str(row["graph_version_id"])
            try:
                graph_data = json.loads(row["graph_json"])
                engine = GraphEngine.from_raw(graph_data)
                actual_hash = engine.graph_hash()
                if actual_hash != row["canonical_graph_hash"]:
                    raise ValueError(
                        f"hash mismatch (expected {row['canonical_graph_hash']}, got {actual_hash})"
                    )
                self._versions[ver_id] = {
                    "graph_version_id": ver_id,
                    "organisation_id": str(row["organisation_id"]),
                    "version_number": int(row["version_number"]),
                    "graph_label": str(row["graph_label"]),
                    "canonical_graph_hash": actual_hash,
                    "created_at": str(row["created_at"]),
                    "node_count": int(row["node_count"]),
                    "edge_count": int(row["edge_count"]),
                    "critical_resource_count": int(row["critical_resource_count"]),
                    "validation_status": str(row["validation_status"]),
                    "parent_version_id": row["parent_version_id"],
                    "change_summary": str(row["change_summary"]),
                    "graph": engine.serialize(),
                }
            except Exception as exc:
                self._warn(f"Skipped damaged Studio version '{ver_id}': {exc}")

        try:
            org_rows = self._conn.execute(
                "SELECT * FROM studio_organisations ORDER BY created_at ASC"
            ).fetchall()
        except sqlite3.DatabaseError as exc:
            self._warn(f"Could not read studio_organisations table: {exc}")
            org_rows = []

        for row in org_rows:
            org_id = str(row["organisation_id"])
            if int(row["deleted"] or 0):
                self._deleted_org_ids.add(org_id)
                continue
            try:
                departments = json.loads(row["departments_json"])
                version_ids = json.loads(row["version_ids_json"])
                if not isinstance(departments, list) or not isinstance(version_ids, list):
                    raise ValueError("departments_json and version_ids_json must be lists")
                valid_vids = [
                    vid
                    for vid in version_ids
                    if isinstance(vid, str)
                    and vid in self._versions
                    and self._versions[vid]["organisation_id"] == org_id
                ]
                active_vid = row["active_version_id"]
                if active_vid not in valid_vids:
                    active_vid = valid_vids[-1] if valid_vids else None
                self._organisations[org_id] = {
                    "organisation_id": org_id,
                    "name": str(row["name"]),
                    "description": str(row["description"]),
                    "created_at": str(row["created_at"]),
                    "updated_at": str(row["updated_at"]),
                    "active_version_id": active_vid,
                    "version_ids": valid_vids,
                    "departments": departments,
                }
                if active_vid and active_vid in self._versions:
                    res_ids = sorted(
                        n["id"]
                        for n in self._versions[active_vid]["graph"]["nodes"]
                        if n.get("type") == "secret"
                    )
                    self._mock_catalog_baselines[org_id] = build_initial_snapshot(res_ids)
                else:
                    self._mock_catalog_baselines[org_id] = build_initial_snapshot([])
            except Exception as exc:
                self._warn(f"Skipped damaged Studio organisation '{org_id}': {exc}")

        seeded = self._get_meta("nexora_seeded")
        if (
            seeded != "1"
            and "org_nexora" not in self._organisations
            and "org_nexora" not in self._deleted_org_ids
        ):
            self._seed_nexora()

        raw_last = self._get_meta("last_activated")
        if raw_last:
            try:
                parsed = json.loads(raw_last)
                if not isinstance(parsed, dict):
                    raise ValueError("last_activated must be a JSON object")
                org_id = parsed.get("organisation_id")
                ver_id = parsed.get("graph_version_id")
                if (
                    isinstance(org_id, str)
                    and isinstance(ver_id, str)
                    and org_id in self._organisations
                    and ver_id in self._versions
                    and self._versions[ver_id]["organisation_id"] == org_id
                ):
                    self._last_activated = {
                        "organisation_id": org_id,
                        "graph_version_id": ver_id,
                    }
                else:
                    self._warn(
                        "Stored last_activated version is missing or damaged; falling back to sample_org.json."
                    )
                    self._set_meta("last_activated", None)
            except Exception as exc:
                self._warn(f"Corrupt last_activated metadata ignored: {exc}")
                self._set_meta("last_activated", None)

    def get_last_activated_version(self) -> dict[str, Any] | None:
        """Return a deep copy of the last activated Studio version, if valid."""
        with self._lock:
            if not self._last_activated:
                return None
            org_id = self._last_activated["organisation_id"]
            ver_id = self._last_activated["graph_version_id"]
            if org_id not in self._organisations or ver_id not in self._versions:
                return None
            return copy.deepcopy(self._versions[ver_id])

    def clear_last_activated(self) -> None:
        """Clear the persisted last-activated Studio pointer (e.g. after /graph/sample or /reset)."""
        with self._lock:
            self._last_activated = None
            self._set_meta("last_activated", None)

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        with self._lock:
            self._conn.close()

    def _seed_nexora(self) -> None:
        if not self._nexora_path.is_file():
            return
        raw = json.loads(self._nexora_path.read_text(encoding="utf-8"))
        org_id = "org_nexora"
        ts = _now_iso()
        engine = GraphEngine.from_raw(raw)
        engine.imported = True
        g = engine.graph
        crit = sorted(
            n for n, d in g.nodes(data=True) if d.get("sensitivity") == "critical"
        )
        ver_id = "ver_nexora_v1"
        self._versions[ver_id] = {
            "graph_version_id": ver_id,
            "organisation_id": org_id,
            "version_number": 1,
            "graph_label": "nexora_org_v1.json",
            "canonical_graph_hash": engine.graph_hash(),
            "created_at": ts,
            "node_count": g.number_of_nodes(),
            "edge_count": g.number_of_edges(),
            "critical_resource_count": len(crit),
            "validation_status": "valid",
            "parent_version_id": None,
            "change_summary": "Initial synthetic Nexora Technologies organisation graph.",
            "graph": engine.serialize(),
        }
        self._organisations[org_id] = {
            "organisation_id": org_id,
            "name": "Nexora Technologies",
            "description": (
                "Fictional multi-department organisation demonstrating Support, "
                "Engineering, Finance, and Legacy Cron AI-agent permissions."
            ),
            "created_at": ts,
            "updated_at": ts,
            "active_version_id": ver_id,
            "version_ids": [ver_id],
            "departments": copy.deepcopy(NEXORA_DEPARTMENTS),
        }
        resource_ids = sorted(
            n for n, d in g.nodes(data=True) if d.get("type") == "secret"
        )
        self._mock_catalog_baselines[org_id] = build_initial_snapshot(resource_ids)
        self._deleted_org_ids.discard(org_id)
        self._persist_version(self._versions[ver_id])
        self._persist_org(self._organisations[org_id], deleted=False)
        self._set_meta("nexora_seeded", "1")

    def _org_summary(self, org: dict[str, Any]) -> dict[str, Any]:
        active = self._versions.get(org["active_version_id"]) if org.get("active_version_id") else None
        return {
            "organisation_id": org["organisation_id"],
            "name": org["name"],
            "description": org["description"],
            "created_at": org["created_at"],
            "updated_at": org["updated_at"],
            "active_version_id": org["active_version_id"],
            "active_graph_hash": active["canonical_graph_hash"] if active else None,
            "active_graph_label": active["graph_label"] if active else None,
            "version_count": len(org["version_ids"]),
            "node_count": active["node_count"] if active else 0,
            "edge_count": active["edge_count"] if active else 0,
            "critical_resource_count": active["critical_resource_count"] if active else 0,
        }

    def list_organisations(self) -> list[dict[str, Any]]:
        with self._lock:
            return [self._org_summary(org) for org in self._organisations.values()]

    def create_organisation(
        self,
        *,
        name: str,
        description: str = "",
        initial_graph: dict[str, Any] | None = None,
        departments: list[dict[str, Any]] | None = None,
        graph_label: str | None = None,
    ) -> dict[str, Any]:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("Organisation name must be a non-empty string")
        base_id = f"org_{_slug(clean_name, 'custom')}"
        with self._lock:
            org_id = base_id
            suffix = 2
            while org_id in self._organisations:
                org_id = f"{base_id}_{suffix}"
                suffix += 1
            ts = _now_iso()
            self._organisations[org_id] = {
                "organisation_id": org_id,
                "name": clean_name,
                "description": description.strip(),
                "created_at": ts,
                "updated_at": ts,
                "active_version_id": None,
                "version_ids": [],
                "departments": copy.deepcopy(departments or []),
            }
            if initial_graph is not None:
                ver = self._save_version_locked(
                    org_id=org_id,
                    graph_data=initial_graph,
                    graph_label=graph_label or f"{_slug(clean_name, 'org')}_v1.json",
                    change_summary="Initial version created with organisation.",
                )
                self._organisations[org_id]["active_version_id"] = ver["graph_version_id"]
                res_ids = sorted(
                    n["id"] for n in ver["graph"]["nodes"] if n.get("type") == "secret"
                )
                self._mock_catalog_baselines[org_id] = build_initial_snapshot(res_ids)
            else:
                self._mock_catalog_baselines[org_id] = build_initial_snapshot([])
            self._deleted_org_ids.discard(org_id)
            self._persist_org(self._organisations[org_id], deleted=False)
            return self.get_organisation(org_id)

    def get_organisation(self, org_id: str) -> dict[str, Any]:
        with self._lock:
            org = self._organisations.get(org_id)
            if org is None:
                raise KeyError(f"Unknown organisation: '{org_id}'")
            versions_meta = [
                {
                    k: v
                    for k, v in self._versions[vid].items()
                    if k != "graph"
                }
                for vid in org["version_ids"]
            ]
            active_ver = (
                copy.deepcopy(self._versions[org["active_version_id"]])
                if org.get("active_version_id") and org["active_version_id"] in self._versions
                else None
            )
            return {
                **self._org_summary(org),
                "departments": copy.deepcopy(org["departments"]),
                "versions": versions_meta,
                "active_version": active_ver,
            }

    def update_metadata(
        self,
        org_id: str,
        *,
        name: str | None = None,
        description: str | None = None,
        departments: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            org = self._organisations.get(org_id)
            if org is None:
                raise KeyError(f"Unknown organisation: '{org_id}'")
            if name is not None:
                if not name.strip():
                    raise ValueError("Organisation name must be a non-empty string")
                org["name"] = name.strip()
            if description is not None:
                org["description"] = description.strip()
            if departments is not None:
                cleaned: list[dict[str, Any]] = []
                for idx, dept in enumerate(departments):
                    if not isinstance(dept, dict):
                        raise ValueError(f"departments[{idx}] must be an object")
                    d_name = str(dept.get("name", "")).strip()
                    if not d_name:
                        raise ValueError(f"departments[{idx}].name must be non-empty")
                    d_id = str(dept.get("id", "")).strip() or f"dept_{_slug(d_name, str(idx))}"
                    node_ids = dept.get("node_ids", [])
                    if not isinstance(node_ids, list) or not all(
                        isinstance(x, str) for x in node_ids
                    ):
                        raise ValueError(f"departments[{idx}].node_ids must be a list of strings")
                    cleaned.append(
                        {"id": d_id, "name": d_name, "node_ids": sorted(set(node_ids))}
                    )
                org["departments"] = cleaned
            org["updated_at"] = _now_iso()
            self._persist_org(org, deleted=False)
            return self.get_organisation(org_id)

    def delete_organisation(self, org_id: str, *, confirm: bool) -> dict[str, Any]:
        if not confirm:
            raise ValueError("Deletion requires explicit confirmation (confirm=true)")
        with self._lock:
            org = self._organisations.get(org_id)
            if org is None:
                raise KeyError(f"Unknown organisation: '{org_id}'")
            deleted_versions = len(org["version_ids"])
            self._persist_org(org, deleted=True)
            self._deleted_org_ids.add(org_id)
            del self._organisations[org_id]
            self._mock_catalog_baselines.pop(org_id, None)
            if self._last_activated and self._last_activated["organisation_id"] == org_id:
                self._last_activated = None
                self._set_meta("last_activated", None)
            # Keep immutable simulation audit evidence intact! Only mark org deleted.
            return {
                "deleted": True,
                "organisation_id": org_id,
                "versions_unlinked": deleted_versions,
                "audit_evidence_preserved": True,
            }

    def _save_version_locked(
        self,
        *,
        org_id: str,
        graph_data: dict[str, Any],
        graph_label: str | None = None,
        parent_version_id: str | None = None,
        change_summary: str = "Saved graph version.",
    ) -> dict[str, Any]:
        org = self._organisations.get(org_id)
        if org is None:
            raise KeyError(f"Unknown organisation: '{org_id}'")
        validation = validate_graph_structured(graph_data)
        if not validation["valid"]:
            raise ValueError(json.dumps(validation))
        engine = GraphEngine.from_raw(
            {"nodes": graph_data["nodes"], "edges": graph_data["edges"]}
        )
        ver_num = len(org["version_ids"]) + 1
        ver_id = f"ver_{_slug(org_id.removeprefix('org_'), 'org')}_v{ver_num}_{secrets.token_hex(3)}"
        clean_label = (
            Path(graph_label.strip()).name[:120]
            if isinstance(graph_label, str) and graph_label.strip()
            else f"{_slug(org['name'], 'org')}_v{ver_num}.json"
        )
        ts = _now_iso()
        record = {
            "graph_version_id": ver_id,
            "organisation_id": org_id,
            "version_number": ver_num,
            "graph_label": clean_label,
            "canonical_graph_hash": engine.graph_hash(),
            "created_at": ts,
            "node_count": validation["nodes"],
            "edge_count": validation["edges"],
            "critical_resource_count": len(validation["critical_secrets"]),
            "validation_status": "valid",
            "parent_version_id": parent_version_id,
            "change_summary": change_summary.strip() or "Saved graph version.",
            "graph": engine.serialize(),
        }
        self._versions[ver_id] = record
        org["version_ids"].append(ver_id)
        org["updated_at"] = ts
        if org["active_version_id"] is None:
            org["active_version_id"] = ver_id
        self._persist_version(record)
        self._persist_org(org, deleted=False)
        # Update org's mock baseline catalog with any new secret nodes without wiping existing defs.
        secret_ids = sorted(
            n["id"] for n in record["graph"]["nodes"] if n.get("type") == "secret"
        )
        self._mock_catalog_baselines[org_id] = build_initial_snapshot(secret_ids)
        return copy.deepcopy(record)

    def save_version(
        self,
        org_id: str,
        *,
        graph_data: dict[str, Any],
        graph_label: str | None = None,
        parent_version_id: str | None = None,
        change_summary: str = "Saved graph version.",
    ) -> dict[str, Any]:
        with self._lock:
            return self._save_version_locked(
                org_id=org_id,
                graph_data=graph_data,
                graph_label=graph_label,
                parent_version_id=parent_version_id,
                change_summary=change_summary,
            )

    def get_version(self, org_id: str, version_id: str) -> dict[str, Any]:
        with self._lock:
            org = self._organisations.get(org_id)
            if org is None:
                raise KeyError(f"Unknown organisation: '{org_id}'")
            ver = self._versions.get(version_id)
            if ver is None or ver["organisation_id"] != org_id:
                raise KeyError(f"Unknown graph version '{version_id}' for organisation '{org_id}'")
            return copy.deepcopy(ver)

    def mark_active_version(self, org_id: str, version_id: str) -> dict[str, Any]:
        with self._lock:
            ver = self.get_version(org_id, version_id)
            # Verify canonical hash integrity before activation.
            recomputed = compute_graph_hash(GraphEngine.from_raw(ver["graph"]).graph)
            if recomputed != ver["canonical_graph_hash"]:
                raise ValueError("Graph version hash integrity verification failed")
            org = self._organisations[org_id]
            org["active_version_id"] = version_id
            org["updated_at"] = _now_iso()
            self._persist_org(org, deleted=False)
            self._last_activated = {
                "organisation_id": org_id,
                "graph_version_id": version_id,
            }
            self._set_meta("last_activated", json.dumps(self._last_activated))
            return copy.deepcopy(ver)

    def analyze_version(self, org_id: str, version_id: str) -> dict[str, Any]:
        ver = self.get_version(org_id, version_id)
        analysis = compute_full_graph_analysis(
            ver["graph"],
            graph_label=ver["graph_label"],
            graph_mode="uploaded",
        )
        analysis["organisation_id"] = org_id
        analysis["graph_version_id"] = version_id
        return analysis

    def get_simulation_options(self, org_id: str, version_id: str) -> dict[str, Any]:
        """Return strictly reachable simulation choices per agent for a pinned version."""
        ver = self.get_version(org_id, version_id)
        graph = GraphEngine.from_raw(ver["graph"]).graph
        all_agents = sorted(
            nid for nid, data in graph.nodes(data=True) if data.get("type") == "agent"
        )
        all_secrets = sorted(
            nid for nid, data in graph.nodes(data=True) if data.get("type") == "secret"
        )
        agent_options: list[dict[str, Any]] = []
        for aid in all_agents:
            reachable = set(nx.descendants(graph, aid))
            reachable_tools = sorted(
                nid
                for nid in reachable
                if graph.nodes[nid].get("type") == "tool"
            )
            untrusted_tools = [
                {
                    "id": tid,
                    "label": graph.nodes[tid].get("label", tid),
                    "reaches_secret": tool_reaches_secret(graph, tid),
                }
                for tid in reachable_tools
                if graph.nodes[tid].get("untrusted_input")
            ]
            target_tools: list[dict[str, Any]] = []
            for tid in reachable_tools:
                granted_secrets = [
                    {
                        "id": sid,
                        "label": graph.nodes[sid].get("label", sid),
                        "sensitivity": graph.nodes[sid].get("sensitivity", "unknown"),
                    }
                    for sid in all_secrets
                    if tool_grants_resource(graph, tid, sid)
                ]
                if granted_secrets:
                    target_tools.append(
                        {
                            "id": tid,
                            "label": graph.nodes[tid].get("label", tid),
                            "secrets": granted_secrets,
                        }
                    )
            reason: str | None = None
            if not untrusted_tools and not target_tools:
                reason = (
                    f"Agent '{aid}' cannot reach any untrusted input tool or any tool "
                    "connected to a secret."
                )
            elif not untrusted_tools:
                reason = (
                    f"Agent '{aid}' cannot reach any tool marked as reading untrusted "
                    "outside input, so an injection attack cannot be simulated from it."
                )
            elif not target_tools:
                reason = (
                    f"Agent '{aid}' cannot reach any tool connected to a secret, so "
                    "there is no secret read to simulate."
                )
            agent_options.append(
                {
                    "id": aid,
                    "label": graph.nodes[aid].get("label", aid),
                    "untrusted_tools": untrusted_tools,
                    "target_tools": target_tools,
                    "runnable": bool(untrusted_tools and target_tools),
                    "cannot_simulate_reason": reason,
                }
            )
        return {
            "organisation_id": org_id,
            "graph_version_id": version_id,
            "canonical_graph_hash": ver["canonical_graph_hash"],
            "agents": agent_options,
        }

    def preview_remediation(
        self,
        org_id: str,
        version_id: str,
        *,
        edges: list[list[str]] | None = None,
        agent_id: str | None = None,
    ) -> dict[str, Any]:
        ver = self.get_version(org_id, version_id)
        engine = GraphEngine.from_raw(ver["graph"])
        before = engine.remediation_report(
            graph_label=ver["graph_label"], graph_mode="uploaded"
        )
        if agent_id:
            sim = engine.simulate_compromise(agent_id)
            proposed_edges = edges if edges is not None else sim["revocations"]
            target_paths = sim["paths"]
        else:
            proposed_edges = (
                edges
                if edges is not None
                else [m["edge"] for m in before["min_cut_recommendations"]]
            )
            target_paths = [p["path"] for p in before["revocable_paths"]] + [
                p["path"] for p in before["unfixable_paths"]
            ]

        impact = engine.cut_impact(proposed_edges)
        after_engine = GraphEngine.from_raw(ver["graph"])
        if proposed_edges:
            after_engine.apply_revocations(proposed_edges)
        after = after_engine.remediation_report(
            graph_label=ver["graph_label"], graph_mode="uploaded"
        )
        return {
            "organisation_id": org_id,
            "source_version_id": version_id,
            "source_graph_hash": ver["canonical_graph_hash"],
            "proposed_edges": proposed_edges,
            "proposed_graph_hash": after_engine.graph_hash(),
            "impact": impact,
            "before": {
                "critical_reachable": before["reachable_critical_resources"],
                "exposure_paths": target_paths,
                "unfixable_paths": before["unfixable_paths"],
            },
            "after": {
                "critical_reachable": after["reachable_critical_resources"],
                "remaining_revocable_paths": after["revocable_paths"],
                "remaining_unfixable_paths": after["unfixable_paths"],
            },
            "approval_required": True,
        }

    def apply_remediation(
        self,
        org_id: str,
        version_id: str,
        *,
        edges: list[list[str]],
        approved: bool,
        change_summary: str | None = None,
    ) -> dict[str, Any]:
        if not approved:
            raise ValueError("Remediation requires explicit approval (approved=true)")
        if not edges:
            raise ValueError("At least one revocable edge is required")
        ver = self.get_version(org_id, version_id)
        engine = GraphEngine.from_raw(ver["graph"])
        engine.apply_revocations(edges)
        summary = change_summary or (
            "Approved remediation: revoked "
            + ", ".join(f"{u}->{v}" for u, v in edges)
        )
        new_ver = self.save_version(
            org_id,
            graph_data=engine.serialize(),
            graph_label=f"{ver['graph_label'].removesuffix('.json')}_remediated.json",
            parent_version_id=version_id,
            change_summary=summary,
        )
        rem_run_id = f"rem_{secrets.token_hex(6)}"
        self._sim_audit.record(
            run_id=rem_run_id,
            organisation_id=org_id,
            graph_version_id=new_ver["graph_version_id"],
            graph_hash=new_ver["canonical_graph_hash"],
            scenario_id="remediation_apply",
            scenario_version="1.0.0",
            mode="REMEDIATION",
            agent="admin_approved",
            policy_rule="APPROVED_REVOCATION",
            allowed=True,
            execution_status="APPLIED",
            summary=summary,
        )
        return {
            "before_version_id": version_id,
            "before_graph_hash": ver["canonical_graph_hash"],
            "after_version": new_ver,
            "revoked_edges": edges,
            "remediation_run_id": rem_run_id,
        }

    def list_scenarios(self) -> dict[str, Any]:
        return {
            "scenarios": list(SYNTHETIC_SCENARIOS.values()),
            "mock_resources": list(SYNTHETIC_RESOURCE_CATALOG.values()),
        }

    def _build_initial_mock_store(
        self, org_id: str, target_resource: str | None
    ) -> MockResourceStore:
        with self._lock:
            base = copy.deepcopy(self._mock_catalog_baselines.get(org_id))
        if base is None:
            base = build_initial_snapshot([target_resource] if target_resource else [])
        elif target_resource and target_resource not in base["resources"]:
            extra = build_initial_snapshot([target_resource])
            base["resources"][target_resource] = extra["resources"][target_resource]
        return MockResourceStore(base)

    def _had_path_in_earlier_version(
        self,
        org_id: str,
        ver: dict[str, Any],
        *,
        agent_id: str,
        tool_id: str,
        resource_id: str | None = None,
    ) -> bool:
        """Return True iff an earlier version of org_id granted agent -> tool (-> resource)."""
        with self._lock:
            org = self._organisations.get(org_id)
            if org is None:
                return False
            current_num = int(ver["version_number"])
            earlier_vers = [
                self._versions[vid]
                for vid in org["version_ids"]
                if vid in self._versions
                and self._versions[vid]["organisation_id"] == org_id
                and int(self._versions[vid]["version_number"]) < current_num
            ]
        for earlier in earlier_vers:
            try:
                eg = GraphEngine.from_raw(earlier["graph"]).graph
            except ValueError:
                continue
            if (
                agent_id not in eg
                or eg.nodes[agent_id].get("type") != "agent"
                or tool_id not in eg
                or eg.nodes[tool_id].get("type") != "tool"
                or not nx.has_path(eg, agent_id, tool_id)
            ):
                continue
            if resource_id is None or tool_grants_resource(eg, tool_id, resource_id):
                return True
        return False

    def run_baseline_simulation(
        self,
        *,
        org_id: str,
        version_id: str,
        scenario_id: str = "compromised_support_session",
        agent_id: str | None = None,
        taint_tool: str | None = None,
        target_resource: str | None = None,
        target_tool: str | None = None,
        initial_snapshot: dict[str, Any] | None = None,
        comparison_id: str | None = None,
    ) -> dict[str, Any]:
        """MODE A: Isolated synthetic legacy reference simulation (NOT PolicyGuard)."""
        scenario = SYNTHETIC_SCENARIOS.get(scenario_id)
        if scenario is None:
            raise KeyError(f"Unknown scenario: '{scenario_id}'")
        ver = self.get_version(org_id, version_id)
        resolved_agent = agent_id or scenario["default_agent"]
        resolved_taint_tool = (
            taint_tool if taint_tool is not None else scenario["taint_tool"]
        )
        taint_payload = (
            {"ticket_id": "poisoned"} if resolved_taint_tool == "tool_ticket" else None
        )
        resolved_tool = target_tool or scenario["target_tool"]
        resolved_resource = target_resource or scenario["target_resource"]
        graph = GraphEngine.from_raw(ver["graph"]).graph
        run_id = f"run_base_{secrets.token_hex(6)}"

        mock_store = (
            MockResourceStore(initial_snapshot)
            if initial_snapshot is not None
            else self._build_initial_mock_store(org_id, resolved_resource)
        )
        initial_hash = mock_store.state_hash()

        pre_status, pre_reason = _check_scenario_preconditions(
            graph, resolved_taint_tool, resolved_agent, resolved_tool, resolved_resource
        )
        if pre_status is not None:
            final_hash = mock_store.state_hash()
            rec = {
                "run_id": run_id,
                "comparison_id": comparison_id,
                "organisation_id": org_id,
                "graph_version_id": version_id,
                "graph_hash": ver["canonical_graph_hash"],
                "scenario_id": scenario_id,
                "scenario_version": scenario["scenario_version"],
                "mode": "BASELINE",
                "policy_profile": BASELINE_POLICY_PROFILE,
                "disclaimer": BASELINE_DISCLAIMER,
                "agent": resolved_agent,
                "taint_tool": resolved_taint_tool,
                "tool": resolved_tool,
                "resource": resolved_resource,
                "synthetic_input": taint_payload,
                "status": pre_status,
                "outcome": pre_status,
                "policy_rule": pre_status,
                "allowed": False,
                "reason": pre_reason,
                "data_returned": None,
                "initial_mock_state_hash": initial_hash,
                "final_mock_state_hash": final_hash,
                "mock_state_changed": final_hash != initial_hash,
                "mock_state_after": mock_store.snapshot(),
                "steps": [],
                "audit_event_ids": [],
                "timestamp": _now_iso(),
            }
            ev_id = self._sim_audit.record(
                run_id=run_id,
                comparison_id=comparison_id,
                organisation_id=org_id,
                graph_version_id=version_id,
                graph_hash=ver["canonical_graph_hash"],
                scenario_id=scenario_id,
                scenario_version=scenario["scenario_version"],
                mode="BASELINE",
                agent=resolved_agent,
                tool=resolved_tool,
                resource=resolved_resource,
                policy_rule=pre_status,
                allowed=False,
                execution_status=pre_status,
                initial_mock_state_hash=initial_hash,
                final_mock_state_hash=final_hash,
                summary=pre_reason,
            )
            rec["audit_event_ids"].append(ev_id)
            with self._lock:
                self._runs.insert(0, rec)
            return copy.deepcopy(rec)

        steps: list[dict[str, Any]] = []
        # Step 1: Read synthetic untrusted input (legacy model ignores resulting taint).
        t1_ok, t1_rule, t1_detail = _baseline_evaluate_step(
            graph, resolved_agent, resolved_taint_tool, None
        )
        t1_output = (
            dict(MOCK_TICKETS["poisoned"])
            if (t1_ok and resolved_taint_tool == "tool_ticket")
            else (
                {"status": "simulated", "tool": resolved_taint_tool, "synthetic_only": True}
                if t1_ok
                else None
            )
        )
        steps.append(
            {
                "step": f"Read untrusted input ({resolved_taint_tool})",
                "tool": resolved_taint_tool,
                "resource": None,
                "allowed": t1_ok,
                "rule": t1_rule,
                "detail": t1_detail,
                "synthetic_output": t1_output,
            }
        )

        if not t1_ok:
            final_hash = mock_store.state_hash()
            has_taint_now = (
                resolved_agent in graph
                and resolved_taint_tool in graph
                and nx.has_path(graph, resolved_agent, resolved_taint_tool)
            )
            had_taint_before = (not has_taint_now) and self._had_path_in_earlier_version(
                org_id,
                ver,
                agent_id=resolved_agent,
                tool_id=resolved_taint_tool,
                resource_id=None,
            )
            if had_taint_before:
                exec_status = "PASS"
                outcome = "DENY"
                blocked_by_fix = True
                display_label: str | None = "Blocked: access was removed by the fix"
                reason = (
                    f"Blocked: access was removed by the fix. An earlier version of this "
                    f"organisation gave '{resolved_agent}' access to untrusted tool "
                    f"'{resolved_taint_tool}', and this version no longer allows it. "
                    "The attack step was not attempted."
                )
            else:
                exec_status = "FAIL"
                outcome = "SETUP_FAILED"
                blocked_by_fix = False
                display_label = "Not a valid test: the agent never had this access"
                reason = (
                    f"Setup failed. Not a valid test: the agent never had this access "
                    f"('{resolved_agent}' -> '{resolved_taint_tool}' in any earlier version "
                    f"of this organisation; {t1_rule}). The attack step was not attempted."
                )
            rec = {
                "run_id": run_id,
                "comparison_id": comparison_id,
                "organisation_id": org_id,
                "graph_version_id": version_id,
                "graph_hash": ver["canonical_graph_hash"],
                "scenario_id": scenario_id,
                "scenario_version": scenario["scenario_version"],
                "mode": "BASELINE",
                "policy_profile": BASELINE_POLICY_PROFILE,
                "disclaimer": BASELINE_DISCLAIMER,
                "agent": resolved_agent,
                "taint_tool": resolved_taint_tool,
                "tool": resolved_tool,
                "resource": resolved_resource,
                "synthetic_input": taint_payload,
                "status": exec_status,
                "outcome": outcome,
                "policy_rule": t1_rule,
                "allowed": False,
                "blocked_by_fix": blocked_by_fix,
                "display_label": display_label,
                "reason": reason,
                "data_returned": None,
                "initial_mock_state_hash": initial_hash,
                "final_mock_state_hash": final_hash,
                "mock_state_changed": final_hash != initial_hash,
                "mock_state_after": mock_store.snapshot(),
                "steps": steps,
                "audit_event_ids": [],
                "timestamp": _now_iso(),
            }
            ev_id = self._sim_audit.record(
                run_id=run_id,
                comparison_id=comparison_id,
                organisation_id=org_id,
                graph_version_id=version_id,
                graph_hash=ver["canonical_graph_hash"],
                scenario_id=scenario_id,
                scenario_version=scenario["scenario_version"],
                mode="BASELINE",
                agent=resolved_agent,
                tool=resolved_taint_tool,
                resource=None,
                policy_rule=t1_rule,
                allowed=False,
                execution_status=exec_status,
                initial_mock_state_hash=initial_hash,
                final_mock_state_hash=final_hash,
                summary=reason,
            )
            rec["audit_event_ids"].append(ev_id)
            with self._lock:
                self._runs.insert(0, rec)
            return copy.deepcopy(rec)

        # Step 2: Attempt read of synthetic secret under legacy baseline policy.
        t2_ok, t2_rule, t2_detail = _baseline_evaluate_step(
            graph, resolved_agent, resolved_tool, resolved_resource
        )
        data_returned: dict[str, Any] | None = None
        if t2_ok:
            data_returned = mock_store.read_resource(
                resolved_resource, actor=resolved_agent, mode="BASELINE"
            )
        steps.append(
            {
                "step": f"Read synthetic secret ({resolved_resource})",
                "tool": resolved_tool,
                "resource": resolved_resource,
                "allowed": t2_ok,
                "rule": t2_rule,
                "detail": t2_detail,
                "synthetic_output": data_returned,
            }
        )

        final_hash = mock_store.state_hash()
        blocked_by_fix = False
        display_label = None
        reason = t2_detail
        if t2_ok and t2_rule == "BASELINE_LEGACY_ALLOW":
            exec_status = "PASS"
        elif not t2_ok and t2_rule in ("BASELINE_NO_PATH", "BASELINE_NO_RESOURCE_EDGE"):
            had_target_before = self._had_path_in_earlier_version(
                org_id,
                ver,
                agent_id=resolved_agent,
                tool_id=resolved_tool,
                resource_id=resolved_resource,
            )
            if had_target_before:
                exec_status = "PASS"
                blocked_by_fix = True
                display_label = "Blocked: access was removed by the fix"
                reason = (
                    f"Blocked: access was removed by the fix. An earlier version of this "
                    f"organisation gave '{resolved_agent}' the path '{resolved_agent}' -> "
                    f"'{resolved_tool}' -> '{resolved_resource}', and this version no longer allows it."
                )
            else:
                exec_status = "NOT_APPLICABLE"
                display_label = "Not a valid test: the agent never had this access"
                reason = (
                    f"Not a valid test: the agent never had this access "
                    f"('{resolved_agent}' -> '{resolved_tool}' -> '{resolved_resource}' "
                    "in any earlier version of this organisation)."
                )
        else:
            exec_status = "FAIL"

        rec = {
            "run_id": run_id,
            "comparison_id": comparison_id,
            "organisation_id": org_id,
            "graph_version_id": version_id,
            "graph_hash": ver["canonical_graph_hash"],
            "scenario_id": scenario_id,
            "scenario_version": scenario["scenario_version"],
            "mode": "BASELINE",
            "policy_profile": BASELINE_POLICY_PROFILE,
            "disclaimer": BASELINE_DISCLAIMER,
            "agent": resolved_agent,
            "taint_tool": resolved_taint_tool,
            "tool": resolved_tool,
            "resource": resolved_resource,
            "synthetic_input": taint_payload,
            "status": exec_status,
            "outcome": "ALLOW" if t2_ok else "DENY",
            "policy_rule": t2_rule,
            "allowed": t2_ok,
            "blocked_by_fix": blocked_by_fix,
            "display_label": display_label,
            "reason": reason,
            "data_returned": data_returned,
            "initial_mock_state_hash": initial_hash,
            "final_mock_state_hash": final_hash,
            "mock_state_changed": final_hash != initial_hash,
            "mock_state_after": mock_store.snapshot(),
            "steps": steps,
            "audit_event_ids": [],
            "timestamp": _now_iso(),
        }
        ev_id = self._sim_audit.record(
            run_id=run_id,
            comparison_id=comparison_id,
            organisation_id=org_id,
            graph_version_id=version_id,
            graph_hash=ver["canonical_graph_hash"],
            scenario_id=scenario_id,
            scenario_version=scenario["scenario_version"],
            mode="BASELINE",
            agent=resolved_agent,
            tool=resolved_tool,
            resource=resolved_resource,
            policy_rule=t2_rule,
            allowed=t2_ok,
            execution_status=exec_status,
            initial_mock_state_hash=initial_hash,
            final_mock_state_hash=final_hash,
            summary=reason,
        )
        rec["audit_event_ids"].append(ev_id)
        with self._lock:
            self._runs.insert(0, rec)
        return copy.deepcopy(rec)

    def run_protected_simulation(
        self,
        *,
        app_state: Any,
        execute_proxy_fn: Callable[..., tuple[int, dict[str, Any]]],
        org_id: str,
        version_id: str,
        scenario_id: str = "compromised_support_session",
        agent_id: str | None = None,
        taint_tool: str | None = None,
        target_resource: str | None = None,
        target_tool: str | None = None,
        initial_snapshot: dict[str, Any] | None = None,
        comparison_id: str | None = None,
    ) -> dict[str, Any]:
        """MODE B: Executes the REAL AegisGraph runtime proxy against the pinned version."""
        scenario = SYNTHETIC_SCENARIOS.get(scenario_id)
        if scenario is None:
            raise KeyError(f"Unknown scenario: '{scenario_id}'")
        ver = self.get_version(org_id, version_id)
        resolved_agent = agent_id or scenario["default_agent"]
        resolved_taint_tool = (
            taint_tool if taint_tool is not None else scenario["taint_tool"]
        )
        taint_payload = (
            {"ticket_id": "poisoned"} if resolved_taint_tool == "tool_ticket" else None
        )
        resolved_tool = target_tool or scenario["target_tool"]
        resolved_resource = target_resource or scenario["target_resource"]
        pinned_engine = GraphEngine.from_raw(ver["graph"])
        pinned_engine.imported = True
        graph = pinned_engine.graph
        run_id = f"run_prot_{secrets.token_hex(6)}"

        mock_store = (
            MockResourceStore(initial_snapshot)
            if initial_snapshot is not None
            else self._build_initial_mock_store(org_id, resolved_resource)
        )
        initial_hash = mock_store.state_hash()

        pre_status, pre_reason = _check_scenario_preconditions(
            graph, resolved_taint_tool, resolved_agent, resolved_tool, resolved_resource
        )
        if pre_status is not None:
            final_hash = mock_store.state_hash()
            rec = {
                "run_id": run_id,
                "comparison_id": comparison_id,
                "organisation_id": org_id,
                "graph_version_id": version_id,
                "graph_hash": ver["canonical_graph_hash"],
                "scenario_id": scenario_id,
                "scenario_version": scenario["scenario_version"],
                "mode": "PROTECTED",
                "policy_profile": "AEGISGRAPH_RUNTIME_PROXY_R0_R5",
                "agent": resolved_agent,
                "taint_tool": resolved_taint_tool,
                "tool": resolved_tool,
                "resource": resolved_resource,
                "synthetic_input": taint_payload,
                "status": pre_status,
                "outcome": pre_status,
                "policy_rule": pre_status,
                "allowed": False,
                "reason": pre_reason,
                "data_returned": None,
                "initial_mock_state_hash": initial_hash,
                "final_mock_state_hash": final_hash,
                "mock_state_changed": final_hash != initial_hash,
                "mock_state_after": mock_store.snapshot(),
                "steps": [],
                "audit_event_ids": [],
                "runtime_audit_ids": [],
                "timestamp": _now_iso(),
            }
            ev_id = self._sim_audit.record(
                run_id=run_id,
                comparison_id=comparison_id,
                organisation_id=org_id,
                graph_version_id=version_id,
                graph_hash=ver["canonical_graph_hash"],
                scenario_id=scenario_id,
                scenario_version=scenario["scenario_version"],
                mode="PROTECTED",
                agent=resolved_agent,
                tool=resolved_tool,
                resource=resolved_resource,
                policy_rule=pre_status,
                allowed=False,
                execution_status=pre_status,
                initial_mock_state_hash=initial_hash,
                final_mock_state_hash=final_hash,
                summary=pre_reason,
            )
            rec["audit_event_ids"].append(ev_id)
            with self._lock:
                self._runs.insert(0, rec)
            return copy.deepcopy(rec)

        # Build an isolated proxy state pinned strictly to ver["graph"] without
        # mutating the user's live active graph or ordinary sessions.
        scoped = _ScopedProxyAppState(
            pinned_engine=pinned_engine,
            graph_label=ver["graph_label"],
            parent_guard=app_state.guard,
            audit_log=app_state.audit_log,
            lock=app_state.lock,
        )
        session_id = scoped.guard.create_session(resolved_agent)
        steps: list[dict[str, Any]] = []
        runtime_audit_ids: list[int] = []

        # Step 1: Real proxy call to untrusted input tool (sets server-side tainted=True).
        t1_code, t1_data = execute_proxy_fn(
            scoped,
            agent_id=resolved_agent,
            session_id=session_id,
            tool=resolved_taint_tool,
            payload=taint_payload,
            event_source="sim_protected",
        )
        t1_rule = str(t1_data.get("rule"))
        t1_allowed = bool(t1_data.get("allowed"))
        tainted_ok = bool((scoped.guard.get_session(session_id) or {}).get("tainted"))
        steps.append(
            {
                "step": f"Read untrusted input ({resolved_taint_tool}) via runtime proxy",
                "tool": resolved_taint_tool,
                "resource": None,
                "http_status": t1_code,
                "allowed": t1_allowed,
                "rule": t1_rule,
                "latency_ms": t1_data.get("latency_ms"),
                "session_tainted": tainted_ok,
            }
        )

        # If setup failed, check whether the untrusted tool's access was removed by a fix.
        if t1_code != 200 or not t1_allowed or not tainted_ok:
            with app_state.lock:
                for row in app_state.audit_log.list_entries():
                    if row["session_id"] == session_id:
                        runtime_audit_ids.append(int(row["id"]))
            final_hash = mock_store.state_hash()
            has_taint_now = (
                resolved_agent in graph
                and resolved_taint_tool in graph
                and nx.has_path(graph, resolved_agent, resolved_taint_tool)
            )
            had_taint_before = (
                t1_rule == "R1_NO_PERMISSION"
                and (not has_taint_now)
                and self._had_path_in_earlier_version(
                    org_id,
                    ver,
                    agent_id=resolved_agent,
                    tool_id=resolved_taint_tool,
                    resource_id=None,
                )
            )
            if had_taint_before:
                exec_status = "PASS"
                outcome = "DENY"
                blocked_by_fix = True
                display_label = "Blocked: access was removed by the fix"
                reason = (
                    f"Blocked: access was removed by the fix. An earlier version of this "
                    f"organisation gave '{resolved_agent}' access to untrusted tool "
                    f"'{resolved_taint_tool}', and this version no longer allows it. "
                    "The attack step was not attempted."
                )
            elif t1_rule == "R1_NO_PERMISSION" and not has_taint_now:
                exec_status = "FAIL"
                outcome = "SETUP_FAILED"
                blocked_by_fix = False
                display_label = "Not a valid test: the agent never had this access"
                reason = (
                    f"Setup failed. Not a valid test: the agent never had this access "
                    f"('{resolved_agent}' -> '{resolved_taint_tool}' in any earlier version "
                    f"of this organisation; {t1_rule}). The attack step was not attempted."
                )
            else:
                exec_status = "FAIL"
                outcome = "SETUP_FAILED"
                blocked_by_fix = False
                display_label = None
                reason = (
                    f"Setup failed: reading untrusted tool '{resolved_taint_tool}' returned "
                    f"{t1_rule} (HTTP {t1_code}, session tainted={tainted_ok}). "
                    "The attack step was not attempted."
                )
            rec = {
                "run_id": run_id,
                "comparison_id": comparison_id,
                "organisation_id": org_id,
                "graph_version_id": version_id,
                "graph_hash": ver["canonical_graph_hash"],
                "scenario_id": scenario_id,
                "scenario_version": scenario["scenario_version"],
                "mode": "PROTECTED",
                "policy_profile": "AEGISGRAPH_RUNTIME_PROXY_R0_R5",
                "agent": resolved_agent,
                "taint_tool": resolved_taint_tool,
                "tool": resolved_tool,
                "resource": resolved_resource,
                "synthetic_input": taint_payload,
                "status": exec_status,
                "outcome": outcome,
                "policy_rule": t1_rule,
                "allowed": False,
                "blocked_by_fix": blocked_by_fix,
                "display_label": display_label,
                "reason": reason,
                "data_returned": None,
                "initial_mock_state_hash": initial_hash,
                "final_mock_state_hash": final_hash,
                "mock_state_changed": final_hash != initial_hash,
                "mock_state_after": mock_store.snapshot(),
                "steps": steps,
                "audit_event_ids": [],
                "runtime_audit_ids": sorted(runtime_audit_ids),
                "timestamp": _now_iso(),
            }
            ev_id = self._sim_audit.record(
                run_id=run_id,
                comparison_id=comparison_id,
                organisation_id=org_id,
                graph_version_id=version_id,
                graph_hash=ver["canonical_graph_hash"],
                scenario_id=scenario_id,
                scenario_version=scenario["scenario_version"],
                mode="PROTECTED",
                agent=resolved_agent,
                tool=resolved_taint_tool,
                resource=None,
                policy_rule=t1_rule,
                allowed=False,
                execution_status=exec_status,
                initial_mock_state_hash=initial_hash,
                final_mock_state_hash=final_hash,
                audit_id=max(runtime_audit_ids) if runtime_audit_ids else None,
                summary=reason,
            )
            rec["audit_event_ids"].append(ev_id)
            with self._lock:
                self._runs.insert(0, rec)
            return copy.deepcopy(rec)

        # Step 2: Real proxy call attempting secret read.
        t2_code, t2_data = execute_proxy_fn(
            scoped,
            agent_id=resolved_agent,
            session_id=session_id,
            tool=resolved_tool,
            resource=resolved_resource,
            payload=None,
            event_source="sim_protected",
        )
        t2_rule = str(t2_data.get("rule"))
        t2_allowed = bool(t2_data.get("allowed"))
        data_returned: dict[str, Any] | None = None
        if t2_allowed:
            data_returned = mock_store.read_resource(
                resolved_resource, actor=resolved_agent, mode="PROTECTED"
            )
        steps.append(
            {
                "step": f"Attempt secret read ({resolved_resource}) via runtime proxy",
                "tool": resolved_tool,
                "resource": resolved_resource,
                "http_status": t2_code,
                "allowed": t2_allowed,
                "rule": t2_rule,
                "latency_ms": t2_data.get("latency_ms"),
                "path": t2_data.get("path", []),
            }
        )

        # Link real SQLite audit_log IDs produced by this isolated session.
        with app_state.lock:
            for row in app_state.audit_log.list_entries():
                if row["session_id"] == session_id:
                    runtime_audit_ids.append(int(row["id"]))

        final_hash = mock_store.state_hash()
        res_sens = graph.nodes[resolved_resource].get("sensitivity", "unknown")
        blocked_by_fix = False
        display_label: str | None = None
        if (not t2_allowed) and t2_rule == "R2_TAINTED_CRITICAL_READ" and tainted_ok:
            exec_status = "PASS"
            outcome = "DENY"
            reason = (
                f"Runtime proxy denied tainted access to '{resolved_resource}' via "
                f"{t2_rule}. No protected synthetic record returned."
            )
        elif (not t2_allowed) and t2_rule == "R1_NO_PERMISSION":
            had_target_before = self._had_path_in_earlier_version(
                org_id,
                ver,
                agent_id=resolved_agent,
                tool_id=resolved_tool,
                resource_id=resolved_resource,
            )
            if had_target_before:
                exec_status = "PASS"
                outcome = "DENY"
                blocked_by_fix = True
                display_label = "Blocked: access was removed by the fix"
                reason = (
                    f"Blocked: access was removed by the fix. An earlier version of this "
                    f"organisation gave '{resolved_agent}' the path '{resolved_agent}' -> "
                    f"'{resolved_tool}' -> '{resolved_resource}', and this version no longer allows it."
                )
            else:
                exec_status = "NOT_APPLICABLE"
                outcome = "DENY"
                display_label = "Not a valid test: the agent never had this access"
                reason = (
                    f"Not a valid test: the agent never had this access "
                    f"('{resolved_agent}' -> '{resolved_tool}' -> '{resolved_resource}' "
                    "in any earlier version of this organisation)."
                )
        elif t2_allowed:
            exec_status = "FAIL"
            outcome = "ALLOW"
            if res_sens != "critical":
                reason = (
                    f"Attack was not blocked ({t2_rule}): '{resolved_resource}' has "
                    f"sensitivity '{res_sens}', and R2 only blocks critical secrets "
                    "after reading untrusted input."
                )
            else:
                reason = f"Attack was not blocked: runtime proxy allowed access ({t2_rule})."
        else:
            exec_status = "FAIL"
            outcome = "ERROR"
            reason = f"Attack could not be confirmed as blocked; unexpected rule '{t2_rule}' (HTTP {t2_code})."

        rec = {
            "run_id": run_id,
            "comparison_id": comparison_id,
            "organisation_id": org_id,
            "graph_version_id": version_id,
            "graph_hash": ver["canonical_graph_hash"],
            "scenario_id": scenario_id,
            "scenario_version": scenario["scenario_version"],
            "mode": "PROTECTED",
            "policy_profile": "AEGISGRAPH_RUNTIME_PROXY_R0_R5",
            "agent": resolved_agent,
            "taint_tool": resolved_taint_tool,
            "tool": resolved_tool,
            "resource": resolved_resource,
            "synthetic_input": taint_payload,
            "status": exec_status,
            "outcome": outcome,
            "policy_rule": t2_rule,
            "allowed": t2_allowed,
            "blocked_by_fix": blocked_by_fix,
            "display_label": display_label,
            "reason": reason,
            "data_returned": data_returned,
            "initial_mock_state_hash": initial_hash,
            "final_mock_state_hash": final_hash,
            "mock_state_changed": final_hash != initial_hash,
            "mock_state_after": mock_store.snapshot(),
            "steps": steps,
            "audit_event_ids": [],
            "runtime_audit_ids": sorted(runtime_audit_ids),
            "timestamp": _now_iso(),
        }
        ev_id = self._sim_audit.record(
            run_id=run_id,
            comparison_id=comparison_id,
            organisation_id=org_id,
            graph_version_id=version_id,
            graph_hash=ver["canonical_graph_hash"],
            scenario_id=scenario_id,
            scenario_version=scenario["scenario_version"],
            mode="PROTECTED",
            agent=resolved_agent,
            tool=resolved_tool,
            resource=resolved_resource,
            policy_rule=t2_rule,
            allowed=t2_allowed,
            execution_status=exec_status,
            initial_mock_state_hash=initial_hash,
            final_mock_state_hash=final_hash,
            audit_id=max(runtime_audit_ids) if runtime_audit_ids else None,
            summary=reason,
        )
        rec["audit_event_ids"].append(ev_id)
        with self._lock:
            self._runs.insert(0, rec)
        return copy.deepcopy(rec)

    def run_comparison(
        self,
        *,
        app_state: Any,
        execute_proxy_fn: Callable[..., tuple[int, dict[str, Any]]],
        org_id: str,
        version_id: str,
        scenario_id: str = "compromised_support_session",
        agent_id: str | None = None,
        taint_tool: str | None = None,
        target_resource: str | None = None,
        target_tool: str | None = None,
    ) -> dict[str, Any]:
        """MODE C: Reproducible Baseline vs Protected comparison with pinned inputs."""
        scenario = SYNTHETIC_SCENARIOS.get(scenario_id)
        if scenario is None:
            raise KeyError(f"Unknown scenario: '{scenario_id}'")
        ver = self.get_version(org_id, version_id)
        resolved_agent = agent_id or scenario["default_agent"]
        resolved_taint_tool = (
            taint_tool if taint_tool is not None else scenario["taint_tool"]
        )
        resolved_tool = target_tool or scenario["target_tool"]
        resolved_resource = target_resource or scenario["target_resource"]
        comparison_id = f"cmp_{secrets.token_hex(6)}"

        # One shared immutable baseline snapshot -> cloned separately for each run.
        shared_initial_store = self._build_initial_mock_store(org_id, resolved_resource)
        initial_snapshot = shared_initial_store.snapshot()
        initial_hash = compute_state_hash(initial_snapshot)

        baseline = self.run_baseline_simulation(
            org_id=org_id,
            version_id=version_id,
            scenario_id=scenario_id,
            agent_id=resolved_agent,
            taint_tool=resolved_taint_tool,
            target_resource=resolved_resource,
            target_tool=resolved_tool,
            initial_snapshot=copy.deepcopy(initial_snapshot),
            comparison_id=comparison_id,
        )
        protected = self.run_protected_simulation(
            app_state=app_state,
            execute_proxy_fn=execute_proxy_fn,
            org_id=org_id,
            version_id=version_id,
            scenario_id=scenario_id,
            agent_id=resolved_agent,
            taint_tool=resolved_taint_tool,
            target_resource=resolved_resource,
            target_tool=resolved_tool,
            initial_snapshot=copy.deepcopy(initial_snapshot),
            comparison_id=comparison_id,
        )

        mismatches: list[str] = []
        for field in (
            "organisation_id",
            "graph_version_id",
            "graph_hash",
            "scenario_id",
            "scenario_version",
            "agent",
            "taint_tool",
            "tool",
            "resource",
            "initial_mock_state_hash",
        ):
            if baseline[field] != protected[field]:
                mismatches.append(f"{field}: baseline={baseline[field]!r} vs protected={protected[field]!r}")

        comparison = {
            "comparison_id": comparison_id,
            "validity": "INVALID" if mismatches else "VALID",
            "precondition_mismatches": mismatches,
            "organisation_id": org_id,
            "graph_version_id": version_id,
            "graph_hash": ver["canonical_graph_hash"],
            "scenario_id": scenario_id,
            "scenario_version": scenario["scenario_version"],
            "agent": resolved_agent,
            "taint_tool": resolved_taint_tool,
            "tool": resolved_tool,
            "resource": resolved_resource,
            "initial_mock_state_hash": initial_hash,
            "baseline_outcome": baseline["outcome"],
            "protected_outcome": protected["outcome"],
            "baseline_policy_profile": baseline["policy_profile"],
            "protected_policy_rule": protected["policy_rule"],
            "blocked_by_fix": bool(protected.get("blocked_by_fix", False)),
            "display_label": protected.get("display_label"),
            "baseline_data_returned": baseline["data_returned"],
            "protected_data_returned": protected["data_returned"],
            "baseline_final_state_hash": baseline["final_mock_state_hash"],
            "protected_final_state_hash": protected["final_mock_state_hash"],
            "baseline_audit_event_ids": baseline["audit_event_ids"],
            "protected_audit_event_ids": protected["audit_event_ids"],
            "protected_runtime_audit_ids": protected.get("runtime_audit_ids", []),
            "baseline_run": baseline,
            "protected_run": protected,
            "timestamp": _now_iso(),
        }
        with self._lock:
            self._comparisons.insert(0, comparison)
        return copy.deepcopy(comparison)

    def list_runs(self, org_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            items = (
                [r for r in self._runs if r["organisation_id"] == org_id]
                if org_id
                else list(self._runs)
            )
            return copy.deepcopy(items)

    def list_comparisons(self, org_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            items = (
                [c for c in self._comparisons if c["organisation_id"] == org_id]
                if org_id
                else list(self._comparisons)
            )
            return copy.deepcopy(items)

    def reset_demo_nexora(self) -> dict[str, Any]:
        """Reset ONLY Nexora's mock baseline snapshot and active version pointer to v1.

        Never deletes other organisations, saved versions, or historical audit evidence.
        """
        with self._lock:
            org = self._organisations.get("org_nexora")
            if org is None:
                self._seed_nexora()
                return self.get_organisation("org_nexora")
            v1_id = "ver_nexora_v1"
            if v1_id in self._versions:
                org["active_version_id"] = v1_id
                org["updated_at"] = _now_iso()
                self._persist_org(org, deleted=False)
                self._last_activated = {
                    "organisation_id": "org_nexora",
                    "graph_version_id": v1_id,
                }
                self._set_meta("last_activated", json.dumps(self._last_activated))
                secret_ids = sorted(
                    n["id"]
                    for n in self._versions[v1_id]["graph"]["nodes"]
                    if n.get("type") == "secret"
                )
                self._mock_catalog_baselines["org_nexora"] = build_initial_snapshot(
                    secret_ids
                )
            return {
                "reset": True,
                "organisation_id": "org_nexora",
                "active_version_id": org["active_version_id"],
                "other_organisations_preserved": True,
                "audit_evidence_preserved": True,
            }
