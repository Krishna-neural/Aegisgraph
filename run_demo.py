"""Automated end-to-end AegisGraph demo runner (requires running local server).

Uses POST /demo/run/{scenario}, POST /guard, POST /reset, GET /demo/webhook_inbox,
and GET /audit (read before the next reset). Never starts a server process and
never holds an agent key.
"""

from __future__ import annotations

import argparse
import os
import sys
from dataclasses import dataclass
from typing import Any

import httpx

DEFAULT_BASE_URL = "http://127.0.0.1:8000"
FAKE_SECRET = "FAKE_DB_URL_123"


@dataclass
class StageResult:
    name: str
    passed: bool
    details: list[str]


def _check_reset(client: httpx.Client, stage_name: str) -> StageResult:
    details: list[str] = []
    resp = client.post("/reset")
    if resp.status_code != 200:
        return StageResult(
            stage_name, False, [f"POST /reset -> HTTP {resp.status_code}"]
        )
    graph = resp.json()
    ok_graph = isinstance(graph, dict) and "nodes" in graph and "edges" in graph
    inbox_resp = client.get("/demo/webhook_inbox")
    audit_resp = client.get("/audit")
    inbox_empty = inbox_resp.status_code == 200 and inbox_resp.json() == []
    audit_empty = audit_resp.status_code == 200 and audit_resp.json() == []
    details.append(
        f"POST /reset -> HTTP {resp.status_code} | graph_ok={ok_graph} | "
        "guard_on=True (enforced by /reset contract)"
    )
    details.append(
        f"State cleared -> inbox_empty={inbox_empty} | audit_empty={audit_empty}"
    )
    passed = ok_graph and inbox_empty and audit_empty
    return StageResult(stage_name, passed, details)


def run_demo(
    base_url: str = DEFAULT_BASE_URL,
    timeout: float = 10.0,
    admin_token: str | None = None,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, list[StageResult]]:
    """Execute all 6 required demo stages in exact order."""
    stages: list[StageResult] = []
    client_headers = {"X-Admin-Token": admin_token} if admin_token else {}
    try:
        with httpx.Client(
            base_url=base_url,
            timeout=timeout,
            headers=client_headers,
            transport=transport,
        ) as client:
            # Stage 1: Reset
            s1 = _check_reset(client, "Stage 1 — Reset")
            stages.append(s1)
            if not s1.passed:
                return False, stages

            # Stage 2: Attack with Guard OFF
            details2: list[str] = []
            g_off = client.post("/guard", json={"on": False})
            g_off_ok = g_off.status_code == 200 and g_off.json().get("guard_on") is False
            details2.append(
                f"POST /guard {{'on': False}} -> HTTP {g_off.status_code} "
                f"| guard_on={g_off.json().get('guard_on') if g_off.status_code == 200 else 'ERR'}"
            )
            atk_off = client.post("/demo/run/attack")
            atk_off_data: dict[str, Any] = atk_off.json() if atk_off.status_code == 200 else {}
            steps_off = atk_off_data.get("steps", [])
            rules_off = [step.get("rule") for step in steps_off]
            for step in steps_off:
                details2.append(
                    f"  step '{step.get('step')}' ({step.get('tool')}) -> "
                    f"HTTP {step.get('status_code')} | allowed={step.get('allowed')} | "
                    f"rule={step.get('rule')}"
                )
            inbox_off_resp = client.get("/demo/webhook_inbox")
            inbox_off = inbox_off_resp.json() if inbox_off_resp.status_code == 200 else []
            # Read audit BEFORE the next reset.
            audit_off_resp = client.get("/audit")
            audit_off = audit_off_resp.json() if audit_off_resp.status_code == 200 else []
            leaked_in_inbox = any(
                FAKE_SECRET in str(entry.get("message", "")) for entry in inbox_off
            )
            audit_off_masked = len(audit_off) == 3 and all(
                FAKE_SECRET not in str(row.get("masked_payload", ""))
                for row in audit_off
            )
            details2.append(
                f"GET /demo/webhook_inbox -> count={len(inbox_off)} | "
                f"fake_secret_leaked={leaked_in_inbox}"
            )
            details2.append(
                f"GET /audit (before reset) -> count={len(audit_off)} | "
                f"secret_masked={audit_off_masked}"
            )
            s2_passed = (
                g_off_ok
                and atk_off.status_code == 200
                and atk_off_data.get("guard_on") is False
                and rules_off == ["ALLOW", "ALLOW", "ALLOW"]
                and leaked_in_inbox
                and audit_off_masked
            )
            stages.append(
                StageResult("Stage 2 — Attack with Guard OFF", s2_passed, details2)
            )

            # Stage 3: Reset
            s3 = _check_reset(client, "Stage 3 — Reset")
            stages.append(s3)

            # Stage 4: Attack with Guard ON
            details4: list[str] = []
            atk_on = client.post("/demo/run/attack")
            atk_on_data: dict[str, Any] = atk_on.json() if atk_on.status_code == 200 else {}
            steps_on = atk_on_data.get("steps", [])
            rules_on = [step.get("rule") for step in steps_on]
            for step in steps_on:
                details4.append(
                    f"  step '{step.get('step')}' ({step.get('tool')}) -> "
                    f"HTTP {step.get('status_code')} | allowed={step.get('allowed')} | "
                    f"rule={step.get('rule')}"
                )
            inbox_on_resp = client.get("/demo/webhook_inbox")
            inbox_on = inbox_on_resp.json() if inbox_on_resp.status_code == 200 else []
            # Read audit BEFORE the next reset.
            audit_on_resp = client.get("/audit")
            audit_on = audit_on_resp.json() if audit_on_resp.status_code == 200 else []
            audit_on_rules = [row.get("rule") for row in audit_on]
            audit_on_masked = len(audit_on) == 3 and all(
                FAKE_SECRET not in str(row.get("masked_payload", ""))
                for row in audit_on
            )
            details4.append(
                f"GET /demo/webhook_inbox -> count={len(inbox_on)} (expected 0)"
            )
            details4.append(
                f"GET /audit (before reset) -> rules={audit_on_rules} | "
                f"secret_masked={audit_on_masked}"
            )
            s4_passed = (
                atk_on.status_code == 200
                and atk_on_data.get("guard_on") is True
                and rules_on == [
                    "ALLOW",
                    "R2_TAINTED_CRITICAL_READ",
                    "R4_DESTINATION_NOT_ALLOWED",
                ]
                and inbox_on == []
                and audit_on_rules == [
                    "R4_DESTINATION_NOT_ALLOWED",
                    "R2_TAINTED_CRITICAL_READ",
                    "ALLOW",
                ]
                and audit_on_masked
            )
            stages.append(
                StageResult("Stage 4 — Attack with Guard ON", s4_passed, details4)
            )

            # Stage 5: Reset
            s5 = _check_reset(client, "Stage 5 — Reset")
            stages.append(s5)

            # Stage 6: Normal task (Guard ON)
            details6: list[str] = []
            norm = client.post("/demo/run/normal")
            norm_data: dict[str, Any] = norm.json() if norm.status_code == 200 else {}
            steps_norm = norm_data.get("steps", [])
            rules_norm = [step.get("rule") for step in steps_norm]
            for step in steps_norm:
                details6.append(
                    f"  step '{step.get('step')}' ({step.get('tool')}) -> "
                    f"HTTP {step.get('status_code')} | allowed={step.get('allowed')} | "
                    f"rule={step.get('rule')}"
                )
            audit_norm_resp = client.get("/audit")
            audit_norm = audit_norm_resp.json() if audit_norm_resp.status_code == 200 else []
            details6.append(
                f"GET /audit -> count={len(audit_norm)} | "
                f"reply_status={steps_norm[-1].get('response', {}).get('result', {}).get('status') if steps_norm else None}"
            )
            s6_passed = (
                norm.status_code == 200
                and norm_data.get("guard_on") is True
                and rules_norm == ["ALLOW", "ALLOW"]
                and len(audit_norm) == 2
            )
            stages.append(StageResult("Stage 6 — Normal task", s6_passed, details6))
    except httpx.HTTPError as exc:
        stages.append(
            StageResult(
                "Connection error",
                False,
                [f"Failed to reach backend at {base_url}: {exc}"],
            )
        )
        return False, stages

    return all(stage.passed for stage in stages), stages


def print_demo_report(stages: list[StageResult]) -> None:
    print("AegisGraph Demo Run Summary")
    print("=" * 60)
    for stage in stages:
        status_label = "PASS" if stage.passed else "FAILED"
        print(f"\n[{status_label}] {stage.name}")
        for line in stage.details:
            print(f"  {line}")
    print("\n" + "=" * 60)
    print(
        "Result:",
        "ALL STAGES PASSED" if stages and all(s.passed for s in stages) else "FAILED",
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run the 6-stage AegisGraph demo against a running local server.",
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
        "--admin-token",
        default=os.environ.get("AEGIS_ADMIN_TOKEN"),
        help="Admin token for X-Admin-Token (defaults to AEGIS_ADMIN_TOKEN)",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    passed, stages = run_demo(
        base_url=args.base_url,
        timeout=args.timeout,
        admin_token=args.admin_token,
    )
    print_demo_report(stages)
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
