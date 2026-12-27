"""SQLite persistence for simulation & remediation audit events (separate from audit_log)."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_CREATE_SIM_AUDIT_SQL = """
CREATE TABLE IF NOT EXISTS simulation_audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    comparison_id TEXT,
    organisation_id TEXT NOT NULL,
    graph_version_id TEXT NOT NULL,
    graph_hash TEXT NOT NULL,
    scenario_id TEXT NOT NULL,
    scenario_version TEXT NOT NULL,
    mode TEXT NOT NULL,
    agent TEXT NOT NULL,
    tool TEXT,
    resource TEXT,
    policy_rule TEXT NOT NULL,
    allowed INTEGER NOT NULL,
    execution_status TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    initial_mock_state_hash TEXT,
    final_mock_state_hash TEXT,
    audit_id INTEGER,
    summary TEXT
)
"""

_CREATE_SIM_INDEX_SQL = (
    "CREATE INDEX IF NOT EXISTS idx_sim_audit_org_run "
    "ON simulation_audit_events (organisation_id, run_id)"
)


class SimulationAuditStore:
    """Stores reproducible simulation and remediation evidence in SQLite.

    Uses a dedicated table (`simulation_audit_events`) inside the same SQLite
    database so the core `audit_log` schema and GET /audit remain strictly
    unchanged and backward compatible.
    """

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute(_CREATE_SIM_AUDIT_SQL)
            self._conn.execute(_CREATE_SIM_INDEX_SQL)
            self._conn.commit()

    def record(
        self,
        *,
        run_id: str,
        comparison_id: str | None = None,
        organisation_id: str,
        graph_version_id: str,
        graph_hash: str,
        scenario_id: str,
        scenario_version: str,
        mode: str,
        agent: str,
        tool: str | None = None,
        resource: str | None = None,
        policy_rule: str,
        allowed: bool,
        execution_status: str,
        initial_mock_state_hash: str | None = None,
        final_mock_state_hash: str | None = None,
        audit_id: int | None = None,
        summary: str | None = None,
    ) -> int:
        ts = datetime.now(timezone.utc).isoformat()
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO simulation_audit_events (
                    run_id, comparison_id, organisation_id, graph_version_id,
                    graph_hash, scenario_id, scenario_version, mode, agent,
                    tool, resource, policy_rule, allowed, execution_status,
                    timestamp, initial_mock_state_hash, final_mock_state_hash,
                    audit_id, summary
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    comparison_id,
                    organisation_id,
                    graph_version_id,
                    graph_hash,
                    scenario_id,
                    scenario_version,
                    mode,
                    agent,
                    tool,
                    resource,
                    policy_rule,
                    int(bool(allowed)),
                    execution_status,
                    ts,
                    initial_mock_state_hash,
                    final_mock_state_hash,
                    audit_id,
                    summary,
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def list_events(
        self,
        *,
        organisation_id: str | None = None,
        mode: str | None = None,
        run_id: str | None = None,
        comparison_id: str | None = None,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if organisation_id:
            clauses.append("organisation_id = ?")
            params.append(organisation_id)
        if mode:
            clauses.append("mode = ?")
            params.append(mode)
        if run_id:
            clauses.append("run_id = ?")
            params.append(run_id)
        if comparison_id:
            clauses.append("comparison_id = ?")
            params.append(comparison_id)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"""
                SELECT * FROM simulation_audit_events
                {where_sql}
                ORDER BY id DESC
                """,
                tuple(params),
            ).fetchall()
        return [
            {
                "id": row["id"],
                "run_id": row["run_id"],
                "comparison_id": row["comparison_id"],
                "organisation_id": row["organisation_id"],
                "graph_version_id": row["graph_version_id"],
                "graph_hash": row["graph_hash"],
                "scenario_id": row["scenario_id"],
                "scenario_version": row["scenario_version"],
                "mode": row["mode"],
                "agent": row["agent"],
                "tool": row["tool"],
                "resource": row["resource"],
                "policy_rule": row["policy_rule"],
                "allowed": bool(row["allowed"]),
                "execution_status": row["execution_status"],
                "timestamp": row["timestamp"],
                "initial_mock_state_hash": row["initial_mock_state_hash"],
                "final_mock_state_hash": row["final_mock_state_hash"],
                "audit_id": row["audit_id"],
                "summary": row["summary"],
            }
            for row in rows
        ]

    def close(self) -> None:
        with self._lock:
            self._conn.close()


def format_json_validation_error(raw_text: str | None, exc: json.JSONDecodeError) -> dict[str, Any]:
    """Build structured line/column JSON syntax error guidance."""
    return {
        "valid": False,
        "error": f"Invalid JSON syntax at line {exc.lineno}, column {exc.colno}: {exc.msg}",
        "category": "syntax_error",
        "target": None,
        "line": exc.lineno,
        "column": exc.colno,
        "suggestion": "Fix the JSON punctuation, quotes, or trailing commas near the indicated position.",
    }
