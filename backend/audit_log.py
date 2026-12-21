"""SQLite audit logging with parameterized SQL, recursive secret masking, and clear()."""

from __future__ import annotations

import json
import re
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_KV_SECRET_PATTERN = re.compile(
    r"(?i)\b(api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,\"']+"
)
_SECRET_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"FAKE_[A-Z0-9_]+"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"sk-[A-Za-z0-9_-]{20,}"),
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
    re.compile(r"(?i)\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?)://[^\s\"']+"),
)

_CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    time TEXT NOT NULL,
    session_id TEXT NOT NULL,
    agent TEXT NOT NULL,
    tool TEXT NOT NULL,
    resource TEXT,
    destination TEXT,
    allowed INTEGER NOT NULL,
    rule TEXT NOT NULL,
    guard_on INTEGER NOT NULL,
    latency_ms REAL NOT NULL,
    masked_payload TEXT NOT NULL
)
"""

_INSERT_SQL = """
INSERT INTO audit_log (
    time,
    session_id,
    agent,
    tool,
    resource,
    destination,
    allowed,
    rule,
    guard_on,
    latency_ms,
    masked_payload
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""

_SELECT_ALL_SQL = """
SELECT
    id,
    time,
    session_id,
    agent,
    tool,
    resource,
    destination,
    allowed,
    rule,
    guard_on,
    latency_ms,
    masked_payload
FROM audit_log
ORDER BY id DESC
"""

_DELETE_ALL_SQL = "DELETE FROM audit_log"


def mask_secrets(text: str) -> str:
    """Replace known secret-like patterns with [REDACTED]."""
    masked = _KV_SECRET_PATTERN.sub(r"\1=[REDACTED]", text)
    for pattern in _SECRET_PATTERNS:
        masked = pattern.sub("[REDACTED]", masked)
    return masked


def _contains_secret_in_text(text: str) -> bool:
    if _KV_SECRET_PATTERN.search(text):
        return True
    return any(pattern.search(text) for pattern in _SECRET_PATTERNS)


def contains_secret(value: Any) -> bool:
    """Return True if value (or any nested string inside it) matches a secret pattern."""
    if value is None:
        return False
    if isinstance(value, str):
        return _contains_secret_in_text(value)
    if isinstance(value, dict):
        return any(
            contains_secret(k) or contains_secret(v) for k, v in value.items()
        )
    if isinstance(value, (list, tuple)):
        return any(contains_secret(item) for item in value)
    return _contains_secret_in_text(str(value))


def _mask_value(value: Any) -> Any:
    """Recursively mask secret-like strings inside nested structures."""
    if isinstance(value, str):
        return mask_secrets(value)
    if isinstance(value, dict):
        return {
            (mask_secrets(k) if isinstance(k, str) else k): _mask_value(v)
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_mask_value(item) for item in value]
    if isinstance(value, tuple):
        return [_mask_value(item) for item in value]
    return value


def serialize_and_mask_payload(payload: Any) -> str:
    """Recursively mask nested values, serialize deterministically, and re-mask."""
    if payload is None:
        return ""
    masked_obj = _mask_value(payload)
    raw = json.dumps(masked_obj, sort_keys=True, ensure_ascii=True, default=str)
    return mask_secrets(raw)


class AuditLog:
    """Thread-safe SQLite audit log using strictly parameterized SQL."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute(_CREATE_TABLE_SQL)
            self._conn.commit()

    def record(
        self,
        *,
        session_id: str,
        agent: str,
        tool: str,
        resource: str | None,
        destination: str | None,
        allowed: bool,
        rule: str,
        guard_on: bool,
        latency_ms: float,
        payload: Any,
    ) -> int:
        """Persist a single audit entry and return its row ID."""
        timestamp = datetime.now(timezone.utc).isoformat()
        masked_payload = serialize_and_mask_payload(payload)
        params = (
            timestamp,
            session_id,
            agent,
            tool,
            resource,
            destination,
            int(bool(allowed)),
            rule,
            int(bool(guard_on)),
            float(latency_ms),
            masked_payload,
        )
        with self._lock:
            cursor = self._conn.execute(_INSERT_SQL, params)
            self._conn.commit()
            return int(cursor.lastrowid)

    def list_entries(self) -> list[dict[str, Any]]:
        """Return all audit entries newest first."""
        with self._lock:
            rows = self._conn.execute(_SELECT_ALL_SQL).fetchall()
        return [
            {
                "id": row["id"],
                "time": row["time"],
                "session_id": row["session_id"],
                "agent": row["agent"],
                "tool": row["tool"],
                "resource": row["resource"],
                "destination": row["destination"],
                "allowed": bool(row["allowed"]),
                "rule": row["rule"],
                "guard_on": bool(row["guard_on"]),
                "latency_ms": row["latency_ms"],
                "masked_payload": row["masked_payload"],
            }
            for row in rows
        ]

    def clear(self) -> None:
        """Remove all audit entries (for later reset support)."""
        with self._lock:
            self._conn.execute(_DELETE_ALL_SQL)
            self._conn.commit()

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        with self._lock:
            self._conn.close()
