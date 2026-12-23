import json
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import create_app

KEY = {"X-Agent-Key": "FAKE_DEMO_AGENT_KEY_LOCAL_ONLY"}
SAMPLE = json.loads(Path("demo_sandbox/sample_org.json").read_text(encoding="utf-8"))
SMALL = {
    "nodes": [
        {"id": "agent_support", "type": "agent"},
        {"id": "tool_ticket", "type": "tool"},
    ],
    "edges": [{"source": "agent_support", "target": "tool_ticket"}],
}


def make(tmp_path: Path) -> TestClient:
    return TestClient(create_app(db_path=str(tmp_path / "t.db")))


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
