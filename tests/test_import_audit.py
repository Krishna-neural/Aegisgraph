import json
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import create_app

KEY = {"X-Agent-Key": "FAKE_DEMO_AGENT_KEY_LOCAL_ONLY"}
SAMPLE = json.loads(Path("demo_sandbox/sample_org.json").read_text(encoding="utf-8"))
SMALL = {
    "nodes": [
        {"id": "agent_support", "type": "agent"},
        {"id": "tool_ticket", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
    ],
    "edges": [{"source": "agent_support", "target": "tool_ticket"}],
}


def make(tmp_path: Path) -> TestClient:
    app = create_app(db_path=str(tmp_path / "t.db"))
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client


def one_call(c: TestClient) -> None:
    s = c.post("/sessions", headers=KEY).json()["session_id"]
    c.post(
        "/proxy/execute",
        headers=KEY,
        json={
            "session_id": s,
            "tool": "tool_ticket",
            "payload": {"ticket_id": "normal"},
        },
    )


def test_import_keeps_audit_but_clears_sessions(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        one_call(c)
        before = len(c.get("/audit").json())
        assert c.post("/graph/import", json=SMALL).status_code == 200
        assert len(c.get("/audit").json()) == before >= 1
        r = c.post(
            "/proxy/execute",
            headers=KEY,
            json={"session_id": "old", "tool": "tool_ticket"},
        )
        assert r.json()["rule"] == "R0_BAD_SESSION"


def test_reset_still_clears_audit(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        one_call(c)
        c.post("/reset")
        assert c.get("/audit").json() == []


def test_failed_import_changes_nothing(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        one_call(c)
        graph, audit = c.get("/graph").json(), c.get("/audit").json()
        bad = {
            "nodes": [
                {"id": "a", "type": "agent"},
                {"id": "a", "type": "agent"},
            ],
            "edges": [],
        }
        assert c.post("/graph/import", json=bad).status_code == 400
        assert c.get("/graph").json() == graph and c.get("/audit").json() == audit


def test_validate_does_not_activate(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        graph = c.get("/graph").json()
        assert c.post("/graph/validate", json=SMALL).json()["valid"] is True
        assert c.get("/graph").json() == graph
        assert c.get("/graph/source").json()["mode"] == "default"


def test_validate_sample_graph_summary(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        resp = c.post("/graph/validate", json=SAMPLE)
        assert resp.status_code == 200
        assert resp.json() == {
            "valid": True,
            "nodes": 18,
            "edges": 18,
            "critical_secrets": ["res_cloud_key", "res_prod_db"],
        }


def test_validate_duplicate_id_error(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        bad = {
            "nodes": [
                {"id": "a", "type": "agent"},
                {"id": "a", "type": "agent"},
            ],
            "edges": [],
        }
        resp = c.post("/graph/validate", json=bad)
        assert resp.status_code == 200
        assert resp.json() == {"valid": False, "error": "Duplicate node id: 'a'"}


def test_validate_unknown_type_error(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        bad = {"nodes": [{"id": "a", "type": "robot"}], "edges": []}
        resp = c.post("/graph/validate", json=bad)
        assert resp.status_code == 200
        body = resp.json()
        assert body["valid"] is False
        assert "node 'a': unknown type 'robot'" in body["error"]


def test_validate_unknown_edge_target_error(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        bad = {
            "nodes": [{"id": "a", "type": "agent"}],
            "edges": [{"source": "a", "target": "zz"}],
        }
        resp = c.post("/graph/validate", json=bad)
        assert resp.status_code == 200
        assert resp.json() == {
            "valid": False,
            "error": "edge[0]: unknown target node 'zz'",
        }


def test_validate_foreign_origin_rejected(tmp_path: Path) -> None:
    with make(tmp_path) as c:
        resp = c.post(
            "/graph/validate",
            json=SMALL,
            headers={"Origin": "http://evil.example"},
        )
        assert resp.status_code == 403


def test_validate_rejects_payload_over_5mb(tmp_path: Path) -> None:
    oversized = b'{"nodes":[],"edges":[],"pad":"' + (b"a" * (5 * 1024 * 1024)) + b'"}'
    with make(tmp_path) as c:
        one_call(c)
        graph_before = c.get("/graph").json()
        audit_before = c.get("/audit").json()
        resp = c.post(
            "/graph/validate",
            content=oversized,
            headers={"Content-Type": "application/json"},
        )
        assert resp.status_code == 413
        assert "5 MB" in resp.json()["detail"]
        assert c.get("/graph").json() == graph_before
        assert c.get("/audit").json() == audit_before
        assert c.get("/graph/source").json()["mode"] == "default"


def test_import_rejects_payload_over_5mb_preserves_state(tmp_path: Path) -> None:
    oversized = b'{"nodes":[],"edges":[],"pad":"' + (b"a" * (5 * 1024 * 1024)) + b'"}'
    with make(tmp_path) as c:
        sid = c.post("/sessions", headers=KEY).json()["session_id"]
        c.post(
            "/proxy/execute",
            headers=KEY,
            json={
                "session_id": sid,
                "tool": "tool_ticket",
                "payload": {"ticket_id": "normal"},
            },
        )
        graph_before = c.get("/graph").json()
        audit_before = c.get("/audit").json()

        resp = c.post(
            "/graph/import",
            content=oversized,
            headers={"Content-Type": "application/json"},
        )
        assert resp.status_code == 413
        assert "5 MB" in resp.json()["detail"]
        assert c.get("/graph").json() == graph_before
        assert c.get("/audit").json() == audit_before
        assert c.get("/graph/source").json()["mode"] == "default"

        # Existing session must still be valid after rejected import.
        still_ok = c.post(
            "/proxy/execute",
            headers=KEY,
            json={
                "session_id": sid,
                "tool": "tool_ticket",
                "payload": {"ticket_id": "normal"},
            },
        )
        assert still_ok.status_code == 200
        assert still_ok.json()["rule"] == "ALLOW"


def test_validate_and_import_reject_malformed_and_non_object_json(
    tmp_path: Path,
) -> None:
    with make(tmp_path) as c:
        one_call(c)
        graph_before = c.get("/graph").json()
        audit_before = c.get("/audit").json()

        v_bad = c.post(
            "/graph/validate",
            content=b"{bad json",
            headers={"Content-Type": "application/json"},
        )
        assert v_bad.status_code == 200
        assert v_bad.json()["valid"] is False
        assert "Invalid JSON body" in v_bad.json()["error"]

        v_list = c.post("/graph/validate", json=[])
        assert v_list.status_code == 200
        assert v_list.json()["valid"] is False

        i_bad = c.post(
            "/graph/import",
            content=b"{bad json",
            headers={"Content-Type": "application/json"},
        )
        assert i_bad.status_code == 400
        assert "Invalid JSON body" in i_bad.json()["detail"]

        i_list = c.post("/graph/import", json=[])
        assert i_list.status_code == 400

        assert c.get("/graph").json() == graph_before
        assert c.get("/audit").json() == audit_before
