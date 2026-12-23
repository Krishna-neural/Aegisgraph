"""Authentication, server-owned sessions, and deterministic guard rules (R0-R5)."""

from __future__ import annotations

import json
import os
import secrets
import time
from typing import Any

import networkx as nx

from backend.audit_log import contains_secret
from backend.graph_engine import tool_grants_resource, tool_reaches_secret

DEFAULT_DEMO_AGENT_KEY = "FAKE_DEMO_AGENT_KEY_LOCAL_ONLY"
DEFAULT_DEMO_AGENT_ID = "agent_support"


def load_agent_keys() -> dict[str, str]:
    """Load key -> agent_id mapping from AEGIS_AGENT_KEYS, or local demo fallback.

    Does NOT load .env automatically. If AEGIS_AGENT_KEYS is present in the
    environment, it must be valid non-empty JSON mapping non-empty strings to
    non-empty strings; otherwise ValueError is raised (fail closed).
    """
    if "AEGIS_AGENT_KEYS" not in os.environ:
        return {DEFAULT_DEMO_AGENT_KEY: DEFAULT_DEMO_AGENT_ID}

    raw = os.environ["AEGIS_AGENT_KEYS"]
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError("AEGIS_AGENT_KEYS must be valid JSON") from exc

    if not isinstance(parsed, dict) or not parsed:
        raise ValueError("AEGIS_AGENT_KEYS must be a non-empty JSON object")

    key_map: dict[str, str] = {}
    for key, agent_id in parsed.items():
        if (
            not isinstance(key, str)
            or not key.strip()
            or not isinstance(agent_id, str)
            or not agent_id.strip()
        ):
            raise ValueError(
                "AEGIS_AGENT_KEYS entries must map non-empty strings to non-empty strings"
            )
        key_map[key] = agent_id
    return key_map


def _is_valid_session_state(session: Any) -> bool:
    if not isinstance(session, dict):
        return False
    if not isinstance(session.get("agent"), str) or not session["agent"].strip():
        return False
    if not isinstance(session.get("tainted"), bool):
        return False
    if not isinstance(session.get("has_secret"), bool):
        return False
    return True


def decide(
    graph: nx.DiGraph,
    session: dict[str, Any] | None,
    agent: str,
    tool: str,
    resource: str | None,
    dest: str | None,
    guard_on: bool,
    payload: Any = None,
) -> tuple[bool, str]:
    """Evaluate rules R0-R5 strictly in order (deny by default).

    session = {'agent': str, 'tainted': bool, 'has_secret': bool}.
    Returns (allowed, rule).
    """
    # R0: session validation (always enforced, including malformed state)
    if not _is_valid_session_state(session) or session["agent"] != agent:
        return False, "R0_BAD_SESSION"

    # R1: graph permission and secret-tool resource enforcement (always enforced)
    if tool not in graph or agent not in graph or not nx.has_path(graph, agent, tool):
        return False, "R1_NO_PERMISSION"
    if tool_reaches_secret(graph, tool) and not resource:
        return False, "R1_NO_PERMISSION"
    if resource is not None and (
        not resource or not tool_grants_resource(graph, tool, resource)
    ):
        return False, "R1_NO_PERMISSION"

    if not guard_on:
        return True, "ALLOW"

    res_node = graph.nodes[resource] if resource else {}
    tool_node = graph.nodes[tool]

    # R2: block critical secret reads once session is tainted
    if session["tainted"] and res_node.get("sensitivity") == "critical":
        return False, "R2_TAINTED_CRITICAL_READ"

    # R3: block any external tool call once session holds secret data
    # (uses server-side session state, never regex — catches encoded/split secrets)
    if tool_node.get("external") and session["has_secret"]:
        return False, "R3_SECRET_TO_EXTERNAL"

    # R4: block external destinations outside allowlist when session is tainted
    if (
        tool_node.get("external")
        and session["tainted"]
        and dest not in tool_node.get("allow", [])
    ):
        return False, "R4_DESTINATION_NOT_ALLOWED"

    # R5: backup secret-pattern check on outbound payloads (Guard ON only)
    if tool_node.get("external") and contains_secret(payload):
        return False, "R5_SECRET_REGEX_BLOCK"

    return True, "ALLOW"


def timed_decide(
    graph: nx.DiGraph,
    session: dict[str, Any] | None,
    agent: str,
    tool: str,
    resource: str | None,
    dest: str | None,
    guard_on: bool,
    payload: Any = None,
) -> tuple[bool, str, float]:
    """Run decide() and return (allowed, rule, latency_ms)."""
    start = time.perf_counter()
    allowed, rule = decide(
        graph, session, agent, tool, resource, dest, guard_on, payload
    )
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    return allowed, rule, elapsed_ms


def update(
    graph: nx.DiGraph,
    session: dict[str, Any],
    tool: str,
    resource: str | None,
) -> None:
    """Update server-owned session flags strictly after an allowed tool call."""
    if graph.nodes[tool].get("untrusted_input"):
        session["tainted"] = True
    if resource and graph.nodes[resource].get("type") == "secret":
        session["has_secret"] = True


class PolicyGuard:
    """Manages agent key authentication, server-owned sessions, and guard state."""

    def __init__(
        self,
        agent_keys: dict[str, str] | None = None,
        guard_on: bool = True,
    ) -> None:
        self._agent_keys = load_agent_keys() if agent_keys is None else dict(agent_keys)
        if not self._agent_keys:
            raise ValueError("agent_keys must be non-empty")
        self.guard_on: bool = bool(guard_on)
        self._sessions: dict[str, dict[str, Any]] = {}

    def authenticate(self, api_key: str | None) -> str | None:
        """Constant-time check of X-Agent-Key across all configured keys."""
        if not isinstance(api_key, str) or not api_key:
            return None
        matched_agent: str | None = None
        for configured_key, agent_id in self._agent_keys.items():
            if secrets.compare_digest(api_key, configured_key):
                matched_agent = agent_id
        return matched_agent

    def create_session(self, agent: str) -> str:
        """Create a fresh untainted server-owned session bound to agent."""
        session_id = secrets.token_urlsafe(32)
        self._sessions[session_id] = {
            "agent": agent,
            "tainted": False,
            "has_secret": False,
        }
        return session_id

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        """Return server-owned session dict or None."""
        return self._sessions.get(session_id)

    def clear_sessions(self) -> None:
        """Remove all active server-owned sessions."""
        self._sessions.clear()

    def set_guard(self, on: bool) -> bool:
        """Set guard_on strictly using a boolean and return the updated value."""
        if not isinstance(on, bool):
            raise ValueError("guard state must be a boolean")
        self.guard_on = on
        return self.guard_on
