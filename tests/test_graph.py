"""Phase 2 comprehensive tests for the graph engine and simulator endpoint."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.graph_engine import GraphEngine, build_graph, load_graph
from backend.main import create_app
from backend.policy_guard import DEFAULT_DEMO_AGENT_KEY

DEMO_HEADERS = {"X-Agent-Key": DEFAULT_DEMO_AGENT_KEY}
SAMPLE_GRAPH_PATH = Path(__file__).resolve().parent.parent / "demo_sandbox" / "sample_org.json"


def _sample_engine() -> GraphEngine:
    return GraphEngine.from_file(SAMPLE_GRAPH_PATH)


def _custom_engine(raw: dict[str, Any]) -> GraphEngine:
    return GraphEngine.from_raw(raw)


def test_valid_graph_loads_from_seed_and_temp_file(tmp_path: Path) -> None:
    engine = _sample_engine()
    data = engine.serialize()
    assert len(data["nodes"]) == 18
    assert len(data["edges"]) == 18
    node_ids = {n["id"] for n in data["nodes"]}
    assert {"tool_reply", "tool_repo", "res_staging_db", "res_cloud_key"}.issubset(
        node_ids
    )

    # Omitted optional fields default cleanly (label -> id, revocable -> True).
    temp_graph = tmp_path / "temp_org.json"
    temp_graph.write_text(
        json.dumps(
            {
                "nodes": [
                    {"id": "a1", "type": "agent"},
                    {"id": "s1", "type": "secret", "sensitivity": "critical"},
                ],
                "edges": [{"source": "a1", "target": "s1"}],
            }
        ),
        encoding="utf-8",
    )
    loaded = load_graph(temp_graph)
    assert loaded.nodes["a1"]["label"] == "a1"
    assert loaded.edges["a1", "s1"]["revocable"] is True


def test_malformed_json_and_invalid_structure_rejected(tmp_path: Path) -> None:
    bad_file = tmp_path / "bad.json"
    bad_file.write_text("{not valid json", encoding="utf-8")
    with pytest.raises(ValueError, match="Malformed graph JSON"):
        load_graph(bad_file)

    for bad_raw in (
        [],
        {},
        {"nodes": []},
        {"edges": []},
        {"nodes": "not-a-list", "edges": []},
        {"nodes": [], "edges": "not-a-list"},
        {"nodes": ["not-an-object"], "edges": []},
        {"nodes": [{"id": "a", "type": "agent"}], "edges": ["not-an-object"]},
    ):
        with pytest.raises(ValueError):
            build_graph(bad_raw)


def test_duplicate_node_ids_rejected() -> None:
    with pytest.raises(ValueError, match="Duplicate node id"):
        build_graph(
            {
                "nodes": [
                    {"id": "dup", "type": "agent"},
                    {"id": "dup", "type": "token"},
                ],
                "edges": [],
            }
        )


def test_unknown_node_types_rejected() -> None:
    with pytest.raises(ValueError, match="unknown type"):
        build_graph({"nodes": [{"id": "x", "type": "database"}], "edges": []})


def test_dangling_edge_references_rejected() -> None:
    with pytest.raises(ValueError, match="unknown source node"):
        build_graph(
            {
                "nodes": [{"id": "a", "type": "agent"}],
                "edges": [{"source": "missing", "target": "a"}],
            }
        )
    with pytest.raises(ValueError, match="unknown target node"):
        build_graph(
            {
                "nodes": [{"id": "a", "type": "agent"}],
                "edges": [{"source": "a", "target": "missing"}],
            }
        )


def test_invalid_field_types_and_allow_and_revocable_rejected() -> None:
    invalid_graphs = [
        {"nodes": [{"id": "", "type": "agent"}], "edges": []},
        {"nodes": [{"id": 123, "type": "agent"}], "edges": []},
        {"nodes": [{"id": "a", "type": "agent", "label": ""}], "edges": []},
        {"nodes": [{"id": "a", "type": "secret", "sensitivity": 1}], "edges": []},
        {"nodes": [{"id": "a", "type": "tool", "untrusted_input": "true"}], "edges": []},
        {"nodes": [{"id": "a", "type": "tool", "external": 1}], "edges": []},
        {"nodes": [{"id": "a", "type": "tool", "allow": "ticket_author"}], "edges": []},
        {"nodes": [{"id": "a", "type": "tool", "allow": [""]}], "edges": []},
        {"nodes": [{"id": "a", "type": "tool", "allow": [42]}], "edges": []},
        {
            "nodes": [{"id": "a", "type": "agent"}, {"id": "b", "type": "tool"}],
            "edges": [{"source": "a", "target": "b", "revocable": "false"}],
        },
        {
            "nodes": [{"id": "a", "type": "agent"}, {"id": "b", "type": "tool"}],
            "edges": [
                {"source": "a", "target": "b"},
                {"source": "a", "target": "b"},
            ],
        },
    ]
    for raw in invalid_graphs:
        with pytest.raises(ValueError):
            build_graph(raw)


def test_reachable_critical_and_excludes_non_critical() -> None:
    engine = _sample_engine()
    assert engine.reachable_critical("agent_support") == ["res_prod_db"]

    mixed = _custom_engine(
        {
            "nodes": [
                {"id": "agent", "type": "agent"},
                {"id": "s_crit", "type": "secret", "sensitivity": "critical"},
                {"id": "s_low", "type": "secret", "sensitivity": "low"},
                {"id": "s_none", "type": "secret"},
                {"id": "tool_crit", "type": "tool", "sensitivity": "critical", "untrusted_input": False, "external": False, "private_data": False},
            ],
            "edges": [
                {"source": "agent", "target": "s_crit"},
                {"source": "agent", "target": "s_low"},
                {"source": "agent", "target": "s_none"},
                {"source": "agent", "target": "tool_crit"},
            ],
        }
    )
    assert mixed.reachable_critical("agent") == ["s_crit"]
    # Compromised critical secret does not list itself as a downstream target.
    assert mixed.reachable_critical("s_crit") == []


def test_arbitrary_depth_reachability() -> None:
    deep = _custom_engine(
        {
            "nodes": [
                {"id": "user_1", "type": "user"},
                {"id": "dev_1", "type": "device"},
                {"id": "agent_1", "type": "agent"},
                {"id": "tok_1", "type": "token"},
                {"id": "tok_2", "type": "token"},
                {"id": "tool_1", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
                {"id": "secret_deep", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "user_1", "target": "dev_1"},
                {"source": "dev_1", "target": "agent_1"},
                {"source": "agent_1", "target": "tok_1"},
                {"source": "tok_1", "target": "tok_2"},
                {"source": "tok_2", "target": "tool_1"},
                {"source": "tool_1", "target": "secret_deep"},
            ],
        }
    )
    assert deep.reachable_critical("user_1") == ["secret_deep"]
    assert deep.shortest_path("user_1", "secret_deep") == [
        "user_1",
        "dev_1",
        "agent_1",
        "tok_1",
        "tok_2",
        "tool_1",
        "secret_deep",
    ]


def test_shortest_path_determinism_and_no_path_and_direction() -> None:
    engine = _sample_engine()
    assert engine.shortest_path("agent_support", "res_prod_db") == [
        "agent_support",
        "tok_dev",
        "tool_env",
        "res_prod_db",
    ]
    assert engine.shortest_path("agent_support", "agent_support") == ["agent_support"]
    # Reverse direction is unreachable.
    assert engine.shortest_path("res_prod_db", "agent_support") is None
    assert engine.shortest_path("tool_ticket", "res_prod_db") is None

    # Tie-breaking picks lexicographically smallest equal-length path regardless of edge order.
    diamond = _custom_engine(
        {
            "nodes": [
                {"id": "start", "type": "agent"},
                {"id": "tok_z", "type": "token"},
                {"id": "tok_a", "type": "token"},
                {"id": "end", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "start", "target": "tok_z"},
                {"source": "tok_z", "target": "end"},
                {"source": "start", "target": "tok_a"},
                {"source": "tok_a", "target": "end"},
            ],
        }
    )
    assert diamond.shortest_path("start", "end") == ["start", "tok_a", "end"]


def test_unknown_nodes_raise_key_error() -> None:
    engine = _sample_engine()
    with pytest.raises(KeyError, match="Unknown node"):
        engine.reachable_critical("missing")
    with pytest.raises(KeyError, match="Unknown node"):
        engine.shortest_path("missing", "res_prod_db")
    with pytest.raises(KeyError, match="Unknown node"):
        engine.shortest_path("agent_support", "missing")
    with pytest.raises(KeyError, match="Unknown node"):
        engine.min_revocations("missing", ["res_prod_db"])
    with pytest.raises(KeyError, match="Unknown node"):
        engine.min_revocations("agent_support", ["missing"])


def test_min_revocations_required_path() -> None:
    engine = _sample_engine()
    revocations, message = engine.min_revocations("agent_support", ["res_prod_db"])
    assert revocations == [("tok_dev", "tool_env")]
    assert message is None


def test_min_revocations_unbounded_path_returns_message() -> None:
    engine = _custom_engine(
        {
            "nodes": [
                {"id": "agent", "type": "agent"},
                {"id": "tok", "type": "token"},
                {"id": "tool", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
                {"id": "res_db", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "agent", "target": "tok", "revocable": False},
                {"source": "tok", "target": "tool", "revocable": False},
                {"source": "tool", "target": "res_db", "revocable": False},
            ],
        }
    )
    revocations, message = engine.min_revocations("agent", ["res_db"])
    assert revocations == []
    assert message is not None
    assert "res_db" in message


def test_min_revocations_two_secrets_behind_one_revocable_edge() -> None:
    engine = _custom_engine(
        {
            "nodes": [
                {"id": "agent", "type": "agent"},
                {"id": "tok", "type": "token"},
                {"id": "tool", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
                {"id": "secret_a", "type": "secret", "sensitivity": "critical"},
                {"id": "secret_b", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "agent", "target": "tok", "revocable": False},
                {"source": "tok", "target": "tool", "revocable": True},
                {"source": "tool", "target": "secret_a", "revocable": False},
                {"source": "tool", "target": "secret_b", "revocable": False},
            ],
        }
    )
    revocations, message = engine.min_revocations("agent", ["secret_a", "secret_b"])
    assert revocations == [("tok", "tool")]
    assert message is None


def test_min_revocations_mixed_unbounded_and_cuttable_targets() -> None:
    engine = _custom_engine(
        {
            "nodes": [
                {"id": "agent", "type": "agent"},
                {"id": "tok_fixed", "type": "token"},
                {"id": "tok_rev", "type": "token"},
                {"id": "_SINK", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
                {"id": "secret_fixed", "type": "secret", "sensitivity": "critical"},
                {"id": "secret_cut", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "agent", "target": "tok_fixed", "revocable": False},
                {"source": "tok_fixed", "target": "secret_fixed", "revocable": False},
                {"source": "agent", "target": "tok_rev", "revocable": False},
                {"source": "tok_rev", "target": "_SINK", "revocable": True},
                {"source": "_SINK", "target": "secret_cut", "revocable": False},
            ],
        }
    )
    revocations, message = engine.min_revocations(
        "agent", ["secret_fixed", "secret_cut"]
    )
    assert revocations == [("tok_rev", "_SINK")]
    assert message is not None
    assert "secret_fixed" in message
    assert "secret_cut" in message


def test_apply_revocations_multiple_and_atomic_rejection() -> None:
    engine = _sample_engine()

    # Multiple valid revocable edges applied together.
    result = engine.apply_revocations(
        [("tok_dev", "tool_env"), ("agent_support", "tool_webhook")]
    )
    assert result["count"] == 2
    assert result["revoked"] == [
        ["tok_dev", "tool_env"],
        ["agent_support", "tool_webhook"],
    ]
    assert not engine.graph.has_edge("tok_dev", "tool_env")
    assert not engine.graph.has_edge("agent_support", "tool_webhook")
    assert engine.reachable_critical("agent_support") == []

    # Fresh engine for atomic validation checks.
    engine2 = _sample_engine()
    original_edges = set(engine2.graph.edges())

    # Non-revocable edge rejected.
    with pytest.raises(ValueError, match="not revocable"):
        engine2.apply_revocations([("agent_support", "tok_dev")])
    assert set(engine2.graph.edges()) == original_edges

    # Nonexistent edge rejected.
    with pytest.raises(ValueError, match="does not exist"):
        engine2.apply_revocations([("agent_support", "res_prod_db")])
    assert set(engine2.graph.edges()) == original_edges

    # Mixed batch causes NO partial modification.
    with pytest.raises(ValueError, match="not revocable"):
        engine2.apply_revocations(
            [("tok_dev", "tool_env"), ("tool_env", "res_prod_db")]
        )
    assert set(engine2.graph.edges()) == original_edges

    with pytest.raises(ValueError, match="does not exist"):
        engine2.apply_revocations(
            [("tok_dev", "tool_env"), ("tok_dev", "nonexistent")]
        )
    assert set(engine2.graph.edges()) == original_edges

    # Malformed edge pairs rejected with no partial modification.
    for bad_input in (
        "tok_dev->tool_env",
        [("tok_dev",)],
        [("tok_dev", "tool_env", "extra")],
        [("tok_dev", 123)],
        ["ab"],
    ):
        with pytest.raises(ValueError):
            engine2.apply_revocations(bad_input)  # type: ignore[arg-type]
    assert set(engine2.graph.edges()) == original_edges


def test_reset_restores_graph_and_baseline_stays_immutable() -> None:
    engine = _sample_engine()
    baseline_snapshot = engine.baseline

    engine.apply_revocations([("tok_dev", "tool_env")])
    assert not engine.graph.has_edge("tok_dev", "tool_env")
    # Baseline graph is completely untouched.
    assert engine.baseline.has_edge("tok_dev", "tool_env")

    # Mutating the returned defensive baseline copy cannot corrupt internal baseline.
    leaked_copy = engine.baseline
    leaked_copy.remove_edge("tok_dev", "tool_env")
    assert engine.baseline.has_edge("tok_dev", "tool_env")

    # Reset restores active graph, and repeated resets stay safe and identical.
    restored_1 = engine.reset()
    restored_2 = engine.reset()
    assert restored_1 == restored_2
    assert engine.graph.has_edge("tok_dev", "tool_env")
    assert set(engine.graph.edges()) == set(baseline_snapshot.edges())
    assert set(engine.graph.nodes()) == set(baseline_snapshot.nodes())


def test_simulator_endpoint_exact_keys_and_404(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "sim_audit.db", guard_on=True)
    with TestClient(app) as client:
        resp = client.post("/simulate/compromise/agent_support")
        assert resp.status_code == 200
        data = resp.json()
        assert set(data.keys()) - {"also_affected"} == {"critical", "paths", "revocations", "message"}
        assert data == {
        "also_affected": [
            {"node": n, "loses": ["res_prod_db"]}
            for n in ("dev_intern_laptop", "user_intern", "user_maintainer")
        ],
            "critical": ["res_prod_db"],
            "paths": [["agent_support", "tok_dev", "tool_env", "res_prod_db"]],
            "revocations": [["tok_dev", "tool_env"]],
            "message": None,
        }

        leaf_resp = client.post("/simulate/compromise/tool_ticket")
        assert leaf_resp.status_code == 200
        assert leaf_resp.json() == {
            "critical": [],
            "paths": [],
            "revocations": [],
            "message": None,
        }

        missing_resp = client.post("/simulate/compromise/does_not_exist")
        assert missing_resp.status_code == 404
        assert "does_not_exist" in missing_resp.json()["detail"]


def test_apply_revocations_blocks_proxy_with_r1_then_reset_restores(
    tmp_path: Path,
) -> None:
    app = create_app(db_path=tmp_path / "shared_audit.db", guard_on=True)
    with TestClient(app) as client:
        client.headers["X-Admin-Token"] = app.state.admin_token
        session_id = client.post("/sessions", headers=DEMO_HEADERS).json()["session_id"]

        # Shared graph engine: apply revocation directly via Python API.
        with app.state.lock:
            app.state.graph_engine.apply_revocations([("tok_dev", "tool_env")])

        # Guard is ON and session is untainted, yet revoked edge must deny with R1.
        assert app.state.guard.guard_on is True
        denied = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_env",
                "resource": "res_prod_db",
            },
        )
        assert denied.status_code == 403
        assert denied.json()["allowed"] is False
        assert denied.json()["rule"] == "R1_NO_PERMISSION"
        assert denied.json()["path"] == []

        sim_after_revoke = client.post("/simulate/compromise/agent_support").json()
        assert sim_after_revoke == {
            "critical": [],
            "paths": [],
            "revocations": [],
            "message": None,
        }

        # Reset restores the shared graph for both simulator and proxy.
        with app.state.lock:
            app.state.graph_engine.reset()

        graph_resp = client.get("/graph").json()
        edges = {(e["source"], e["target"]) for e in graph_resp["edges"]}
        assert ("tok_dev", "tool_env") in edges

        sim_after_reset = client.post("/simulate/compromise/agent_support").json()
        assert sim_after_reset["critical"] == ["res_prod_db"]
        assert sim_after_reset["revocations"] == [["tok_dev", "tool_env"]]

        allowed = client.post(
            "/proxy/execute",
            headers=DEMO_HEADERS,
            json={
                "session_id": session_id,
                "tool": "tool_env",
                "resource": "res_prod_db",
            },
        )
        assert allowed.status_code == 200
        assert allowed.json()["allowed"] is True
        assert allowed.json()["rule"] == "ALLOW"


def test_organization_exposure_both_critical_secrets_and_combined_cut() -> None:
    engine = _sample_engine()
    overview = engine.organization_exposure()
    assert overview["sources"] == [
        "agent_deploy",
        "agent_review",
        "agent_support",
        "dev_intern_laptop",
        "user_intern",
        "user_maintainer",
    ]
    assert overview["critical"] == ["res_cloud_key", "res_prod_db"]
    assert overview["critical_count"] == 2
    assert overview["paths"] == [
        ["agent_deploy", "tok_deploy", "tool_deploy", "res_cloud_key"],
        ["agent_support", "tok_dev", "tool_env", "res_prod_db"],
    ]
    assert overview["revocations"] == [
        ["tok_deploy", "tool_deploy"],
        ["tok_dev", "tool_env"],
    ]
    assert overview["revoked_edges"] == []
    assert overview["message"] is None

    # Revoking one cut drops count to 1 and records revoked edge.
    engine.apply_revocations([("tok_dev", "tool_env")])
    partial = engine.organization_exposure()
    assert partial["critical"] == ["res_cloud_key"]
    assert partial["critical_count"] == 1
    assert partial["revocations"] == [["tok_deploy", "tool_deploy"]]
    assert partial["revoked_edges"] == [["tok_dev", "tool_env"]]

    # Revoking both cuts drops count to 0.
    engine.apply_revocations([("tok_deploy", "tool_deploy")])
    mitigated = engine.organization_exposure()
    assert mitigated["critical"] == []
    assert mitigated["critical_count"] == 0
    assert mitigated["paths"] == []
    assert mitigated["revocations"] == []
    assert mitigated["revoked_edges"] == [
        ["tok_deploy", "tool_deploy"],
        ["tok_dev", "tool_env"],
    ]

    # Reset restores count to 2 and clears revoked_edges.
    engine.reset()
    restored = engine.organization_exposure()
    assert restored["critical_count"] == 2
    assert restored["revoked_edges"] == []


def test_organization_exposure_mixed_unbounded_and_cuttable() -> None:
    engine = _custom_engine(
        {
            "nodes": [
                {"id": "user_a", "type": "user"},
                {"id": "dev_b", "type": "device"},
                {"id": "tok_fixed", "type": "token"},
                {"id": "tok_rev", "type": "token"},
                {"id": "s_fixed", "type": "secret", "sensitivity": "critical"},
                {"id": "s_cut", "type": "secret", "sensitivity": "critical"},
            ],
            "edges": [
                {"source": "user_a", "target": "tok_fixed", "revocable": False},
                {"source": "tok_fixed", "target": "s_fixed", "revocable": False},
                {"source": "dev_b", "target": "tok_rev", "revocable": False},
                {"source": "tok_rev", "target": "s_cut", "revocable": True},
            ],
        }
    )
    overview = engine.organization_exposure()
    assert overview["critical"] == ["s_cut", "s_fixed"]
    assert overview["critical_count"] == 2
    assert overview["revocations"] == [["tok_rev", "s_cut"]]
    assert overview["message"] is not None
    assert "s_fixed" in overview["message"]
    assert "s_cut" in overview["message"]
