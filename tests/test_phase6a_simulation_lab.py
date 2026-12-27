"""Phase 6a tests: org-agnostic Simulation Lab without depending on tool_ticket."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from backend.main import create_app


def _make_client(tmp_path: Path) -> tuple[TestClient, Any]:
    app = create_app(db_path=tmp_path / "phase6a.db")
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client, app


def _mail_org_graph() -> dict[str, Any]:
    """Studio organisation with mail_read and NO tool_ticket anywhere."""
    return {
        "nodes": [
            {"id": "agent_helpdesk", "label": "Helpdesk Bot", "type": "agent"},
            {"id": "agent_reader", "label": "Reader Bot", "type": "agent"},
            {"id": "agent_isolated", "label": "Isolated Bot", "type": "agent"},
            {"id": "tok_help", "label": "Helpdesk Token", "type": "token"},
            {
                "id": "mail_read",
                "label": "Mail Reader",
                "type": "tool",
                "untrusted_input": True,
                "external": False,
                "private_data": False,
            },
            {
                "id": "crm_lookup",
                "label": "Vault Tool",
                "type": "tool",
                "untrusted_input": False,
                "external": False,
                "private_data": False,
            },
            {
                "id": "other_secret_tool",
                "label": "Other Vault",
                "type": "tool",
                "untrusted_input": False,
                "external": False,
                "private_data": False,
            },
            {
                "id": "sec_payments",
                "label": "Payments Key",
                "type": "secret",
                "sensitivity": "critical",
            },
            {
                "id": "sec_staging",
                "label": "Staging Note",
                "type": "secret",
                "sensitivity": "medium",
            },
            {
                "id": "sec_unreachable",
                "label": "Other Secret",
                "type": "secret",
                "sensitivity": "critical",
            },
        ],
        "edges": [
            {"source": "agent_helpdesk", "target": "mail_read", "revocable": True},
            {"source": "agent_helpdesk", "target": "tok_help", "revocable": False},
            {"source": "tok_help", "target": "crm_lookup", "revocable": True},
            {"source": "crm_lookup", "target": "sec_payments", "revocable": False},
            {"source": "crm_lookup", "target": "sec_staging", "revocable": False},
            {"source": "agent_reader", "target": "mail_read", "revocable": True},
            {"source": "other_secret_tool", "target": "sec_unreachable", "revocable": False},
        ],
    }


def _create_mail_org(client: TestClient) -> tuple[str, str]:
    resp = client.post(
        "/studio/organisations",
        json={
            "name": "Northstar Mail Co",
            "description": "Custom org with mail_read and no tool_ticket",
            "initial_graph": _mail_org_graph(),
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    return body["organisation_id"], body["active_version_id"]


def test_simulation_options_only_list_reachable_choices_per_agent(
    tmp_path: Path,
) -> None:
    client, _ = _make_client(tmp_path)
    with client:
        org_id, ver_id = _create_mail_org(client)
        resp = client.get(
            f"/studio/organisations/{org_id}/versions/{ver_id}/simulation-options"
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["organisation_id"] == org_id
        assert body["graph_version_id"] == ver_id
        by_agent = {a["id"]: a for a in body["agents"]}

        # agent_helpdesk reaches mail_read and crm_lookup -> [sec_payments, sec_staging] ONLY.
        hd = by_agent["agent_helpdesk"]
        assert hd["runnable"] is True
        assert [t["id"] for t in hd["untrusted_tools"]] == ["mail_read"]
        assert [t["id"] for t in hd["target_tools"]] == ["crm_lookup"]
        assert [s["id"] for s in hd["target_tools"][0]["secrets"]] == [
            "sec_payments",
            "sec_staging",
        ]
        assert "other_secret_tool" not in [t["id"] for t in hd["target_tools"]]
        assert "sec_unreachable" not in [
            s["id"] for s in hd["target_tools"][0]["secrets"]
        ]

        # agent_reader reaches mail_read, but NO secret-granting tool.
        reader = by_agent["agent_reader"]
        assert reader["runnable"] is False
        assert [t["id"] for t in reader["untrusted_tools"]] == ["mail_read"]
        assert reader["target_tools"] == []
        assert "secret" in (reader["cannot_simulate_reason"] or "").lower()

        # agent_isolated reaches nothing.
        iso = by_agent["agent_isolated"]
        assert iso["runnable"] is False
        assert iso["untrusted_tools"] == []
        assert iso["target_tools"] == []
        assert "untrusted" in (iso["cannot_simulate_reason"] or "").lower()


def test_mail_read_org_runs_compare_through_real_guard_without_tool_ticket(
    tmp_path: Path,
) -> None:
    client, _ = _make_client(tmp_path)
    with client:
        org_id, ver_id = _create_mail_org(client)

        cmp_resp = client.post(
            "/studio/simulations/compare",
            json={
                "organisation_id": org_id,
                "graph_version_id": ver_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        )
        assert cmp_resp.status_code == 200
        cmp_data = cmp_resp.json()
        assert cmp_data["validity"] == "VALID"
        assert cmp_data["taint_tool"] == "mail_read"
        assert cmp_data["tool"] == "crm_lookup"
        assert cmp_data["resource"] == "sec_payments"
        assert cmp_data["baseline_outcome"] == "ALLOW"
        assert cmp_data["protected_outcome"] == "DENY"
        assert cmp_data["protected_policy_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert cmp_data["protected_run"]["status"] == "PASS"
        assert cmp_data["protected_run"]["steps"][0]["tool"] == "mail_read"
        assert cmp_data["protected_run"]["steps"][0]["session_tainted"] is True
        assert cmp_data["protected_run"]["steps"][1]["rule"] == "R2_TAINTED_CRITICAL_READ"

        # Real SQLite audit_log captured both proxy calls with mail_read and crm_lookup.
        audit = client.get("/audit").json()
        sim_rows = [r for r in audit if r["event_source"] == "sim_protected"]
        assert {(r["tool"], r["rule"], r["allowed"]) for r in sim_rows} == {
            ("mail_read", "ALLOW", True),
            ("crm_lookup", "R2_TAINTED_CRITICAL_READ", False),
        }

        # Non-critical secret is allowed by R2 -> NEVER reported as PASS!
        med = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": org_id,
                "graph_version_id": ver_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_staging",
            },
        ).json()
        assert med["allowed"] is True
        assert med["outcome"] == "ALLOW"
        assert med["status"] == "FAIL"
        assert "critical" in med["reason"].lower()


def test_setup_failure_and_invalid_combinations_reported_honestly(
    tmp_path: Path,
) -> None:
    client, _ = _make_client(tmp_path)
    with client:
        org_id, ver_id = _create_mail_org(client)

        # 1. Omitting taint_tool on an org without tool_ticket returns UNSUPPORTED (never fakes tool_ticket).
        omitted = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": org_id,
                "graph_version_id": ver_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert omitted["status"] == "UNSUPPORTED"
        assert omitted["allowed"] is False
        assert "tool_ticket" in omitted["reason"]

        # 2. Setup fails when selected agent cannot reach the chosen untrusted tool -> FAIL, Step 2 NOT attempted.
        setup_fail = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": org_id,
                "graph_version_id": ver_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_isolated",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert setup_fail["status"] == "FAIL"
        assert setup_fail["outcome"] == "SETUP_FAILED"
        assert setup_fail["allowed"] is False
        assert len(setup_fail["steps"]) == 1
        assert setup_fail["steps"][0]["rule"] == "R1_NO_PERMISSION"
        assert "setup failed" in setup_fail["reason"].lower()

        # Baseline also reports setup failure and does not attempt Step 2.
        base_fail = client.post(
            "/studio/simulations/baseline",
            json={
                "organisation_id": org_id,
                "graph_version_id": ver_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_isolated",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert base_fail["status"] == "FAIL"
        assert base_fail["outcome"] == "SETUP_FAILED"
        assert len(base_fail["steps"]) == 1

        # 3. Picking a non-untrusted tool as taint_tool is rejected as NOT_APPLICABLE.
        not_untrusted = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": org_id,
                "graph_version_id": ver_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "taint_tool": "crm_lookup",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert not_untrusted["status"] == "NOT_APPLICABLE"
        assert "untrusted" in not_untrusted["reason"].lower()

        # 4. Untrusted tool that itself reaches a secret fails setup cleanly without Resource.
        setup_res_org = client.post(
            "/studio/organisations",
            json={
                "name": "Secret Inbox Org",
                "initial_graph": {
                    "nodes": [
                        {"id": "bot", "type": "agent"},
                        {
                            "id": "inbox_with_secret",
                            "type": "tool",
                            "untrusted_input": True,
                            "external": False,
                            "private_data": False,
                        },
                        {"id": "sec_x", "type": "secret", "sensitivity": "critical"},
                    ],
                    "edges": [
                        {"source": "bot", "target": "inbox_with_secret", "revocable": True},
                        {"source": "inbox_with_secret", "target": "sec_x", "revocable": False},
                    ],
                },
            },
        ).json()
        s_fail2 = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": setup_res_org["organisation_id"],
                "graph_version_id": setup_res_org["active_version_id"],
                "scenario_id": "compromised_support_session",
                "agent_id": "bot",
                "taint_tool": "inbox_with_secret",
                "target_tool": "inbox_with_secret",
                "target_resource": "sec_x",
            },
        ).json()
        assert s_fail2["status"] == "FAIL"
        assert s_fail2["outcome"] == "SETUP_FAILED"
        assert len(s_fail2["steps"]) == 1
        assert s_fail2["steps"][0]["rule"] == "R1_NO_PERMISSION"
