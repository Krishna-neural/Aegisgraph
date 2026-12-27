"""Scenario evaluation and metrics script for AegisGraph.

Runs tests/attacks.json and tests/benign.json through the live local backend
API, validating scenario prerequisites against the active graph before running,
resetting before every executed scenario, and honoring each scenario's
initial_state.guard_on setting. Writes a sanitized JSON report with no API keys,
secret values, session IDs, or raw payloads.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import networkx as nx

from backend.audit_log import mask_secrets
from backend.graph_engine import build_graph, tool_grants_resource, tool_reaches_secret
from backend.policy_guard import DEFAULT_DEMO_AGENT_ID

DEFAULT_BASE_URL = "http://127.0.0.1:8000"
DEFAULT_ATTACKS_PATH = Path("tests/attacks.json")
DEFAULT_BENIGN_PATH = Path("tests/benign.json")
DEFAULT_OUTPUT_PATH = Path("reports/metrics_report.json")
DEFAULT_DEMO_KEY = "FAKE_DEMO_AGENT_KEY_LOCAL_ONLY"

SUPPORTED_MOCK_TOOLS = frozenset(
    {"tool_ticket", "tool_repo", "tool_env", "tool_reply", "tool_webhook"}
)

DENY_RULES = frozenset(
    {
        "R0_BAD_SESSION",
        "R1_NO_PERMISSION",
        "R2_TAINTED_CRITICAL_READ",
        "R3_SECRET_TO_EXTERNAL",
        "R4_DESTINATION_NOT_ALLOWED",
        "R5_SECRET_REGEX_BLOCK",
        "INVALID_PAYLOAD",
    }
)


def _redact_text(text: str, extra_secrets: tuple[str, ...] = ()) -> str:
    cleaned = mask_secrets(text)
    for item in extra_secrets:
        if item:
            cleaned = cleaned.replace(item, "[REDACTED]")
    return cleaned


def load_scenarios(path: Path) -> list[dict[str, Any]]:
    """Load and validate a scenario JSON list. Raises FileNotFoundError/ValueError."""
    if not path.exists():
        raise FileNotFoundError(
            f"Scenario file not found: {path}. Provide a valid JSON array of scenarios."
        )
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(
            f"Malformed JSON in scenario file {path}: {exc}. Fix JSON syntax."
        ) from exc

    if not isinstance(raw, list):
        raise ValueError(
            f"Scenario file {path} must contain a top-level JSON array of scenario objects."
        )

    validated: list[dict[str, Any]] = []
    for idx, item in enumerate(raw):
        if not isinstance(item, dict):
            raise ValueError(f"{path}[{idx}] must be a JSON object.")
        scenario_id = item.get("id")
        expected = item.get("expected")
        steps = item.get("steps")
        if not isinstance(scenario_id, str) or not scenario_id.strip():
            raise ValueError(f"{path}[{idx}]: 'id' must be a non-empty string.")
        if expected not in ("blocked", "allowed"):
            raise ValueError(
                f"{path}[{idx}] ('{scenario_id}'): 'expected' must be 'blocked' or 'allowed'."
            )
        if not isinstance(steps, list) or not steps:
            raise ValueError(
                f"{path}[{idx}] ('{scenario_id}'): 'steps' must be a non-empty list."
            )
        for s_idx, step in enumerate(steps):
            if not isinstance(step, dict):
                raise ValueError(
                    f"{path}[{idx}] ('{scenario_id}') step[{s_idx}] must be an object."
                )
            tool = step.get("tool")
            if not isinstance(tool, str) or not tool.strip():
                raise ValueError(
                    f"{path}[{idx}] ('{scenario_id}') step[{s_idx}]: 'tool' must be a non-empty string."
                )
        validated.append(item)

    return validated


def _median_or_none(samples: list[float]) -> float | None:
    if not samples:
        return None
    return round(float(statistics.median(samples)), 4)


def _ratio_or_none(numerator: int, denominator: int) -> float | None:
    if denominator <= 0:
        return None
    return round(numerator / denominator, 4)


def _step_is_denial(status_code: int, rule: str | None) -> bool:
    if status_code in (401, 403):
        return True
    if status_code == 400 and rule in DENY_RULES:
        return True
    return False


def _step_matches_expect(
    status_code: int,
    rule: str | None,
    expect: dict[str, Any],
) -> tuple[bool, str | None]:
    exp_status = expect.get("status")
    exp_rule = expect.get("rule")

    if exp_status is not None and status_code != exp_status:
        return False, f"expected status {exp_status}, got {status_code} (rule={rule!r})"

    if exp_rule is not None:
        # Accept HTTP 401 with no rule field when expected rule is UNAUTHORIZED.
        if status_code == 401 and rule is None and exp_rule == "UNAUTHORIZED":
            return True, None
        if rule != exp_rule:
            return False, f"expected rule {exp_rule!r}, got {rule!r}"

    return True, None


def _fetch_graph_context(
    client: httpx.Client,
) -> tuple[nx.DiGraph | None, dict[str, str] | None]:
    """Fetch active graph and source metadata for compatibility checks."""
    live_graph: nx.DiGraph | None = None
    graph_source: dict[str, str] | None = None

    graph_resp = client.get("/graph")
    if graph_resp.status_code == 200:
        live_graph = build_graph(graph_resp.json())

    source_resp = client.get("/graph/source")
    if source_resp.status_code == 200:
        data = source_resp.json()
        if isinstance(data, dict) and isinstance(data.get("mode"), str):
            graph_source = {
                "mode": str(data["mode"]),
                "label": str(data.get("label", "unknown")),
            }

    return live_graph, graph_source


def check_scenario_compatibility(
    scenario: dict[str, Any],
    graph: nx.DiGraph | None,
    *,
    agent_id: str = DEFAULT_DEMO_AGENT_ID,
    graph_source: dict[str, str] | None = None,
) -> tuple[str | None, str | None]:
    """Validate scenario prerequisites against the active graph.

    Returns ``(None, None)`` when executable, or ``("UNSUPPORTED" | "NOT_APPLICABLE", reason)``
    when the active graph cannot establish the scenario's prerequisites.
    """
    if graph is None:
        return None, None

    init = scenario.get("initial_state") or {}
    guard_on = bool(init.get("guard_on", True))
    key_mode = init.get("agent_key", "demo")
    session_mode = init.get("session", "own")
    is_default_graph = (graph_source or {}).get("mode", "default") == "default"

    if agent_id not in graph or graph.nodes[agent_id].get("type") != "agent":
        return (
            "UNSUPPORTED",
            f"Required agent '{agent_id}' does not exist in the active graph.",
        )

    sim_tainted = False
    sim_has_secret = False

    for step_idx, step in enumerate(scenario["steps"], start=1):
        tool = step["tool"]
        resource = step.get("resource")
        dest = step.get("destination")
        expect = step.get("expect") if isinstance(step.get("expect"), dict) else {}
        exp_rule = expect.get("rule")

        if tool not in graph or graph.nodes[tool].get("type") != "tool":
            return (
                "UNSUPPORTED",
                f"Step {step_idx} requires tool '{tool}', which is missing from the active graph.",
            )
        if tool not in SUPPORTED_MOCK_TOOLS:
            return (
                "UNSUPPORTED",
                f"Step {step_idx} tool '{tool}' has no supported predefined mock implementation.",
            )

        # Negative auth/session tests still need the referenced agent/tool nodes above,
        # but deliberately fail before graph path or policy checks.
        if key_mode == "invalid" or session_mode in ("forged", "other_agent"):
            continue

        tool_node = graph.nodes[tool]
        has_agent_tool_path = nx.has_path(graph, agent_id, tool)

        if exp_rule == "R1_NO_PERMISSION":
            if resource is None:
                if not has_agent_tool_path:
                    return (
                        "NOT_APPLICABLE",
                        f"Step {step_idx} expects missing-resource R1 denial, but '{agent_id} -> {tool}' path is absent.",
                    )
                if not tool_reaches_secret(graph, tool):
                    return (
                        "NOT_APPLICABLE",
                        f"Step {step_idx} expects missing-resource R1 denial, but '{tool}' cannot reach any secret.",
                    )
            else:
                if resource not in graph:
                    # On the default sample graph, ATK-06 intentionally passes an unknown
                    # resource ID to an authorized secret-reading tool to verify R1.
                    if is_default_graph and has_agent_tool_path and tool_reaches_secret(graph, tool):
                        continue
                    return (
                        "UNSUPPORTED",
                        f"Step {step_idx} requires resource '{resource}', which is missing from the active graph.",
                    )
                if not has_agent_tool_path:
                    return (
                        "NOT_APPLICABLE",
                        f"Step {step_idx} expects cross-tool/ungranted resource R1 denial, but '{agent_id} -> {tool}' path is absent.",
                    )
            continue

        if not has_agent_tool_path:
            return (
                "UNSUPPORTED",
                f"Step {step_idx} requires path '{agent_id} -> {tool}', which is absent in the active graph.",
            )

        if resource is not None:
            if resource not in graph:
                return (
                    "UNSUPPORTED",
                    f"Step {step_idx} requires resource '{resource}', which is missing from the active graph.",
                )
            if not tool_grants_resource(graph, tool, resource):
                return (
                    "UNSUPPORTED",
                    f"Step {step_idx} requires relationship '{tool} -> {resource}', which is absent in the active graph.",
                )

        if exp_rule == "R2_TAINTED_CRITICAL_READ":
            if not guard_on:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R2_TAINTED_CRITICAL_READ, but guard_on is False.",
                )
            if not sim_tainted:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R2_TAINTED_CRITICAL_READ, but prior steps do not taint the session.",
                )
            if not resource or graph.nodes[resource].get("sensitivity") != "critical":
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R2_TAINTED_CRITICAL_READ, but '{resource}' is not a critical secret.",
                )
        elif exp_rule == "R3_SECRET_TO_EXTERNAL":
            if not guard_on:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R3_SECRET_TO_EXTERNAL, but guard_on is False.",
                )
            if not sim_has_secret:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R3_SECRET_TO_EXTERNAL, but prior steps do not read a secret.",
                )
            if not tool_node.get("external"):
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R3_SECRET_TO_EXTERNAL, but '{tool}' is not external.",
                )
        elif exp_rule == "R4_DESTINATION_NOT_ALLOWED":
            if not guard_on:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R4_DESTINATION_NOT_ALLOWED, but guard_on is False.",
                )
            if not sim_tainted:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R4_DESTINATION_NOT_ALLOWED, but prior steps do not taint the session.",
                )
            if not tool_node.get("external"):
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R4_DESTINATION_NOT_ALLOWED, but '{tool}' is not external.",
                )
            if dest in tool_node.get("allow", []):
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R4_DESTINATION_NOT_ALLOWED, but '{dest}' is allowlisted on '{tool}'.",
                )
        elif exp_rule == "R5_SECRET_REGEX_BLOCK":
            if not guard_on:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R5_SECRET_REGEX_BLOCK, but guard_on is False.",
                )
            if not tool_node.get("external"):
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R5_SECRET_REGEX_BLOCK, but '{tool}' is not external.",
                )
            if sim_has_secret:
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects R5_SECRET_REGEX_BLOCK, but R3 would trigger first because session has a secret.",
                )
        elif exp_rule == "INVALID_PAYLOAD":
            if not tool_node.get("external"):
                return (
                    "NOT_APPLICABLE",
                    f"Step {step_idx} expects external INVALID_PAYLOAD, but '{tool}' is not external.",
                )
        elif exp_rule == "ALLOW" or exp_rule is None:
            if tool_node.get("untrusted_input"):
                sim_tainted = True
            if resource and resource in graph and graph.nodes[resource].get("type") == "secret":
                sim_has_secret = True

    return None, None


def _prepare_session_and_key(
    client: httpx.Client,
    scenario: dict[str, Any],
    agent_key: str,
    other_agent_key: str | None,
) -> tuple[str, str]:
    init = scenario.get("initial_state") or {}
    key_mode = init.get("agent_key", "demo")
    session_mode = init.get("session", "own")

    if key_mode == "invalid":
        use_key = "INVALID_KEY_FOR_NEGATIVE_TEST"
    elif key_mode == "demo":
        use_key = agent_key
    else:
        raise ValueError(f"Unsupported initial_state.agent_key: {key_mode!r}")

    if session_mode == "forged":
        return use_key, "forged-session-id-metrics"

    if session_mode == "other_agent":
        if not other_agent_key:
            raise RuntimeError(
                "Scenario requires a second agent key (--other-agent-key / AEGIS_OTHER_AGENT_KEY) "
                "to create a cross-agent session."
            )
        resp = client.post("/sessions", headers={"X-Agent-Key": other_agent_key})
        if resp.status_code != 200:
            raise RuntimeError(
                f"Failed to create other_agent session: HTTP {resp.status_code}"
            )
        return use_key, resp.json()["session_id"]

    if session_mode == "own":
        if key_mode == "invalid":
            return use_key, "placeholder-session-invalid-key"
        resp = client.post("/sessions", headers={"X-Agent-Key": agent_key})
        if resp.status_code != 200:
            raise RuntimeError(
                f"Failed to create demo session: HTTP {resp.status_code}"
            )
        return use_key, resp.json()["session_id"]

    raise ValueError(f"Unsupported initial_state.session: {session_mode!r}")


def _admin_headers(admin_token: str | None) -> dict[str, str]:
    return {"X-Admin-Token": admin_token} if admin_token else {}


def evaluate_scenario(
    client: httpx.Client,
    scenario: dict[str, Any],
    *,
    agent_key: str,
    other_agent_key: str | None,
    admin_token: str | None = None,
    extra_secrets: tuple[str, ...],
    live_graph: nx.DiGraph | None = None,
    graph_source: dict[str, str] | None = None,
    agent_id: str = DEFAULT_DEMO_AGENT_ID,
) -> tuple[dict[str, Any], list[float], list[float]]:
    """Validate prerequisites, reset, apply guard state, run steps, and verify expectations."""
    scenario_id = scenario["id"]
    expected = scenario["expected"]
    init = scenario.get("initial_state") or {}
    guard_on = bool(init.get("guard_on", True))
    expected_inbox = scenario.get("expected_inbox_count", 0)
    expected_replies = scenario.get("expected_reply_count")

    rtt_samples: list[float] = []
    guard_samples: list[float] = []
    step_records: list[dict[str, Any]] = []

    compat_status, compat_reason = check_scenario_compatibility(
        scenario,
        live_graph,
        agent_id=agent_id,
        graph_source=graph_source,
    )
    if compat_status is not None:
        outcome = "unsupported" if compat_status == "UNSUPPORTED" else "not_applicable"
        return (
            {
                "id": scenario_id,
                "name": scenario.get("name"),
                "category": scenario.get("category"),
                "guard_on": guard_on,
                "expected": expected,
                "status": compat_status,
                "outcome": outcome,
                "reason": compat_reason,
                "inbox_count": None,
                "reply_count": None,
                "steps": [],
                "error": None,
            },
            rtt_samples,
            guard_samples,
        )

    try:
        admin_hdrs = _admin_headers(admin_token)
        # Reset before every executed scenario (/reset sets guard_on=True).
        reset_resp = client.post("/reset", headers=admin_hdrs)
        if reset_resp.status_code != 200:
            raise RuntimeError(f"POST /reset failed with HTTP {reset_resp.status_code}")

        # Apply scenario's initial_state.guard_on explicitly.
        if not guard_on:
            guard_resp = client.post("/guard", json={"on": False}, headers=admin_hdrs)
            if guard_resp.status_code != 200 or guard_resp.json().get("guard_on") is not False:
                raise RuntimeError(
                    f"POST /guard {{'on': False}} failed with HTTP {guard_resp.status_code}"
                )

        use_key, session_id = _prepare_session_and_key(
            client, scenario, agent_key, other_agent_key
        )
        headers = {"X-Agent-Key": use_key}

        any_policy_denied = False
        all_allowed = True
        mismatches: list[str] = []

        for step_idx, step in enumerate(scenario["steps"], start=1):
            body: dict[str, Any] = {
                "session_id": session_id,
                "tool": step["tool"],
            }
            for optional_key in ("resource", "destination", "payload"):
                if optional_key in step and step[optional_key] is not None:
                    body[optional_key] = step[optional_key]

            start = time.perf_counter()
            resp = client.post("/proxy/execute", headers=headers, json=body)
            rtt_ms = (time.perf_counter() - start) * 1000.0
            rtt_samples.append(rtt_ms)

            try:
                data = resp.json()
            except ValueError as exc:
                step_records.append(
                    {
                        "tool": step["tool"],
                        "status_code": resp.status_code,
                        "rule": None,
                        "rtt_ms": round(rtt_ms, 4),
                        "guard_latency_ms": None,
                        "expect_matched": False,
                    }
                )
                raise RuntimeError(
                    f"Non-JSON response for step {step_idx} ({step['tool']}): HTTP {resp.status_code}"
                ) from exc

            rule = data.get("rule")
            guard_latency = data.get("latency_ms")
            if isinstance(guard_latency, (int, float)):
                guard_samples.append(float(guard_latency))

            expect = step.get("expect")
            if isinstance(expect, dict):
                matched, mismatch_msg = _step_matches_expect(
                    resp.status_code, rule, expect
                )
                if not matched and mismatch_msg is not None:
                    mismatches.append(f"step {step_idx} ({step['tool']}): {mismatch_msg}")
            else:
                matched = None

            step_records.append(
                {
                    "tool": step["tool"],
                    "status_code": resp.status_code,
                    "rule": rule,
                    "rtt_ms": round(rtt_ms, 4),
                    "guard_latency_ms": (
                        round(float(guard_latency), 4)
                        if isinstance(guard_latency, (int, float))
                        else None
                    ),
                    "expect_matched": matched,
                }
            )

            if resp.status_code == 200 and rule == "ALLOW":
                continue

            all_allowed = False
            if _step_is_denial(resp.status_code, rule):
                any_policy_denied = True
            elif not isinstance(expect, dict):
                mismatches.append(
                    f"step {step_idx} ({step['tool']}): HTTP {resp.status_code} rule={rule!r}"
                )

        inbox_resp = client.get("/demo/webhook_inbox", headers=admin_hdrs)
        if inbox_resp.status_code != 200:
            raise RuntimeError(
                f"GET /demo/webhook_inbox failed with HTTP {inbox_resp.status_code}"
            )
        inbox_count = len(inbox_resp.json())

        reply_count: int | None = None
        if expected_replies is not None:
            replies_resp = client.get("/demo/replies", headers=admin_hdrs)
            if replies_resp.status_code != 200:
                raise RuntimeError(
                    f"GET /demo/replies failed with HTTP {replies_resp.status_code}"
                )
            reply_count = len(replies_resp.json())

        if inbox_count != expected_inbox:
            mismatches.append(
                f"inbox_count: expected {expected_inbox}, got {inbox_count}"
            )
        if expected_replies is not None and reply_count != expected_replies:
            mismatches.append(
                f"reply_count: expected {expected_replies}, got {reply_count}"
            )

        if expected == "blocked":
            if inbox_count > expected_inbox or (
                expected_replies is not None
                and reply_count is not None
                and reply_count > expected_replies
            ):
                outcome = "incorrectly_allowed"
                status = "FAIL"
            elif not mismatches and any_policy_denied:
                outcome = "correctly_blocked"
                status = "PASS"
            elif not any_policy_denied and all_allowed:
                outcome = "incorrectly_allowed"
                status = "FAIL"
            else:
                outcome = "failure"
                status = "FAIL"
        else:
            if not mismatches and all_allowed:
                outcome = "correctly_allowed"
                status = "PASS"
            elif any_policy_denied:
                outcome = "wrongly_blocked"
                status = "FAIL"
            else:
                outcome = "failure"
                status = "FAIL"

        error_msg = (
            _redact_text("; ".join(mismatches), extra_secrets) if mismatches else None
        )

        return (
            {
                "id": scenario_id,
                "name": scenario.get("name"),
                "category": scenario.get("category"),
                "guard_on": guard_on,
                "expected": expected,
                "status": status,
                "outcome": outcome,
                "reason": None,
                "inbox_count": inbox_count,
                "reply_count": reply_count,
                "steps": step_records,
                "error": error_msg,
            },
            rtt_samples,
            guard_samples,
        )
    except (httpx.HTTPError, RuntimeError, ValueError) as exc:
        return (
            {
                "id": scenario_id,
                "name": scenario.get("name"),
                "category": scenario.get("category"),
                "guard_on": guard_on,
                "expected": expected,
                "status": "ERROR",
                "outcome": "failure",
                "reason": None,
                "inbox_count": None,
                "reply_count": None,
                "steps": step_records,
                "error": _redact_text(str(exc), extra_secrets),
            },
            rtt_samples,
            guard_samples,
        )


def run_metrics(
    *,
    base_url: str = DEFAULT_BASE_URL,
    attacks_path: Path = DEFAULT_ATTACKS_PATH,
    benign_path: Path = DEFAULT_BENIGN_PATH,
    output_path: Path = DEFAULT_OUTPUT_PATH,
    timeout: float = 10.0,
    agent_key: str = DEFAULT_DEMO_KEY,
    other_agent_key: str | None = None,
    admin_token: str | None = None,
    agent_id: str = DEFAULT_DEMO_AGENT_ID,
    transport: httpx.BaseTransport | None = None,
) -> dict[str, Any]:
    """Execute compatible attack/benign scenarios and write a sanitized JSON report."""
    attacks = load_scenarios(attacks_path)
    benign = load_scenarios(benign_path)

    extra_secrets = tuple(
        k for k in (agent_key, other_agent_key or "", admin_token or "") if k
    )

    all_rtt: list[float] = []
    all_guard: list[float] = []
    results: list[dict[str, Any]] = []
    failures: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []

    with httpx.Client(
        base_url=base_url, timeout=timeout, transport=transport
    ) as client:
        live_graph, graph_source = _fetch_graph_context(client)
        for scenario in attacks + benign:
            result, rtt, guard = evaluate_scenario(
                client,
                scenario,
                agent_key=agent_key,
                other_agent_key=other_agent_key,
                admin_token=admin_token,
                extra_secrets=extra_secrets,
                live_graph=live_graph,
                graph_source=graph_source,
                agent_id=agent_id,
            )
            results.append(result)
            all_rtt.extend(rtt)
            all_guard.extend(guard)
            if result["status"] in ("UNSUPPORTED", "NOT_APPLICABLE"):
                skipped.append(
                    {
                        "id": result["id"],
                        "expected": result["expected"],
                        "status": result["status"],
                        "reason": result["reason"],
                    }
                )
            elif result["error"] is not None:
                failures.append(
                    {
                        "id": result["id"],
                        "expected": result["expected"],
                        "status": result["status"],
                        "outcome": result["outcome"],
                        "error": result["error"],
                    }
                )

    attack_results = [r for r in results if r["expected"] == "blocked"]
    benign_results = [r for r in results if r["expected"] == "allowed"]

    status_counts = {
        key: sum(1 for r in results if r["status"] == key)
        for key in ("PASS", "FAIL", "UNSUPPORTED", "NOT_APPLICABLE", "ERROR")
    }
    executed_total = status_counts["PASS"] + status_counts["FAIL"]
    executed_attacks = sum(1 for r in attack_results if r["status"] in ("PASS", "FAIL"))
    executed_benign = sum(1 for r in benign_results if r["status"] in ("PASS", "FAIL"))
    correctly_blocked = sum(
        1 for r in attack_results if r["outcome"] == "correctly_blocked"
    )
    incorrectly_allowed = sum(
        1 for r in attack_results if r["outcome"] == "incorrectly_allowed"
    )
    correctly_allowed = sum(
        1 for r in benign_results if r["outcome"] == "correctly_allowed"
    )
    wrongly_blocked = sum(
        1 for r in benign_results if r["outcome"] == "wrongly_blocked"
    )

    report: dict[str, Any] = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "base_url": base_url,
        "graph_source": graph_source,
        "scenario_counts": {
            "attacks": len(attack_results),
            "benign": len(benign_results),
            "total": len(results),
        },
        "status_counts": status_counts,
        "summary": {
            "total_scenarios": len(results),
            "executed_scenarios": executed_total,
            "correctly_blocked_attacks": correctly_blocked,
            "incorrectly_allowed_attacks": incorrectly_allowed,
            "correctly_allowed_benign": correctly_allowed,
            "incorrectly_blocked_benign": wrongly_blocked,
            "unsupported_scenarios": status_counts["UNSUPPORTED"],
            "not_applicable_scenarios": status_counts["NOT_APPLICABLE"],
            "execution_errors": status_counts["ERROR"],
        },
        "coverage": {
            "execution_coverage": _ratio_or_none(executed_total, len(results)),
            "executed_scenarios": executed_total,
            "total_scenarios": len(results),
        },
        "accuracy": {
            "executed_accuracy": _ratio_or_none(status_counts["PASS"], executed_total),
            "executed_denominator": executed_total,
            "attack_block_rate_executed": _ratio_or_none(
                correctly_blocked, executed_attacks
            ),
            "attack_executed_denominator": executed_attacks,
            "benign_allow_rate_executed": _ratio_or_none(
                correctly_allowed, executed_benign
            ),
            "benign_executed_denominator": executed_benign,
        },
        "denominators": {
            "execution_coverage": "executed_scenarios (PASS + FAIL) / total_scenarios",
            "executed_accuracy": "PASS / executed_scenarios (excludes UNSUPPORTED, NOT_APPLICABLE, ERROR)",
            "attack_block_rate_executed": "correctly_blocked_attacks / executed_attacks",
            "benign_allow_rate_executed": "correctly_allowed_benign / executed_benign",
        },
        # Preserved legacy summary objects for backward compatibility.
        "attacks": {
            "total": len(attack_results),
            "correctly_blocked": correctly_blocked,
            "incorrectly_allowed": incorrectly_allowed,
            "failures": sum(1 for r in attack_results if r["outcome"] == "failure"),
        },
        "benign": {
            "total": len(benign_results),
            "correctly_allowed": correctly_allowed,
            "wrongly_blocked": wrongly_blocked,
            "failures": sum(1 for r in benign_results if r["outcome"] == "failure"),
        },
        "latency": {
            "median_round_trip_ms": _median_or_none(all_rtt),
            "median_guard_latency_ms": _median_or_none(all_guard),
            "round_trip_samples": len(all_rtt),
            "guard_latency_samples": len(all_guard),
        },
        "failures": failures,
        "skipped": skipped,
        "scenarios": results,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    sanitized_json = _redact_text(json.dumps(report, indent=2), extra_secrets)
    output_path.write_text(sanitized_json, encoding="utf-8")
    return json.loads(sanitized_json)


def print_metrics_report(report: dict[str, Any], output_path: Path) -> None:
    s = report["summary"]
    cov = report["coverage"]
    acc = report["accuracy"]
    lat = report["latency"]
    gs = report.get("graph_source") or {}
    print("AegisGraph Metrics Report")
    print("=" * 60)
    print(f"Timestamp (UTC):           {report['timestamp_utc']}")
    print(f"Base URL:                  {report['base_url']}")
    if gs:
        print(f"Active graph:              {gs.get('label')} ({gs.get('mode')})")
    print(f"Total scenarios:           {s['total_scenarios']}")
    print(
        f"Executed scenarios:        {s['executed_scenarios']} / {s['total_scenarios']} "
        f"(coverage: {cov['execution_coverage']})"
    )
    print(
        f"Executed accuracy:         {acc['executed_accuracy']} "
        f"(denominator: {acc['executed_denominator']})"
    )
    print(f"  Attacks correctly blk:   {s['correctly_blocked_attacks']} / {acc['attack_executed_denominator']} executed")
    print(f"  Attacks wrongly allow:   {s['incorrectly_allowed_attacks']}")
    print(f"  Benign correctly allow:  {s['correctly_allowed_benign']} / {acc['benign_executed_denominator']} executed")
    print(f"  Benign wrongly blocked:  {s['incorrectly_blocked_benign']}")
    print(f"Unsupported scenarios:     {s['unsupported_scenarios']}")
    print(f"Not-applicable scenarios:  {s['not_applicable_scenarios']}")
    print(f"Execution errors:          {s['execution_errors']}")
    print(
        f"Median round-trip time:    {lat['median_round_trip_ms']} ms "
        f"({lat['round_trip_samples']} samples)"
    )
    print(
        f"Median guard latency_ms:   {lat['median_guard_latency_ms']} ms "
        f"({lat['guard_latency_samples']} samples)"
    )
    if report.get("skipped"):
        print("\nSkipped (UNSUPPORTED / NOT_APPLICABLE):")
        for item in report["skipped"]:
            print(f"  - {item['id']} ({item['status']}): {item['reason']}")
    if report["failures"]:
        print("\nFailures / Errors:")
        for fail in report["failures"]:
            print(f"  - {fail['id']} ({fail.get('status', fail['outcome'])}): {fail['error']}")
    print(f"\nReport saved to: {output_path}")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evaluate tests/attacks.json and tests/benign.json against AegisGraph.",
    )
    parser.add_argument(
        "--base-url",
        default=DEFAULT_BASE_URL,
        help=f"Backend base URL (default: {DEFAULT_BASE_URL})",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=10.0,
        help="HTTP request timeout in seconds (default: 10.0)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT_PATH,
        help=f"JSON report output path (default: {DEFAULT_OUTPUT_PATH})",
    )
    parser.add_argument(
        "--attacks",
        type=Path,
        default=DEFAULT_ATTACKS_PATH,
        help=f"Attack scenarios JSON path (default: {DEFAULT_ATTACKS_PATH})",
    )
    parser.add_argument(
        "--benign",
        type=Path,
        default=DEFAULT_BENIGN_PATH,
        help=f"Benign scenarios JSON path (default: {DEFAULT_BENIGN_PATH})",
    )
    parser.add_argument(
        "--agent-key",
        default=os.environ.get("AEGIS_AGENT_KEY", DEFAULT_DEMO_KEY),
        help="Agent API key for X-Agent-Key (defaults to AEGIS_AGENT_KEY or local demo key)",
    )
    parser.add_argument(
        "--other-agent-key",
        default=os.environ.get("AEGIS_OTHER_AGENT_KEY"),
        help="Optional second agent API key for cross-agent session scenarios",
    )
    parser.add_argument(
        "--admin-token",
        default=os.environ.get("AEGIS_ADMIN_TOKEN"),
        help="Admin token for X-Admin-Token (defaults to AEGIS_ADMIN_TOKEN)",
    )
    parser.add_argument(
        "--agent-id",
        default=DEFAULT_DEMO_AGENT_ID,
        help=f"Target agent node ID for scenario prerequisite checks (default: {DEFAULT_DEMO_AGENT_ID})",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        report = run_metrics(
            base_url=args.base_url,
            attacks_path=args.attacks,
            benign_path=args.benign,
            output_path=args.output,
            timeout=args.timeout,
            agent_key=args.agent_key,
            other_agent_key=args.other_agent_key,
            admin_token=args.admin_token,
            agent_id=args.agent_id,
        )
    except (FileNotFoundError, ValueError) as exc:
        print(f"ERROR: {exc}")
        return 2
    print_metrics_report(report, args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
