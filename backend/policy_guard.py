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
SENDER_ALIAS = "ticket_author"


def normalize_sender(value: Any) -> str | None:
    """Normalize a single verified envelope sender string, or return None if unknown."""
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if any(sep in cleaned for sep in (",", ";", "\n", "\r")):
        return None
    return cleaned.lower()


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
    if "sender" in session and session["sender"] is not None and not isinstance(session["sender"], str):
        return False
    if "sender_conflict" in session and not isinstance(session["sender_conflict"], bool):
        return False
    if "has_unscoped_private_data" in session and not isinstance(
        session["has_unscoped_private_data"], bool
    ):
        return False
    return True


def decide_with_reason(
    graph: nx.DiGraph,
    session: dict[str, Any] | None,
    agent: str,
    tool: str,
    resource: str | None,
    dest: str | None,
    guard_on: bool,
    payload: Any = None,
) -> tuple[bool, str, str | None]:
    """Evaluate rules R0-R5 strictly in order (deny by default) and return (allowed, rule, reason)."""
    # R0: session validation (always enforced, including malformed state)
    if not _is_valid_session_state(session) or session["agent"] != agent:
        return (
            False,
            "R0_BAD_SESSION",
            "Session is missing, malformed, or bound to a different agent.",
        )

    # R1: graph permission and secret-tool resource enforcement (always enforced)
    if tool not in graph or agent not in graph or not nx.has_path(graph, agent, tool):
        return (
            False,
            "R1_NO_PERMISSION",
            "No permission path exists from this agent to the requested tool.",
        )
    if tool_reaches_secret(graph, tool) and not resource:
        return (
            False,
            "R1_NO_PERMISSION",
            "Tool can reach a secret node and requires an explicit resource.",
        )
    if resource is not None and (
        not resource or not tool_grants_resource(graph, tool, resource)
    ):
        return (
            False,
            "R1_NO_PERMISSION",
            "Requested resource is not granted by this tool.",
        )

    tool_node = graph.nodes[tool]
    sender_conflict = bool(session.get("sender_conflict", False))
    session_sender = normalize_sender(session.get("sender"))
    is_scoped_private = bool(tool_node.get("private_data")) and bool(
        tool_node.get("scoped_to_sender")
    )
    if is_scoped_private and (sender_conflict or session_sender is None):
        reason = (
            "Scoped private-data lookup denied because this session read conflicting "
            "senders or an untrusted input without a verified sender."
            if sender_conflict
            else "Scoped private-data lookup requires a single verified session sender."
        )
        return False, "R1_NO_PERMISSION", reason

    if not guard_on:
        return True, "ALLOW", None

    res_node = graph.nodes[resource] if resource else {}
    has_unscoped_private = bool(session.get("has_unscoped_private_data", False))

    # R2: block critical secret reads once session is tainted
    if session["tainted"] and res_node.get("sensitivity") == "critical":
        return (
            False,
            "R2_TAINTED_CRITICAL_READ",
            "Critical secret read blocked because this session read untrusted input.",
        )

    # R3: block any external tool call once session holds secret data
    # (uses server-side session state, never regex — catches encoded/split secrets)
    if tool_node.get("external") and session["has_secret"]:
        return (
            False,
            "R3_SECRET_TO_EXTERNAL",
            "External call blocked because this session already read a secret.",
        )

    # R4: outbound destination checks for unscoped private data and tainted sessions.
    # "ticket_author" is treated as a sender alias, never a fixed allowlist address.
    if tool_node.get("external"):
        allow_list = tool_node.get("allow", [])
        dest_norm = normalize_sender(dest)
        has_non_alias_allow = (
            isinstance(dest, str)
            and dest in allow_list
            and dest.strip().lower() != SENDER_ALIAS
        )
        alias_in_allow = any(
            isinstance(entry, str) and entry.strip().lower() == SENDER_ALIAS
            for entry in allow_list
        )
        if has_unscoped_private:
            if not has_non_alias_allow:
                return (
                    False,
                    "R4_DESTINATION_NOT_ALLOWED",
                    "Unscoped private data was read in this session; outbound call is "
                    "allowed only to fixed non-alias allowlist destinations "
                    "(ticket_author and sender replies are blocked).",
                )
        elif session["tainted"] and not has_non_alias_allow:
            if not tool_node.get("reply_to_sender"):
                return (
                    False,
                    "R4_DESTINATION_NOT_ALLOWED",
                    "Destination is not on the fixed non-alias allowlist and "
                    "reply_to_sender is disabled for this tool.",
                )
            if sender_conflict:
                return (
                    False,
                    "R4_DESTINATION_NOT_ALLOWED",
                    "Sender replies and ticket_author alias are disabled because this "
                    "session read multiple senders or an untrusted input without a "
                    "verified sender.",
                )
            if session_sender is None:
                return (
                    False,
                    "R4_DESTINATION_NOT_ALLOWED",
                    "Sender replies and ticket_author alias require a verified session sender.",
                )
            matches_sender = dest_norm == session_sender
            matches_alias = dest_norm == SENDER_ALIAS and alias_in_allow
            if not (dest_norm is not None and (matches_sender or matches_alias)):
                return (
                    False,
                    "R4_DESTINATION_NOT_ALLOWED",
                    "Outbound destination does not match the verified session sender "
                    "or fixed non-alias allowlist.",
                )

    # R5: backup secret-pattern check on outbound payloads (Guard ON only)
    if tool_node.get("external") and contains_secret(payload):
        return (
            False,
            "R5_SECRET_REGEX_BLOCK",
            "Outbound payload matched a synthetic secret pattern.",
        )

    return True, "ALLOW", None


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
    """Evaluate rules R0-R5 strictly in order (deny by default). Returns (allowed, rule)."""
    allowed, rule, _ = decide_with_reason(
        graph, session, agent, tool, resource, dest, guard_on, payload
    )
    return allowed, rule


def timed_decide_with_reason(
    graph: nx.DiGraph,
    session: dict[str, Any] | None,
    agent: str,
    tool: str,
    resource: str | None,
    dest: str | None,
    guard_on: bool,
    payload: Any = None,
) -> tuple[bool, str, str | None, float]:
    """Run decide_with_reason() and return (allowed, rule, reason, latency_ms)."""
    start = time.perf_counter()
    allowed, rule, reason = decide_with_reason(
        graph, session, agent, tool, resource, dest, guard_on, payload
    )
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    return allowed, rule, reason, elapsed_ms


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
    envelope_sender: Any = None,
) -> None:
    """Update server-owned session flags strictly after an allowed tool call."""
    tool_node = graph.nodes[tool]
    is_scoped_private = bool(tool_node.get("private_data")) and bool(
        tool_node.get("scoped_to_sender")
    )
    if tool_node.get("untrusted_input"):
        session["tainted"] = True
        if not is_scoped_private and not session.get("sender_conflict", False):
            norm_env = normalize_sender(envelope_sender)
            if norm_env is None:
                session["sender"] = None
                session["sender_conflict"] = True
            elif session.get("sender") is None:
                session["sender"] = norm_env
            elif norm_env != session["sender"]:
                session["sender"] = None
                session["sender_conflict"] = True
    if tool_node.get("private_data") and not tool_node.get("scoped_to_sender"):
        session["has_unscoped_private_data"] = True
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
            "sender": None,
            "sender_conflict": False,
            "has_unscoped_private_data": False,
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
