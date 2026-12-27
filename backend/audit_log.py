"""SQLite audit logging with parameterized SQL, recursive secret masking, and clear()."""

from __future__ import annotations

import base64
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
# Case-sensitive uppercase FAKE_* tokens stay matched anywhere (preserving
# embedded keys such as "key_with_FAKE_TOKEN_99").
_FAKE_UPPER_PATTERN = re.compile(r"FAKE_[A-Z0-9_]+")
# Lowercase/mixed-case or separator-split synthetic secrets require a leading
# word boundary and a credential-style keyword segment after "_" so ordinary
# identifiers/paths like my_fake_data, test_fake_user_id, fake_ticket_fixture,
# or src/tests/fake_helpers.py are not flagged.
_FAKE_LOWER_OR_SPLIT_PATTERN = re.compile(
    r"(?i)(?<![A-Za-z0-9_])F[\s.\-]?A[\s.\-]?K[\s.\-]?E[\s.\-]*_[\s.\-]*"
    r"(?:PROD|STAGING|DB|URL|API|KEY|TOKEN|SECRET|PASS(?:WORD)?|CRED|AUTH)"
    r"[A-Z0-9]*(?:[._\-][A-Z0-9]+){0,12}"
)
_SECRET_PATTERNS: tuple[re.Pattern[str], ...] = (
    _FAKE_UPPER_PATTERN,
    _FAKE_LOWER_OR_SPLIT_PATTERN,
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"sk-[A-Za-z0-9_-]{20,}"),
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
    re.compile(r"(?i)\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?)://[^\s\"']+"),
)
# Bounded single-pass base64 token scan (no recursive decoding).
_B64_TOKEN_PATTERN = re.compile(
    r"(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{16,256}={0,2}(?![A-Za-z0-9+/=])"
)
_MAX_B64_TOKENS = 32
_MAX_B64_BYTES = 192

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
    masked_payload TEXT NOT NULL,
    graph_label TEXT,
    graph_hash TEXT,
    event_source TEXT,
    reason TEXT
)
"""

_CREATE_GRAPH_HASH_INDEX_SQL = (
    "CREATE INDEX IF NOT EXISTS idx_audit_log_graph_hash ON audit_log (graph_hash)"
)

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
    masked_payload,
    graph_label,
    graph_hash,
    event_source,
    reason
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    masked_payload,
    graph_label,
    graph_hash,
    event_source,
    reason
FROM audit_log
ORDER BY id DESC
"""

_DELETE_ALL_SQL = "DELETE FROM audit_log"


def _contains_direct_secret(text: str) -> bool:
    if _KV_SECRET_PATTERN.search(text):
        return True
    return any(pattern.search(text) for pattern in _SECRET_PATTERNS)


def _b64_token_contains_secret(token: str) -> bool:
    """Single-pass bounded base64 decode check against direct secret patterns only."""
    if len(token) % 4 != 0:
        return False
    try:
        decoded_bytes = base64.b64decode(token, validate=True)
    except Exception:
        return False
    if not decoded_bytes or len(decoded_bytes) > _MAX_B64_BYTES:
        return False
    try:
        decoded_text = decoded_bytes.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        return False
    return _contains_direct_secret(decoded_text)


def mask_secrets(text: str) -> str:
    """Replace known direct and single-pass base64 secret patterns with [REDACTED]."""
    masked = _KV_SECRET_PATTERN.sub(r"\1=[REDACTED]", text)
    for pattern in _SECRET_PATTERNS:
        masked = pattern.sub("[REDACTED]", masked)

    checked = 0

    def _replace_b64(match: re.Match[str]) -> str:
        nonlocal checked
        if checked >= _MAX_B64_TOKENS:
            return match.group(0)
        checked += 1
        token = match.group(0)
        return "[REDACTED]" if _b64_token_contains_secret(token) else token

    return _B64_TOKEN_PATTERN.sub(_replace_b64, masked)


def _contains_secret_in_text(text: str) -> bool:
    if _contains_direct_secret(text):
        return True
    for idx, match in enumerate(_B64_TOKEN_PATTERN.finditer(text)):
        if idx >= _MAX_B64_TOKENS:
            break
        if _b64_token_contains_secret(match.group(0)):
            return True
    return False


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
            self._migrate_schema()
            self._conn.execute(_CREATE_GRAPH_HASH_INDEX_SQL)
            self._conn.commit()

    def _migrate_schema(self) -> None:
        """Add nullable provenance columns to legacy DBs without altering old rows."""
        existing = {
            row["name"]
            for row in self._conn.execute("PRAGMA table_info(audit_log)").fetchall()
        }
        if "graph_label" not in existing:
            self._conn.execute("ALTER TABLE audit_log ADD COLUMN graph_label TEXT")
        if "graph_hash" not in existing:
            self._conn.execute("ALTER TABLE audit_log ADD COLUMN graph_hash TEXT")
        if "event_source" not in existing:
            self._conn.execute("ALTER TABLE audit_log ADD COLUMN event_source TEXT")
        if "reason" not in existing:
            self._conn.execute("ALTER TABLE audit_log ADD COLUMN reason TEXT")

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
        graph_label: str | None = None,
        graph_hash: str | None = None,
        event_source: str | None = None,
        reason: str | None = None,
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
            graph_label,
            graph_hash,
            event_source,
            mask_secrets(reason) if isinstance(reason, str) else None,
        )
        with self._lock:
            cursor = self._conn.execute(_INSERT_SQL, params)
            self._conn.commit()
            return int(cursor.lastrowid)

    def list_entries(self) -> list[dict[str, Any]]:
        """Return all audit entries newest first, preserving legacy rows as legacy/unknown."""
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
                "graph_label": (
                    row["graph_label"]
                    if row["graph_label"] is not None
                    else "legacy/unknown"
                ),
                "graph_hash": row["graph_hash"],
                "event_source": (
                    row["event_source"]
                    if row["event_source"] is not None
                    else "legacy/unknown"
                ),
                "reason": row["reason"],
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
