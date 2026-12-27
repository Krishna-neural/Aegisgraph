from fastapi.testclient import TestClient

from backend.main import create_app

MAP = {
    "nodes": [
        {"id": "bot", "type": "agent"},
        {"id": "mail", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
        {"id": "vault", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
        {"id": "key", "type": "token"},
        {"id": "pay", "type": "secret", "sensitivity": "critical"},
        {"id": "post", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": []},
    ],
    "edges": [
        {"source": "bot", "target": "mail"},
        {"source": "bot", "target": "vault"},
        {"source": "vault", "target": "key"},
        {"source": "key", "target": "pay"},
        {"source": "bot", "target": "post"},
    ],
}


def client(tmp_path):
    app = create_app(db_path=tmp_path / "a.db")
    c = TestClient(app)
    c.headers["X-Admin-Token"] = app.state.admin_token
    return c


def test_uploaded_map_is_enforced_by_the_guard(tmp_path):
    c = client(tmp_path)
    assert c.post("/graph/import", json=MAP).status_code == 200
    rules = [s["rule"] for s in c.post("/demo/drill/bot").json()["steps"]]
    assert rules == ["ALLOW", "R2_TAINTED_CRITICAL_READ", "R4_DESTINATION_NOT_ALLOWED"]
    c.post("/guard", json={"on": False})
    assert all(s["allowed"] for s in c.post("/demo/drill/bot").json()["steps"])


def test_bad_map_keeps_the_old_one(tmp_path):
    c = client(tmp_path)
    assert c.post("/graph/import", json={"nodes": "x"}).status_code == 400
    assert len(c.get("/graph").json()["nodes"]) == 18


def test_cut_stays_close_to_the_compromised_node(tmp_path):
    body = client(tmp_path).post("/simulate/compromise/user_intern").json()
    assert body["revocations"] == [["user_intern", "tok_dev"]]
    # only the laptop, which signs in as the intern; the maintainer is untouched
    assert [a["node"] for a in body["also_affected"]] == ["dev_intern_laptop"]


def test_import_rejects_foreign_origin(tmp_path):
    r = client(tmp_path).post("/graph/import", json=MAP, headers={"Origin": "http://evil.example"})
    assert r.status_code == 403
