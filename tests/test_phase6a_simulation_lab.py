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


def test_r1_after_fix_is_pass_only_when_earlier_version_had_exact_path(
    tmp_path: Path,
) -> None:
    """R1_NO_PERMISSION counts as PASS (blocked_by_fix) ONLY if an earlier version
    of the same organisation gave the agent that exact path (agent -> tool -> secret,
    or agent -> taint_tool). Otherwise it must NOT count as PASS and must report
    'Not a valid test: the agent never had this access'."""
    client, _ = _make_client(tmp_path)
    with client:
        org_id, v1_id = _create_mail_org(client)

        # 1. On v1, agent_helpdesk has path mail_read and crm_lookup -> sec_payments.
        #    Attack is blocked by R2 (guard rule block, NOT blocked_by_fix).
        v1_cmp = client.post(
            "/studio/simulations/compare",
            json={
                "organisation_id": org_id,
                "graph_version_id": v1_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert v1_cmp["protected_policy_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert v1_cmp["protected_run"]["status"] == "PASS"
        assert v1_cmp["protected_run"]["blocked_by_fix"] is False

        # 2. Apply fix removing tok_help -> crm_lookup (creates v2).
        ap = client.post(
            f"/studio/organisations/{org_id}/versions/{v1_id}/remediation/apply",
            json={
                "edges": [["tok_help", "crm_lookup"]],
                "approved": True,
                "activate": True,
            },
        )
        assert ap.status_code == 200
        v2_id = ap.json()["after_version"]["graph_version_id"]

        # Rerun the SAME attack on v2 -> PASS with blocked_by_fix=True!
        v2_cmp = client.post(
            "/studio/simulations/compare",
            json={
                "organisation_id": org_id,
                "graph_version_id": v2_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert v2_cmp["protected_policy_rule"] == "R1_NO_PERMISSION"
        assert v2_cmp["protected_outcome"] == "DENY"
        assert v2_cmp["protected_run"]["status"] == "PASS"
        assert v2_cmp["protected_run"]["blocked_by_fix"] is True
        assert (
            v2_cmp["protected_run"]["display_label"]
            == "Blocked: access was removed by the fix"
        )
        assert (
            "blocked: access was removed by the fix"
            in v2_cmp["protected_run"]["reason"].lower()
        )
        assert v2_cmp["baseline_run"]["blocked_by_fix"] is True

        # 3. On v2, agent_helpdesk NEVER had access to other_secret_tool -> sec_unreachable.
        #    MUST NOT count as PASS; must report "Not a valid test: the agent never had this access".
        never_had = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": org_id,
                "graph_version_id": v2_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "taint_tool": "mail_read",
                "target_tool": "other_secret_tool",
                "target_resource": "sec_unreachable",
            },
        ).json()
        assert never_had["policy_rule"] == "R1_NO_PERMISSION"
        assert never_had["status"] != "PASS"
        assert never_had["blocked_by_fix"] is False
        assert (
            never_had["display_label"]
            == "Not a valid test: the agent never had this access"
        )
        assert (
            "not a valid test: the agent never had this access"
            in never_had["reason"].lower()
        )

        # 4. Removing the untrusted tool's access (agent_helpdesk -> mail_read) creates v3.
        ap3 = client.post(
            f"/studio/organisations/{org_id}/versions/{v2_id}/remediation/apply",
            json={
                "edges": [["agent_helpdesk", "mail_read"]],
                "approved": True,
                "activate": True,
            },
        )
        assert ap3.status_code == 200
        v3_id = ap3.json()["after_version"]["graph_version_id"]

        # Rerun with mail_read on v3 -> PASS with blocked_by_fix=True because v1/v2 had it!
        v3_prot = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": org_id,
                "graph_version_id": v3_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_helpdesk",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert v3_prot["policy_rule"] == "R1_NO_PERMISSION"
        assert v3_prot["status"] == "PASS"
        assert v3_prot["blocked_by_fix"] is True
        assert (
            v3_prot["display_label"]
            == "Blocked: access was removed by the fix"
        )

        # agent_isolated NEVER had mail_read in any earlier version -> MUST NOT be PASS.
        never_taint = client.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": org_id,
                "graph_version_id": v3_id,
                "scenario_id": "compromised_support_session",
                "agent_id": "agent_isolated",
                "taint_tool": "mail_read",
                "target_tool": "crm_lookup",
                "target_resource": "sec_payments",
            },
        ).json()
        assert never_taint["policy_rule"] == "R1_NO_PERMISSION"
        assert never_taint["status"] != "PASS"
        assert never_taint["blocked_by_fix"] is False
        assert (
            never_taint["display_label"]
            == "Not a valid test: the agent never had this access"
        )
        assert (
            "not a valid test: the agent never had this access"
            in never_taint["reason"].lower()
        )
