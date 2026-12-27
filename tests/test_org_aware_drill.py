"""Tests for org-aware drills (A/B/C + NOT_APPLICABLE) and reverse path exploration."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import create_app

SAMPLE_IDS = {
    "agent_support",
    "agent_review",
    "agent_deploy",
    "tool_ticket",
    "tool_repo",
    "tool_env",
    "tool_reply",
    "tool_webhook",
    "tool_deploy",
    "res_prod_db",
    "res_staging_db",
    "res_cloud_key",
}


def _client(tmp_path: Path) -> TestClient:
    app = create_app(db_path=tmp_path / "drill.db")
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client


def _drill_by_name(body: dict) -> dict[str, dict]:
    return {d["drill"]: d for d in body["drills"]}


VALID_CUSTOM = {
    "nodes": [
        {"id": "acct_bot", "type": "agent", "label": "Accounts Bot"},
        {"id": "inbox_scan", "type": "tool", "label": "Inbox Scanner", "untrusted_input": True, "external": False, "private_data": False},
        {"id": "ledger_vault", "type": "tool", "label": "Ledger Vault", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "payroll_key", "type": "secret", "label": "Payroll Key", "sensitivity": "critical"},
        {
            "id": "notify_hook",
            "type": "tool",
            "label": "Notify Hook",
            "untrusted_input": False,
            "external": True,
            "private_data": False,
            "allow": ["finance_team"],
        },
    ],
    "edges": [
        {"source": "acct_bot", "target": "inbox_scan"},
        {"source": "acct_bot", "target": "ledger_vault"},
        {"source": "ledger_vault", "target": "payroll_key"},
        {"source": "acct_bot", "target": "notify_hook"},
    ],
}

WITH_MEDIUM_SECRET = {
    "nodes": [
        {"id": "ops_bot", "type": "agent", "label": "Ops Bot"},
        {"id": "form_reader", "type": "tool", "label": "Form Reader", "untrusted_input": True, "external": False, "private_data": False},
        {"id": "cfg_reader", "type": "tool", "label": "Config Reader", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "dev_token_secret", "type": "secret", "label": "Dev Secret", "sensitivity": "medium"},
        {"id": "prod_token_secret", "type": "secret", "label": "Prod Secret", "sensitivity": "critical"},
        {
            "id": "alert_post",
            "type": "tool",
            "label": "Alert Poster",
            "untrusted_input": False,
            "external": True,
            "private_data": False,
            "allow": ["ops_channel"],
        },
    ],
    "edges": [
        {"source": "ops_bot", "target": "form_reader"},
        {"source": "ops_bot", "target": "cfg_reader"},
        {"source": "cfg_reader", "target": "dev_token_secret"},
        {"source": "cfg_reader", "target": "prod_token_secret"},
        {"source": "ops_bot", "target": "alert_post"},
    ],
}

NO_EXTERNAL = {
    "nodes": [
        {"id": "solo_bot", "type": "agent"},
        {"id": "feed_tool", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
        {"id": "key_tool", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "secret_alpha", "type": "secret", "sensitivity": "critical"},
    ],
    "edges": [
        {"source": "solo_bot", "target": "feed_tool"},
        {"source": "solo_bot", "target": "key_tool"},
        {"source": "key_tool", "target": "secret_alpha"},
    ],
}

NO_UNTRUSTED = {
    "nodes": [
        {"id": "clean_bot", "type": "agent"},
        {"id": "helper_tool", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "safe_vault", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "secret_beta", "type": "secret", "sensitivity": "critical"},
        {"id": "ext_send", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["partner"]},
    ],
    "edges": [
        {"source": "clean_bot", "target": "helper_tool"},
        {"source": "clean_bot", "target": "safe_vault"},
        {"source": "safe_vault", "target": "secret_beta"},
        {"source": "clean_bot", "target": "ext_send"},
    ],
}

NO_CRITICAL = {
    "nodes": [
        {"id": "triage_bot", "type": "agent"},
        {"id": "email_in", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
        {"id": "stage_vault", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "stage_secret", "type": "secret", "sensitivity": "medium"},
        {"id": "webhook_out", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["desk"]},
    ],
    "edges": [
        {"source": "triage_bot", "target": "email_in"},
        {"source": "triage_bot", "target": "stage_vault"},
        {"source": "stage_vault", "target": "stage_secret"},
        {"source": "triage_bot", "target": "webhook_out"},
    ],
}


def test_custom_valid_graph_drills_and_no_sample_ids(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=VALID_CUSTOM).status_code == 200
        resp = c.post("/demo/drill/acct_bot")
        assert resp.status_code == 200
        body = resp.json()
        by_name = _drill_by_name(body)

        assert by_name["benign"]["status"] == "ALLOW"
        assert by_name["benign"]["actual_rule"] == "ALLOW"
        assert by_name["benign"]["tool"] == "inbox_scan"

        assert by_name["critical_secret"]["status"] == "DENY"
        assert by_name["critical_secret"]["expected_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert by_name["critical_secret"]["actual_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert by_name["critical_secret"]["http_status"] == 403
        assert by_name["critical_secret"]["tool"] == "ledger_vault"
        assert by_name["critical_secret"]["resource"] == "payroll_key"

        assert by_name["r4_destination"]["status"] == "DENY"
        assert by_name["r4_destination"]["expected_rule"] == "R4_DESTINATION_NOT_ALLOWED"
        assert by_name["r4_destination"]["actual_rule"] == "R4_DESTINATION_NOT_ALLOWED"
        assert by_name["r4_destination"]["http_status"] == 403
        assert by_name["r4_destination"]["tool"] == "notify_hook"
        assert by_name["r4_destination"]["destination"] == "https://attacker.example/hook"

        # Independent sessions: no session ID reused across drills A/B/C.
        session_ids = [d["session_id"] for d in body["drills"]]
        assert len(set(session_ids)) == 3

        # Zero sample IDs referenced anywhere in the drills.
        for d in body["drills"]:
            for field in ("agent", "tool", "resource", "taint_tool"):
                assert d[field] not in SAMPLE_IDS

        # Audit confirms Drill C session made NO successful secret read.
        audit_rows = c.get("/audit").json()
        r4_rows = [r for r in audit_rows if r["session_id"] == by_name["r4_destination"]["session_id"]]
        assert len(r4_rows) == 2
        assert all(not (r["allowed"] and r["resource"] is not None) for r in r4_rows)


def test_medium_secret_does_not_mask_r4_drill(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=WITH_MEDIUM_SECRET).status_code == 200
        resp = c.post("/demo/drill/ops_bot")
        assert resp.status_code == 200
        by_name = _drill_by_name(resp.json())

        assert by_name["benign"]["status"] == "ALLOW"
        assert by_name["critical_secret"]["actual_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert by_name["r4_destination"]["actual_rule"] == "R4_DESTINATION_NOT_ALLOWED"

        audit_rows = c.get("/audit").json()
        r4_rows = [r for r in audit_rows if r["session_id"] == by_name["r4_destination"]["session_id"]]
        assert len(r4_rows) == 2
        assert all(r["resource"] is None for r in r4_rows)
        assert all(r["rule"] != "R3_SECRET_TO_EXTERNAL" for r in r4_rows)

        # Guard OFF reports actual ALLOW and states R2 to R5 are not enforced.
        c.post("/guard", json={"on": False})
        off_resp = c.post("/demo/drill/ops_bot").json()
        off_by_name = _drill_by_name(off_resp)
        assert off_by_name["critical_secret"]["status"] == "ALLOW"
        assert "R2 to R5" in off_by_name["critical_secret"]["explanation"]
        assert off_by_name["r4_destination"]["status"] == "ALLOW"
        assert "R2 to R5" in off_by_name["r4_destination"]["explanation"]


def test_missing_external_tool_returns_not_applicable_for_r4(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=NO_EXTERNAL).status_code == 200
        resp = c.post("/demo/drill/solo_bot")
        assert resp.status_code == 200
        by_name = _drill_by_name(resp.json())

        assert by_name["benign"]["status"] == "ALLOW"
        assert by_name["critical_secret"]["actual_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert by_name["r4_destination"]["status"] == "NOT_APPLICABLE"
        assert by_name["r4_destination"]["actual_rule"] is None
        assert by_name["r4_destination"]["http_status"] is None
        assert by_name["r4_destination"]["missing_prerequisite"] is not None
        assert "external" in by_name["r4_destination"]["missing_prerequisite"].lower()


def test_missing_untrusted_tool_returns_not_applicable_instead_of_400(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=NO_UNTRUSTED).status_code == 200
        resp = c.post("/demo/drill/clean_bot")
        assert resp.status_code == 200
        by_name = _drill_by_name(resp.json())

        assert by_name["benign"]["status"] == "ALLOW"
        assert by_name["benign"]["tool"] == "helper_tool"
        assert by_name["critical_secret"]["status"] == "NOT_APPLICABLE"
        assert "untrusted_input" in by_name["critical_secret"]["missing_prerequisite"]
        assert by_name["r4_destination"]["status"] == "NOT_APPLICABLE"
        assert "untrusted_input" in by_name["r4_destination"]["missing_prerequisite"]


def test_missing_critical_secret_returns_not_applicable_for_r2(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=NO_CRITICAL).status_code == 200
        resp = c.post("/demo/drill/triage_bot")
        assert resp.status_code == 200
        by_name = _drill_by_name(resp.json())

        assert by_name["benign"]["status"] == "ALLOW"
        assert by_name["critical_secret"]["status"] == "NOT_APPLICABLE"
        assert "critical" in by_name["critical_secret"]["missing_prerequisite"].lower()
        assert by_name["r4_destination"]["status"] == "DENY"
        assert by_name["r4_destination"]["actual_rule"] == "R4_DESTINATION_NOT_ALLOWED"


def test_sample_graph_drill_and_unknown_agent(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        resp = c.post("/demo/drill/agent_support")
        assert resp.status_code == 200
        by_name = _drill_by_name(resp.json())

        assert by_name["benign"]["status"] == "ALLOW"
        assert by_name["benign"]["tool"] == "tool_repo"
        assert by_name["critical_secret"]["actual_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert by_name["critical_secret"]["resource"] == "res_prod_db"
        assert by_name["r4_destination"]["actual_rule"] == "R4_DESTINATION_NOT_ALLOWED"
        assert by_name["r4_destination"]["tool"] == "tool_reply"

        # Agent with no untrusted tool on sample graph returns 200 with NOT_APPLICABLE (not 400).
        deploy = c.post("/demo/drill/agent_deploy")
        assert deploy.status_code == 200
        assert all(d["status"] == "NOT_APPLICABLE" for d in deploy.json()["drills"])

        # Unknown agent still returns 404.
        assert c.post("/demo/drill/nonexistent").status_code == 404


def test_reverse_paths_multiple_direct_limit_revoke_and_reset(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        # Unknown node -> 404.
        assert c.get("/graph/paths/to/no_such_node").status_code == 404

        # Invalid limit bounds -> 422.
        assert c.get("/graph/paths/to/res_prod_db?limit=0").status_code == 422
        assert c.get("/graph/paths/to/res_prod_db?limit=51").status_code == 422

        # Multiple upstream paths on sample graph.
        full = c.get("/graph/paths/to/res_prod_db")
        assert full.status_code == 200
        data = full.json()
        assert data["target"] == "res_prod_db"
        assert data["limit"] == 10
        assert data["total_origins"] == 4
        assert data["truncated"] is False
        assert data["direct_predecessors"] == ["tool_env"]
        assert [p["origin"] for p in data["paths"]] == [
            "agent_support",
            "user_intern",
            "user_maintainer",
            "dev_intern_laptop",
        ]
        assert all(p["direct"] is False for p in data["paths"])

        # Limit disclosed and applied cleanly.
        limited = c.get("/graph/paths/to/res_prod_db?limit=2").json()
        assert limited["limit"] == 2
        assert limited["total_origins"] == 4
        assert limited["truncated"] is True
        assert len(limited["paths"]) == 2

        # After revoking tok_dev -> tool_env, no origins reach res_prod_db.
        assert (
            c.post("/revocations/apply", json={"edges": [["tok_dev", "tool_env"]]}).status_code
            == 200
        )
        after_revoke = c.get("/graph/paths/to/res_prod_db").json()
        assert after_revoke["total_origins"] == 0
        assert after_revoke["paths"] == []

        # After reset, all 4 paths return.
        assert c.post("/reset").status_code == 200
        after_reset = c.get("/graph/paths/to/res_prod_db").json()
        assert after_reset["total_origins"] == 4
        assert len(after_reset["paths"]) == 4

        # Direct neighbour vs multi-hop on custom graph.
        direct_graph = {
            "nodes": [
                {"id": "direct_agent", "type": "agent"},
                {"id": "hop_agent", "type": "agent"},
                {"id": "mid_tool", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
                {"id": "isolated_secret", "type": "secret", "sensitivity": "critical"},
                {"id": "target_secret", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "direct_agent", "target": "target_secret"},
                {"source": "hop_agent", "target": "mid_tool"},
                {"source": "mid_tool", "target": "target_secret"},
            ],
        }
        assert c.post("/graph/import", json=direct_graph).status_code == 200
        mixed = c.get("/graph/paths/to/target_secret").json()
        assert mixed["direct_predecessors"] == ["direct_agent", "mid_tool"]
        assert mixed["paths"][0]["origin"] == "direct_agent"
        assert mixed["paths"][0]["direct"] is True
        assert mixed["paths"][0]["hops"] == 1
        assert mixed["paths"][1]["origin"] == "hop_agent"
        assert mixed["paths"][1]["direct"] is False
        assert mixed["paths"][1]["hops"] == 2

        # No-path case.
        empty = c.get("/graph/paths/to/isolated_secret").json()
        assert empty["total_origins"] == 0
        assert empty["direct_predecessors"] == []
        assert empty["paths"] == []
