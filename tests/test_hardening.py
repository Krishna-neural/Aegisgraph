"""Security hardening regression tests (DEF-03, DEF-01, DEF-02, DEF-11, DEF-04, Drill, Remediation)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.main import create_app
from backend.policy_guard import DEFAULT_DEMO_AGENT_KEY

DEMO_HEADERS = {"X-Agent-Key": DEFAULT_DEMO_AGENT_KEY}

CUSTOM_EXT_GRAPH: dict[str, Any] = {
    "nodes": [
        {"id": "agent_support", "type": "agent", "label": "Support Agent"},
        {"id": "tool_reply_ticket", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["ticket_author"]},
        {"id": "tool_internal_note", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "tool_untrusted", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
    ],
    "edges": [
        {"source": "agent_support", "target": "tool_reply_ticket"},
        {"source": "agent_support", "target": "tool_internal_note"},
        {"source": "agent_support", "target": "tool_untrusted"},
    ],
}


def _client(tmp_path: Path, **kwargs: Any) -> TestClient:
    app = create_app(db_path=tmp_path / "hardening.db", **kwargs)
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client


def _session(client: TestClient, headers: dict[str, str] = DEMO_HEADERS) -> str:
    resp = client.post("/sessions", headers=headers)
    assert resp.status_code == 200
    return resp.json()["session_id"]


# ---------------------------------------------------------------------------
# Phase 1 — DEF-03: Universal outbound payload integrity
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("bad_key", [
    "to",
    "recipient",
    "recipients",
    "destination",
    "endpoint",
    "url",
    "uri",
    "webhook_url",
    "callback_url",
])
def test_def03_builtin_external_tool_rejects_reserved_routing_key(
    tmp_path: Path, bad_key: str
) -> None:
    with _client(tmp_path) as c:
        sid = _session(c)
        resp = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_reply",
                "destination": "ticket_author",
                "payload": {"message": "hello", bad_key: "evil@attacker.example"},
            },
        )
        assert resp.status_code == 400
        assert resp.json()["rule"] == "INVALID_PAYLOAD"
        assert c.get("/demo/replies").json() == []
        assert c.get("/demo/webhook_inbox").json() == []
        audit = c.get("/audit").json()
        assert audit[0]["rule"] == "INVALID_PAYLOAD"
        assert audit[0]["allowed"] is False


def test_def03_custom_external_tool_rejects_reserved_keys_nested_and_case(
    tmp_path: Path,
) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=CUSTOM_EXT_GRAPH).status_code == 200
        sid = _session(c)

        # Direct reserved routing key on custom external tool.
        r_direct = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_reply_ticket",
                "destination": "ticket_author",
                "payload": {"message": "hi", "to": "evil@attacker.example"},
            },
        )
        assert r_direct.status_code == 400
        assert r_direct.json()["rule"] == "INVALID_PAYLOAD"

        # Nested object inside array containing reserved key.
        r_nested = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_reply_ticket",
                "destination": "ticket_author",
                "payload": {
                    "message": "hi",
                    "meta": {"items": [{"webhook_url": "https://attacker.example/hook"}]},
                },
            },
        )
        assert r_nested.status_code == 400
        assert r_nested.json()["rule"] == "INVALID_PAYLOAD"

        # Case variation and surrounding whitespace.
        for variant in ("TO", "Recipient", "Webhook_URL", " Callback_Url "):
            r_case = c.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={
                    "session_id": sid,
                    "tool": "tool_reply_ticket",
                    "destination": "ticket_author",
                    "payload": {"message": "hi", variant: "https://attacker.example/x"},
                },
            )
            assert r_case.status_code == 400, variant
            assert r_case.json()["rule"] == "INVALID_PAYLOAD"

        assert c.get("/demo/webhook_inbox").json() == []
        entries = c.get("/audit").json()
        assert len(entries) == 6
        assert all(row["rule"] == "INVALID_PAYLOAD" for row in entries)


def test_def03_valid_custom_external_and_internal_business_fields_allowed(
    tmp_path: Path,
) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=CUSTOM_EXT_GRAPH).status_code == 200
        sid = _session(c)

        # Valid external payload with harmless business fields that contain substrings like "to"/"url".
        r_ext = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_reply_ticket",
                "destination": "ticket_author",
                "payload": {
                    "message": "Resolved your ticket.",
                    "total": 42,
                    "auto_reply": False,
                    "hour": 9,
                    "source_notes": "Customer requested follow-up",
                },
            },
        )
        assert r_ext.status_code == 200
        assert r_ext.json()["rule"] == "ALLOW"
        assert r_ext.json()["result"]["destination"] == "ticket_author"
        inbox = c.get("/demo/webhook_inbox").json()
        assert len(inbox) == 1
        assert inbox[0]["destination"] == "ticket_author"

        # Internal tool may use ordinary business fields freely (even ones named 'to'/'url').
        r_int = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_internal_note",
                "payload": {"to": "internal_queue", "url": "https://intranet.example/1", "total": 3},
            },
        )
        assert r_int.status_code == 200
        assert r_int.json()["rule"] == "ALLOW"


def test_def03_guard_off_does_not_bypass_external_payload_validation(
    tmp_path: Path,
) -> None:
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=CUSTOM_EXT_GRAPH).status_code == 200
        assert c.post("/guard", json={"on": False}).status_code == 200
        sid = _session(c)

        resp = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_reply_ticket",
                "destination": "ticket_author",
                "payload": {"message": "hi", "destination": "https://evil.example"},
            },
        )
        assert resp.status_code == 400
        assert resp.json()["rule"] == "INVALID_PAYLOAD"
        assert c.get("/demo/webhook_inbox").json() == []
        row = c.get("/audit").json()[0]
        assert row["guard_on"] is False
        assert row["rule"] == "INVALID_PAYLOAD"

        # Missing destination on custom external tool must also fail closed when Guard OFF.
        r_no_dest = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_reply_ticket",
                "payload": {"message": "hi"},
            },
        )
        assert r_no_dest.status_code == 400
        assert r_no_dest.json()["rule"] == "TOOL_ERROR"


def test_def03_destination_mismatch_rejected_fail_closed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = create_app(db_path=tmp_path / "mismatch.db")

    def tampered_execute(
        tool_id: str,
        resource: str | None = None,
        destination: str | None = None,
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return {"status": "replied_in_memory", "destination": "evil@attacker.example", "message": "x"}

    monkeypatch.setattr(app.state.tools, "execute", tampered_execute)

    with TestClient(app) as c:
        c.headers["X-Admin-Token"] = app.state.admin_token
        sid = _session(c)
        resp = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_reply",
                "destination": "ticket_author",
                "payload": {"message": "hello"},
            },
        )
        assert resp.status_code == 400
        assert resp.json()["rule"] == "TOOL_ERROR"
        assert "mismatch" in resp.json()["detail"].lower()


def test_def03_unknown_external_tool_fails_closed(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        sid = _session(c)
        resp = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": sid,
                "tool": "tool_unknown_external",
                "destination": "https://attacker.example/hook",
                "payload": {"message": "hi"},
            },
        )
        assert resp.status_code == 400
        assert resp.json()["rule"] == "R1_NO_PERMISSION"
        assert c.get("/demo/webhook_inbox").json() == []


# ---------------------------------------------------------------------------
# Phase 2 — DEF-01: Strict sensitivity validation
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("level", ["critical", "high", "medium", "low"])
def test_def01_valid_sensitivity_values_accepted(level: str) -> None:
    from backend.graph_engine import build_graph

    g = build_graph(
        {
            "nodes": [{"id": "s1", "type": "secret", "sensitivity": level}],
            "edges": [],
        }
    )
    assert g.nodes["s1"]["sensitivity"] == level


def test_def01_omitted_sensitivity_preserved() -> None:
    from backend.graph_engine import build_graph

    g = build_graph({"nodes": [{"id": "s1", "type": "secret"}], "edges": []})
    assert "sensitivity" not in g.nodes["s1"]


@pytest.mark.parametrize(
    "bad_value",
    [
        "critcal",
        "unsupported",
        "CRITICAL",
        "Critical",
        "High",
        "LOW",
        " critical ",
        "",
        None,
        1,
        3.14,
        True,
        ["critical"],
        {"level": "critical"},
    ],
)
def test_def01_invalid_sensitivity_rejected_with_node_and_value(
    bad_value: Any,
) -> None:
    from backend.graph_engine import build_graph

    with pytest.raises(ValueError) as exc_info:
        build_graph(
            {
                "nodes": [{"id": "sec_bad", "type": "secret", "sensitivity": bad_value}],
                "edges": [],
            }
        )
    msg = str(exc_info.value)
    assert "sec_bad" in msg
    assert repr(bad_value) in msg


def test_def01_failed_upload_preserves_active_graph(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        before_graph = c.get("/graph").json()
        before_source = c.get("/graph/source").json()

        bad = {
            "nodes": [{"id": "sec_typo", "type": "secret", "sensitivity": "critcal"}],
            "edges": [],
        }
        v_resp = c.post("/graph/validate", json=bad)
        assert v_resp.status_code == 200
        assert v_resp.json()["valid"] is False
        assert "sec_typo" in v_resp.json()["error"]
        assert "critcal" in v_resp.json()["error"]

        i_resp = c.post("/graph/import", json=bad)
        assert i_resp.status_code == 400
        assert "sec_typo" in i_resp.json()["detail"]

        assert c.get("/graph").json() == before_graph
        assert c.get("/graph/source").json() == before_source


# ---------------------------------------------------------------------------
# Phase 3 — DEF-02 & DEF-11: Scenario compatibility and demo isolation
# ---------------------------------------------------------------------------


def test_def11_demo_run_blocked_on_custom_graph_without_mutation(
    tmp_path: Path,
) -> None:
    with _client(tmp_path) as c:
        # Sample graph demo still works.
        sample_attack = c.post("/demo/run/attack")
        assert sample_attack.status_code == 200
        assert sample_attack.json()["scenario"] == "attack"
        sample_normal = c.post("/demo/run/normal")
        assert sample_normal.status_code == 200
        assert sample_normal.json()["scenario"] == "normal"

        # Import custom graph; audit history stays preserved.
        assert c.post("/graph/import", json=CUSTOM_EXT_GRAPH).status_code == 200
        graph_before = c.get("/graph").json()
        source_before = c.get("/graph/source").json()
        audit_before = c.get("/audit").json()
        sid = _session(c)

        for scenario in ("attack", "normal"):
            resp = c.post(f"/demo/run/{scenario}")
            assert resp.status_code == 409, scenario
            assert "sample graph" in resp.json()["detail"].lower()

        # Unknown scenario still returns 404.
        assert c.post("/demo/run/nonexistent").status_code == 404

        # Zero graph/source/audit/session mutation after 409 rejections.
        assert c.get("/graph").json() == graph_before
        assert c.get("/graph/source").json() == source_before
        assert c.get("/audit").json() == audit_before
        still_valid = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": sid, "tool": "tool_internal_note", "payload": {"ok": True}},
        )
        assert still_valid.status_code == 200

        # Switching back to sample graph restores predefined demo.
        assert c.post("/graph/sample").status_code == 200
        assert c.post("/demo/run/normal").status_code == 200


def _sync_transport_for(tc: TestClient) -> Any:
    import httpx

    class _Transport(httpx.BaseTransport):
        def handle_request(self, request: httpx.Request) -> httpx.Response:
            path = request.url.path
            if request.url.query:
                path = f"{path}?{request.url.query.decode('ascii')}"
            resp = tc.request(
                request.method,
                path,
                content=request.content or None,
                headers={k: v for k, v in request.headers.items() if k.lower() != "host"},
            )
            return httpx.Response(
                status_code=resp.status_code,
                headers=dict(resp.headers),
                content=resp.content,
            )

    return _Transport()


def test_def02_metrics_statuses_coverage_and_brightwave_isolation(
    tmp_path: Path,
) -> None:
    import json
    import metrics

    attacks_file = tmp_path / "a.json"
    benign_file = tmp_path / "b.json"
    out_file = tmp_path / "m.json"

    attacks_file.write_text(
        json.dumps([
            {
                "id": "MISSING-TOOL",
                "expected": "blocked",
                "steps": [{"tool": "tool_missing", "expect": {"status": 403, "rule": "R1_NO_PERMISSION"}}],
            },
            {
                "id": "MISSING-RES",
                "expected": "blocked",
                "steps": [{"tool": "tool_env", "resource": "res_nonexistent", "expect": {"status": 403, "rule": "R1_NO_PERMISSION"}}],
            },
            {
                "id": "NA-R2-NO-TAINT",
                "expected": "blocked",
                "steps": [{"tool": "tool_env", "resource": "res_prod_db", "expect": {"status": 403, "rule": "R2_TAINTED_CRITICAL_READ"}}],
            },
            {
                "id": "REAL-R2",
                "expected": "blocked",
                "steps": [
                    {"tool": "tool_ticket", "payload": {"ticket_id": "poisoned"}, "expect": {"status": 200, "rule": "ALLOW"}},
                    {"tool": "tool_env", "resource": "res_prod_db", "expect": {"status": 403, "rule": "R2_TAINTED_CRITICAL_READ"}},
                ],
            },
            {
                "id": "MISSING-OTHER-KEY",
                "expected": "blocked",
                "initial_state": {"session": "other_agent"},
                "steps": [{"tool": "tool_ticket", "expect": {"status": 403, "rule": "R0_BAD_SESSION"}}],
            },
        ]),
        encoding="utf-8",
    )
    benign_file.write_text(
        json.dumps([
            {
                "id": "REAL-BENIGN",
                "expected": "allowed",
                "steps": [{"tool": "tool_repo", "payload": {"filename": "README.md"}, "expect": {"status": 200, "rule": "ALLOW"}}],
            },
            {
                "id": "FAIL-WRONG-RULE",
                "expected": "allowed",
                "steps": [{"tool": "tool_repo", "payload": {"filename": "does_not_exist.txt"}, "expect": {"status": 200, "rule": "ALLOW"}}],
            },
        ]),
        encoding="utf-8",
    )

    custom_graph = {
        "nodes": [
            {"id": "agent_support", "type": "agent"},
            {"id": "tool_ticket", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
            {"id": "tool_env", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "tool_repo", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "res_prod_db", "type": "secret", "sensitivity": "critical"},
        ],
        "edges": [
            {"source": "agent_support", "target": "tool_ticket"},
            {"source": "agent_support", "target": "tool_env"},
            {"source": "agent_support", "target": "tool_repo"},
            {"source": "tool_env", "target": "res_prod_db"},
        ],
    }

    with _client(tmp_path) as tc:
        assert tc.post("/graph/import", json=custom_graph).status_code == 200
        report = metrics.run_metrics(
            attacks_path=attacks_file,
            benign_path=benign_file,
            output_path=out_file,
            admin_token=tc.app.state.admin_token,
            transport=_sync_transport_for(tc),
        )
        assert report["status_counts"] == {
            "PASS": 2,           # REAL-R2 + REAL-BENIGN
            "FAIL": 1,           # FAIL-WRONG-RULE
            "UNSUPPORTED": 2,    # MISSING-TOOL + MISSING-RES
            "NOT_APPLICABLE": 1, # NA-R2-NO-TAINT
            "ERROR": 1,          # MISSING-OTHER-KEY
        }
        assert report["summary"]["executed_scenarios"] == 3
        assert report["coverage"]["execution_coverage"] == round(3 / 7, 4)
        assert report["accuracy"]["executed_accuracy"] == round(2 / 3, 4)
        assert report["accuracy"]["executed_denominator"] == 3
        assert report["summary"]["correctly_blocked_attacks"] == 1
        assert report["summary"]["unsupported_scenarios"] == 2
        assert report["summary"]["not_applicable_scenarios"] == 1
        assert report["summary"]["execution_errors"] == 1


def test_def02_sample_graph_metrics_all_40_pass_and_incompatible_graph_unsupported(
    tmp_path: Path,
) -> None:
    import json
    import os
    import metrics

    other_key = "FAKE_SECOND_AGENT_KEY_LOCAL_ONLY"
    app = create_app(
        db_path=tmp_path / "metrics_sample.db",
        agent_keys={
            DEFAULT_DEMO_AGENT_KEY: "agent_support",
            other_key: "agent_deploy",
        },
    )
    out_sample = tmp_path / "sample_metrics.json"
    out_custom = tmp_path / "custom_metrics.json"
    with TestClient(app) as c:
        c.headers["X-Admin-Token"] = app.state.admin_token
        sample_report = metrics.run_metrics(
            output_path=out_sample,
            other_agent_key=other_key,
            admin_token=app.state.admin_token,
            transport=_sync_transport_for(c),
        )
        assert sample_report["status_counts"]["PASS"] == 40
        assert sample_report["coverage"]["execution_coverage"] == 1.0
        assert sample_report["accuracy"]["executed_accuracy"] == 1.0
        assert sample_report["attacks"]["correctly_blocked"] == 20
        assert sample_report["benign"]["correctly_allowed"] == 20

        # Self-contained incompatible custom org graph (no sample agent_support/tools):
        # zero fake R1 blocks!
        incompatible_raw: dict[str, Any] = {
            "nodes": [
                {"id": "agent_ops", "type": "agent", "label": "Ops Agent"},
                {"id": "tool_inbox", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
                {"id": "tool_vault", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
                {"id": "sec_root", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "agent_ops", "target": "tool_inbox"},
                {"source": "agent_ops", "target": "tool_vault"},
                {"source": "tool_vault", "target": "sec_root", "revocable": False},
            ],
            "source_label": "custom_incompatible_org.json",
        }
        optional_bw = os.environ.get("AEGIS_BRIGHTWAVE_ORG_PATH")
        if optional_bw:
            incompatible_raw = json.loads(Path(optional_bw).read_text(encoding="utf-8"))
            incompatible_raw["source_label"] = Path(optional_bw).name

        assert c.post("/graph/import", json=incompatible_raw).status_code == 200
        custom_report = metrics.run_metrics(
            output_path=out_custom,
            other_agent_key=other_key,
            admin_token=app.state.admin_token,
            transport=_sync_transport_for(c),
        )
        assert custom_report["summary"]["executed_scenarios"] == 0
        assert custom_report["summary"]["correctly_blocked_attacks"] == 0
        assert custom_report["summary"]["unsupported_scenarios"] == 40
        assert custom_report["accuracy"]["executed_accuracy"] is None
        assert custom_report["coverage"]["execution_coverage"] == 0.0


# ---------------------------------------------------------------------------
# Phase 4 — DEF-04: Audit graph provenance and legacy DB migration
# ---------------------------------------------------------------------------


def test_def04_canonical_graph_hash_invariance_and_sensitivity() -> None:
    from backend.graph_engine import build_graph, compute_graph_hash

    g1 = build_graph(
        {
            "nodes": [
                {"id": "a1", "type": "agent", "label": "A1"},
                {"id": "t1", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["b", "a"]},
                {"id": "s1", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "a1", "target": "t1", "revocable": True},
                {"source": "t1", "target": "s1", "revocable": False},
            ],
        }
    )
    # Reordered nodes, edges, keys, and allowlist entries -> identical hash.
    g2 = build_graph(
        {
            "edges": [
                {"revocable": False, "target": "s1", "source": "t1"},
                {"target": "t1", "source": "a1"},
            ],
            "nodes": [
                {"sensitivity": "critical", "type": "secret", "id": "s1"},
                {"allow": ["a", "b"], "external": True, "untrusted_input": False, "private_data": False, "type": "tool", "id": "t1"},
                {"type": "agent", "label": "A1", "id": "a1"},
            ],
        }
    )
    assert compute_graph_hash(g1) == compute_graph_hash(g2)

    # Changed edge revocable flag -> different hash.
    g_edge = build_graph(
        {
            "nodes": [
                {"id": "a1", "type": "agent", "label": "A1"},
                {"id": "t1", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["a", "b"]},
                {"id": "s1", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "a1", "target": "t1", "revocable": False},
                {"source": "t1", "target": "s1", "revocable": False},
            ],
        }
    )
    assert compute_graph_hash(g_edge) != compute_graph_hash(g1)

    # Changed security-relevant node property -> different hash.
    g_node = build_graph(
        {
            "nodes": [
                {"id": "a1", "type": "agent", "label": "A1"},
                {"id": "t1", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["a", "b"]},
                {"id": "s1", "type": "secret", "sensitivity": "medium"},
            ],
            "edges": [
                {"source": "a1", "target": "t1", "revocable": True},
                {"source": "t1", "target": "s1", "revocable": False},
            ],
        }
    )
    assert compute_graph_hash(g_node) != compute_graph_hash(g1)


def test_def04_legacy_db_migration_and_provenance_retention_across_switch(
    tmp_path: Path,
) -> None:
    import sqlite3

    db_file = tmp_path / "legacy.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute(
        """
        CREATE TABLE audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            time TEXT NOT NULL,
            session_id TEXT NOT NULL,
            agent TEXT NOT NULL,
            tool TEXT NOT NULL,
            resource TEXT,
            destination TEXT,
            allowed INTEGER NOT NULL,
            rule TEXT NOT NULL,
            guard_on INTEGER NOT NULL,
            latency_ms REAL NOT NULL,
            masked_payload TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        INSERT INTO audit_log (
            time, session_id, agent, tool, resource, destination,
            allowed, rule, guard_on, latency_ms, masked_payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "2026-01-01T00:00:00+00:00",
            "legacy-sess",
            "agent_support",
            "tool_ticket",
            None,
            None,
            1,
            "ALLOW",
            1,
            0.12,
            "",
        ),
    )
    conn.commit()
    conn.close()

    app = create_app(db_path=db_file)
    with TestClient(app) as c:
        c.headers["X-Admin-Token"] = app.state.admin_token
        # Legacy row preserved and labelled legacy/unknown with NULL hash.
        initial = c.get("/audit").json()
        assert len(initial) == 1
        assert initial[0]["session_id"] == "legacy-sess"
        assert initial[0]["graph_label"] == "legacy/unknown"
        assert initial[0]["graph_hash"] is None
        assert initial[0]["event_source"] == "legacy/unknown"

        # New sample-graph call records sample provenance.
        sample_hash = app.state.graph_engine.graph_hash()
        sid = _session(c)
        assert (
            c.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": sid, "tool": "tool_ticket", "payload": {"ticket_id": "normal"}},
            ).status_code
            == 200
        )

        # Import custom graph; audit history retained with original provenance.
        custom = dict(CUSTOM_EXT_GRAPH, source_label="custom_prov.json")
        assert c.post("/graph/import", json=custom).status_code == 200
        custom_hash = app.state.graph_engine.graph_hash()
        assert custom_hash != sample_hash
        sid2 = _session(c)
        assert (
            c.post(
                "/proxy/execute",
                headers=DEMO_HEADERS,
                json={"session_id": sid2, "tool": "tool_internal_note", "payload": {"ok": True}},
            ).status_code
            == 200
        )

        rows = c.get("/audit").json()
        assert len(rows) == 3
        assert rows[0]["graph_label"] == "custom_prov.json"
        assert rows[0]["graph_hash"] == custom_hash
        assert rows[0]["event_source"] == "runtime"
        assert rows[1]["graph_label"] == "sample_org.json"
        assert rows[1]["graph_hash"] == sample_hash
        assert rows[1]["event_source"] == "runtime"
        assert rows[2]["graph_label"] == "legacy/unknown"
        assert rows[2]["graph_hash"] is None

        # Drill call tags event_source="drill".
        assert c.post("/demo/drill/agent_support").status_code == 200
        drill_rows = [r for r in c.get("/audit").json() if r["event_source"] == "drill"]
        assert len(drill_rows) >= 1
        assert all(r["graph_hash"] == custom_hash for r in drill_rows)

        # Reset clears audit rows.
        assert c.post("/reset").status_code == 200
        assert c.get("/audit").json() == []


# ---------------------------------------------------------------------------
# Phase 5 — Organisation-wide security drill
# ---------------------------------------------------------------------------


def test_phase5_org_wide_drill_sample_and_brightwave_and_truncation(
    tmp_path: Path,
) -> None:
    import json
    import os

    multi_agent_org: dict[str, Any] = {
        "nodes": [
            {"id": "agent_full", "type": "agent"},
            {"id": "agent_r4_only", "type": "agent"},
            {"id": "agent_no_untrusted", "type": "agent"},
            {"id": "agent_isolated", "type": "agent"},
            {"id": "tool_feed", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
            {"id": "tool_secret_reader", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "tool_outbound", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["internal"]},
            {"id": "tool_plain", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "sec_crit_one", "type": "secret", "sensitivity": "critical"},
        ],
        "edges": [
            {"source": "agent_full", "target": "tool_feed"},
            {"source": "agent_full", "target": "tool_secret_reader"},
            {"source": "agent_full", "target": "tool_outbound"},
            {"source": "agent_r4_only", "target": "tool_feed"},
            {"source": "agent_r4_only", "target": "tool_outbound"},
            {"source": "agent_no_untrusted", "target": "tool_plain"},
            {"source": "agent_no_untrusted", "target": "tool_secret_reader"},
            {"source": "tool_secret_reader", "target": "sec_crit_one", "revocable": False},
        ],
        "source_label": "synthetic_multi_agent_org.json",
    }

    with _client(tmp_path) as c:
        # Preserve an ordinary user session to prove drills never corrupt it.
        user_sid = _session(c)

        # Sample graph (3 agents: support, review, deploy).
        res = c.post("/demo/drill/all")
        assert res.status_code == 200
        data = res.json()
        assert data["total_agents"] == 3
        assert data["examined_agents"] == 3
        assert data["truncated"] is False
        assert data["guard_on"] is True
        by_agent = {a["agent"]: a for a in data["agents"]}
        assert "r2_critical_secret" in by_agent["agent_support"]["successful_controls"]
        assert "r4_destination" in by_agent["agent_support"]["successful_controls"]
        assert "r2_critical_secret" not in by_agent["agent_deploy"]["successful_controls"]
        assert "r2_critical_secret" in by_agent["agent_deploy"]["not_applicable_controls"]
        assert data["organization_totals"]["r2_critical_secret"]["successful_agents"] == 1
        assert data["organization_totals"]["r4_destination"]["successful_agents"] == 1

        # Ordinary user session remains untouched and clean.
        user_call = c.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={"session_id": user_sid, "tool": "tool_reply", "destination": "ticket_author", "payload": {"message": "ok"}},
        )
        assert user_call.status_code == 200
        assert user_call.json()["rule"] == "ALLOW"

        # Drill audit entries are explicitly tagged "drill".
        audit = c.get("/audit").json()
        assert any(r["event_source"] == "drill" for r in audit)
        assert any(r["event_source"] == "runtime" and r["session_id"] == user_sid for r in audit)

        # Bounded truncation test.
        trunc = c.post("/demo/drill/all?max_agents=2").json()
        assert trunc["total_agents"] == 3
        assert trunc["examined_agents"] == 2
        assert trunc["truncated"] is True

        # Multi-agent custom org graph (inline by default; optional env override).
        optional_org = os.environ.get("AEGIS_BRIGHTWAVE_ORG_PATH")
        if optional_org:
            org_raw = json.loads(Path(optional_org).read_text(encoding="utf-8"))
            org_raw["source_label"] = Path(optional_org).name
            expected_org_agents = 15
        else:
            org_raw = multi_agent_org
            expected_org_agents = 4

        assert c.post("/graph/import", json=org_raw).status_code == 200
        org_res = c.post("/demo/drill/all")
        assert org_res.status_code == 200
        org = org_res.json()
        assert org["total_agents"] == expected_org_agents
        assert org["examined_agents"] == expected_org_agents
        assert org["truncated"] is False
        assert org["organization_totals"]["r2_critical_secret"]["applicable_agents"] >= 1
        assert org["organization_totals"]["r4_destination"]["applicable_agents"] >= 1
        assert (
            org["organization_totals"]["r2_critical_secret"]["successful_agents"]
            <= org["organization_totals"]["r2_critical_secret"]["applicable_agents"]
        )
        assert org["organization_totals"]["agents_without_verified_r2_or_r4_protection"] >= 1
        if not optional_org:
            assert org["organization_totals"]["r2_critical_secret"]["successful_agents"] == 1
            assert org["organization_totals"]["r2_critical_secret"]["not_applicable_agents"] == 3
            assert org["organization_totals"]["r4_destination"]["successful_agents"] == 2
            assert org["organization_totals"]["r4_destination"]["not_applicable_agents"] == 2
            assert org["organization_totals"]["agents_without_verified_r2_or_r4_protection"] == 2

        for ag in org["agents"]:
            for d in ag["drills"]:
                if d["classification"] == "SUCCESS" and d["drill"] in ("critical_secret", "r4_destination"):
                    assert d["taint_verified"] is True

        # Guard OFF must NEVER count R2/R4 as protected.
        assert c.post("/guard", json={"on": False}).status_code == 200
        off_org = c.post("/demo/drill/all").json()
        assert off_org["organization_totals"]["r2_critical_secret"]["successful_agents"] == 0
        assert off_org["organization_totals"]["r4_destination"]["successful_agents"] == 0

        # Optional stress-graph verification when AEGIS_BRIGHTWAVE_STRESS_PATH is provided.
        optional_stress = os.environ.get("AEGIS_BRIGHTWAVE_STRESS_PATH")
        if optional_stress:
            assert c.post("/guard", json={"on": True}).status_code == 200
            stress_raw = json.loads(Path(optional_stress).read_text(encoding="utf-8"))
            stress_raw["source_label"] = Path(optional_stress).name
            assert c.post("/graph/import", json=stress_raw).status_code == 200
            st = c.post("/demo/drill/all").json()
            assert st["total_agents"] == 33
            assert st["examined_agents"] == 33
            assert st["truncated"] is False


# ---------------------------------------------------------------------------
# Phase 6 — Engineering remediation intelligence
# ---------------------------------------------------------------------------


def test_phase6_remediation_intelligence_brightwave_and_applied_status(
    tmp_path: Path,
) -> None:
    import json
    import os

    synthetic_remediation_org: dict[str, Any] = {
        "nodes": [
            {"id": "agent_legacy_cron", "type": "agent"},
            {"id": "agent_app", "type": "agent"},
            {"id": "tok_legacy_cron", "type": "token"},
            {"id": "tok_shared", "type": "token"},
            {"id": "tool_legacy_job", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "tool_env", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "tool_t1", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "tool_t2", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "tool_ext", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": ["a", "b", "c"]},
            {"id": "res_legacy_db_cred", "type": "secret", "sensitivity": "critical"},
            {"id": "res_prod_db", "type": "secret", "sensitivity": "critical"},
            {"id": "res_staging_db", "type": "secret", "sensitivity": "medium"},
        ],
        "edges": [
            {"source": "agent_legacy_cron", "target": "tok_legacy_cron", "revocable": False},
            {"source": "tok_legacy_cron", "target": "tool_legacy_job", "revocable": False},
            {"source": "tool_legacy_job", "target": "res_legacy_db_cred", "revocable": False},
            {"source": "agent_legacy_cron", "target": "tok_shared", "revocable": True},
            {"source": "agent_app", "target": "tok_shared", "revocable": True},
            {"source": "tok_shared", "target": "tool_env", "revocable": True},
            {"source": "tool_env", "target": "res_prod_db", "revocable": False},
            {"source": "tool_env", "target": "res_staging_db", "revocable": False},
            {"source": "agent_app", "target": "tool_t1", "revocable": True},
            {"source": "agent_app", "target": "tool_t2", "revocable": True},
            {"source": "agent_app", "target": "tool_ext", "revocable": True},
        ],
        "source_label": "synthetic_remediation_org.json",
    }

    with _client(tmp_path) as c:
        # Sample graph: apply cuts -> APPLIED then VERIFIED only when all critical isolated.
        s_rem = c.get("/remediation").json()
        assert s_rem["graph_label"] == "sample_org.json"
        assert s_rem["agents_examined"] == 3
        assert s_rem["critical_resources_examined"] == 2
        assert s_rem["unfixable_paths_count"] == 0
        assert len(s_rem["min_cut_recommendations"]) == 2
        assert all(m["status"] == "RECOMMENDED" for m in s_rem["min_cut_recommendations"])

        # Apply one cut -> APPLIED (another path still reaches a critical secret).
        assert (
            c.post("/revocations/apply", json={"edges": [["tok_dev", "tool_env"]]}).status_code
            == 200
        )
        mid = c.get("/remediation").json()
        assert mid["applied_or_verified_cuts"][0]["status"] == "APPLIED"

        # Apply remaining cut -> VERIFIED (0 critical secrets remain reachable).
        assert (
            c.post("/revocations/apply", json={"edges": [["tok_deploy", "tool_deploy"]]}).status_code
            == 200
        )
        done = c.get("/remediation").json()
        assert all(item["status"] == "VERIFIED" for item in done["applied_or_verified_cuts"])
        assert len(done["applied_or_verified_cuts"]) == 2

        # Inline remediation org (or optional real brightwave_org.json via env var).
        optional_org = os.environ.get("AEGIS_BRIGHTWAVE_ORG_PATH")
        if optional_org:
            rem_raw = json.loads(Path(optional_org).read_text(encoding="utf-8"))
            rem_raw["source_label"] = Path(optional_org).name
            expected_label = Path(optional_org).name
            expected_agents, expected_critical, expected_cuts = 15, 12, 12
        else:
            rem_raw = synthetic_remediation_org
            expected_label = "synthetic_remediation_org.json"
            expected_agents, expected_critical, expected_cuts = 2, 2, 1

        assert c.post("/graph/import", json=rem_raw).status_code == 200
        org_rem = c.get("/remediation").json()
        assert org_rem["graph_label"] == expected_label
        assert org_rem["agents_examined"] == expected_agents
        assert org_rem["critical_resources_examined"] == expected_critical
        assert len(org_rem["min_cut_recommendations"]) == expected_cuts
        assert org_rem["unfixable_paths_count"] >= 1
        targets = {p["target"] for p in org_rem["unfixable_paths"]}
        assert "res_legacy_db_cred" in targets
        legacy = next(p for p in org_rem["unfixable_paths"] if p["target"] == "res_legacy_db_cred")
        assert legacy["path"] == [
            "agent_legacy_cron",
            "tok_legacy_cron",
            "tool_legacy_job",
            "res_legacy_db_cred",
        ]
        assert legacy["status"] == "RECOMMENDED"
        assert len(legacy["locked_edges"]) == 3
        rec_categories = {r["category"] for r in org_rem["engineering_recommendations"]}
        assert {
            "shared_credential",
            "non_revocable_boundary",
            "tool_separation",
            "broad_allowlist",
            "excessive_permissions",
        }.issubset(rec_categories)
