"""Tests for GET /graph/reach/{node_id} full downstream/upstream reachability."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import create_app


def _client(tmp_path: Path) -> TestClient:
    app = create_app(db_path=tmp_path / "reach.db")
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client


def _assert_contract_invariants(body: dict) -> None:
    node_id = body["node_id"]
    down_nodes = body["downstream"]["nodes"]
    down_edges = body["downstream"]["edges"]
    up_nodes = body["upstream"]["nodes"]
    up_edges = body["upstream"]["edges"]

    # Selected node excluded from both node lists.
    assert node_id not in {n["id"] for n in down_nodes}
    assert node_id not in {n["id"] for n in up_nodes}

    # Counts match array lengths exactly.
    assert body["counts"] == {
        "downstream_nodes": len(down_nodes),
        "upstream_nodes": len(up_nodes),
        "downstream_edges": len(down_edges),
        "upstream_edges": len(up_edges),
    }

    # Ordering is strictly (depth, id) for nodes and (source, target) for edges.
    assert down_nodes == sorted(down_nodes, key=lambda n: (n["depth"], n["id"]))
    assert up_nodes == sorted(up_nodes, key=lambda n: (n["depth"], n["id"]))
    assert down_edges == sorted(down_edges, key=lambda e: (e["source"], e["target"]))
    assert up_edges == sorted(up_edges, key=lambda e: (e["source"], e["target"]))
    assert body["both"] == sorted(
        {n["id"] for n in down_nodes} & {n["id"] for n in up_nodes}
    )


def test_worked_cycle_example_exact(tmp_path: Path) -> None:
    graph = {
        "nodes": [
            {"id": "a", "type": "agent"},
            {"id": "b", "type": "token"},
            {"id": "c", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "d", "type": "secret", "sensitivity": "critical"},
            {"id": "x", "type": "user"},
        ],
        "edges": [
            {"source": "a", "target": "b"},
            {"source": "b", "target": "c"},
            {"source": "a", "target": "c"},
            {"source": "c", "target": "a"},
            {"source": "c", "target": "d"},
            {"source": "x", "target": "b"},
        ],
    }
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=graph).status_code == 200
        resp = c.get("/graph/reach/b")
        assert resp.status_code == 200
        body = resp.json()
        _assert_contract_invariants(body)

        assert body["node_id"] == "b"
        assert body["downstream"]["nodes"] == [
            {"id": "c", "depth": 1},
            {"id": "a", "depth": 2},
            {"id": "d", "depth": 2},
        ]
        assert [(e["source"], e["target"]) for e in body["downstream"]["edges"]] == [
            ("a", "b"),
            ("a", "c"),
            ("b", "c"),
            ("c", "a"),
            ("c", "d"),
        ]
        assert body["upstream"]["nodes"] == [
            {"id": "a", "depth": 1},
            {"id": "x", "depth": 1},
            {"id": "c", "depth": 2},
        ]
        assert [(e["source"], e["target"]) for e in body["upstream"]["edges"]] == [
            ("a", "b"),
            ("a", "c"),
            ("b", "c"),
            ("c", "a"),
            ("x", "b"),
        ]
        assert body["both"] == ["a", "c"]
        assert body["critical_downstream"] == ["d"]


def test_chain_two_routes_isolated_and_unknown_node(tmp_path: Path) -> None:
    graph = {
        "nodes": [
            {"id": "n1", "type": "agent"},
            {"id": "n2", "type": "token"},
            {"id": "n3", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "n4", "type": "secret", "sensitivity": "critical"},
            {"id": "alt", "type": "token"},
            {"id": "solo", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
        ],
        "edges": [
            {"source": "n1", "target": "n2"},
            {"source": "n2", "target": "n3"},
            {"source": "n1", "target": "alt"},
            {"source": "alt", "target": "n3"},
            {"source": "n3", "target": "n4", "revocable": False},
        ],
    }
    with _client(tmp_path) as c:
        assert c.post("/graph/import", json=graph).status_code == 200

        # Unknown node -> 404.
        assert c.get("/graph/reach/missing").status_code == 404

        # Chain + two routes: both routes and cross edges included in downstream.
        r_n1 = c.get("/graph/reach/n1").json()
        _assert_contract_invariants(r_n1)
        assert r_n1["downstream"]["nodes"] == [
            {"id": "alt", "depth": 1},
            {"id": "n2", "depth": 1},
            {"id": "n3", "depth": 2},
            {"id": "n4", "depth": 3},
        ]
        assert [(e["source"], e["target"]) for e in r_n1["downstream"]["edges"]] == [
            ("alt", "n3"),
            ("n1", "alt"),
            ("n1", "n2"),
            ("n2", "n3"),
            ("n3", "n4"),
        ]
        assert r_n1["upstream"] == {"nodes": [], "edges": []}
        assert r_n1["both"] == []
        assert r_n1["critical_downstream"] == ["n4"]

        # Revocable flag preserved accurately on edges.
        edge_n3_n4 = next(
            e for e in r_n1["downstream"]["edges"] if e["source"] == "n3" and e["target"] == "n4"
        )
        assert edge_n3_n4["revocable"] is False

        # Isolated node -> empty arrays and zero counts.
        r_solo = c.get("/graph/reach/solo").json()
        _assert_contract_invariants(r_solo)
        assert r_solo == {
            "node_id": "solo",
            "downstream": {"nodes": [], "edges": []},
            "upstream": {"nodes": [], "edges": []},
            "both": [],
            "critical_downstream": [],
            "counts": {
                "downstream_nodes": 0,
                "upstream_nodes": 0,
                "downstream_edges": 0,
                "upstream_edges": 0,
            },
        }


def test_sample_graph_nodes_revocation_and_reset(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        # agent_support
        sup = c.get("/graph/reach/agent_support").json()
        _assert_contract_invariants(sup)
        assert sup["upstream"]["nodes"] == []
        assert sup["critical_downstream"] == ["res_prod_db"]
        assert any(n["id"] == "res_staging_db" for n in sup["downstream"]["nodes"])

        # tok_dev has both upstream and downstream.
        tok = c.get("/graph/reach/tok_dev").json()
        _assert_contract_invariants(tok)
        assert {n["id"] for n in tok["upstream"]["nodes"]} == {
            "agent_support",
            "user_intern",
            "user_maintainer",
            "dev_intern_laptop",
        }
        assert {n["id"] for n in tok["downstream"]["nodes"]} == {
            "tool_env",
            "res_prod_db",
            "res_staging_db",
        }
        assert tok["critical_downstream"] == ["res_prod_db"]

        # tool_env
        env = c.get("/graph/reach/tool_env").json()
        _assert_contract_invariants(env)
        assert {n["id"] for n in env["downstream"]["nodes"]} == {
            "res_prod_db",
            "res_staging_db",
        }
        assert {n["id"] for n in env["upstream"]["nodes"]} == {
            "tok_dev",
            "agent_support",
            "user_intern",
            "user_maintainer",
            "dev_intern_laptop",
        }

        # res_prod_db
        prod = c.get("/graph/reach/res_prod_db").json()
        _assert_contract_invariants(prod)
        assert prod["downstream"] == {"nodes": [], "edges": []}
        assert {n["id"] for n in prod["upstream"]["nodes"]} == {
            "tool_env",
            "tok_dev",
            "agent_support",
            "user_intern",
            "user_maintainer",
            "dev_intern_laptop",
        }

        # Stability across repeated calls.
        assert c.get("/graph/reach/tok_dev").json() == tok

        # After revoking tok_dev -> tool_env.
        assert (
            c.post("/revocations/apply", json={"edges": [["tok_dev", "tool_env"]]}).status_code
            == 200
        )
        tok_after = c.get("/graph/reach/tok_dev").json()
        _assert_contract_invariants(tok_after)
        assert tok_after["downstream"] == {"nodes": [], "edges": []}
        assert tok_after["critical_downstream"] == []

        prod_after = c.get("/graph/reach/res_prod_db").json()
        _assert_contract_invariants(prod_after)
        assert prod_after["upstream"]["nodes"] == [{"id": "tool_env", "depth": 1}]

        # After reset, original reach returns.
        assert c.post("/reset").status_code == 200
        assert c.get("/graph/reach/tok_dev").json() == tok
        assert c.get("/graph/reach/res_prod_db").json() == prod


def test_sample_graph_core_path_edges_and_depths(tmp_path: Path) -> None:
    """Explicitly verify agent_support -> tok_dev -> tool_env -> res_prod_db edges and depths."""
    with _client(tmp_path) as c:
        sup = c.get("/graph/reach/agent_support").json()
        _assert_contract_invariants(sup)
        depths = {n["id"]: n["depth"] for n in sup["downstream"]["nodes"]}
        assert depths["tok_dev"] == 1
        assert depths["tool_env"] == 2
        assert depths["res_prod_db"] == 3
        edge_pairs = {(e["source"], e["target"]) for e in sup["downstream"]["edges"]}
        assert ("agent_support", "tok_dev") in edge_pairs
        assert ("tok_dev", "tool_env") in edge_pairs
        assert ("tool_env", "res_prod_db") in edge_pairs
        assert sup["critical_downstream"] == ["res_prod_db"]
