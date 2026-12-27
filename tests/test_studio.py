"""Comprehensive tests for Organisation Studio, Simulation Lab, and Comparison Engine."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from backend.graph_engine import compute_graph_hash, load_graph
from backend.main import create_app
from backend.mock_resources import MockResourceStore, build_initial_snapshot
from backend.policy_guard import DEFAULT_DEMO_AGENT_KEY

DEMO_HEADERS = {"X-Agent-Key": DEFAULT_DEMO_AGENT_KEY}
NEXORA_PATH = Path(__file__).resolve().parent.parent / "demo_sandbox" / "nexora_org.json"


def _client(tmp_path: Path) -> TestClient:
    app = create_app(db_path=tmp_path / "studio.db")
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client


def _minimal_graph() -> dict[str, Any]:
    return {
        "nodes": [
            {"id": "user_a", "label": "Alice", "type": "user"},
            {"id": "dev_a", "label": "Laptop", "type": "device"},
            {"id": "agent_a", "label": "Support Agent", "type": "agent"},
            {"id": "tok_a", "label": "Token A", "type": "token"},
            {"id": "tool_ticket", "label": "Ticket Tool", "type": "tool", "untrusted_input": True, "external": False, "private_data": False},
            {"id": "tool_db", "label": "DB Tool", "type": "tool", "untrusted_input": False, "external": False, "private_data": False},
            {"id": "res_cust", "label": "Customer DB", "type": "secret", "sensitivity": "critical"},
        ],
        "edges": [
            {"source": "user_a", "target": "dev_a", "revocable": False},
            {"source": "dev_a", "target": "agent_a", "revocable": False},
            {"source": "agent_a", "target": "tool_ticket", "revocable": True},
            {"source": "agent_a", "target": "tok_a", "revocable": False},
            {"source": "tok_a", "target": "tool_db", "revocable": True},
            {"source": "tool_db", "target": "res_cust", "revocable": False},
        ],
    }


def test_nexora_seed_valid_and_default_graph_unchanged(tmp_path: Path) -> None:
    g = load_graph(NEXORA_PATH)
    assert g.number_of_nodes() == 29
    assert g.number_of_edges() == 25
    # No department node type in permission graph.
    assert all(d.get("type") != "department" for _, d in g.nodes(data=True))

    with _client(tmp_path) as c:
        # Startup active graph stays sample_org.json (18 nodes).
        assert c.get("/graph/source").json() == {"mode": "default", "label": "sample_org.json"}
        assert len(c.get("/graph").json()["nodes"]) == 18

        orgs = c.get("/studio/organisations").json()
        assert len(orgs) == 1
        assert orgs[0]["organisation_id"] == "org_nexora"
        assert orgs[0]["name"] == "Nexora Technologies"
        assert orgs[0]["critical_resource_count"] == 3


def test_organisation_lifecycle_immutable_versions_and_metadata_hash_invariance(
    tmp_path: Path,
) -> None:
    with _client(tmp_path) as c:
        # Create new organisation.
        created = c.post(
            "/studio/organisations",
            json={
                "name": "Acme Sandbox",
                "description": "Synthetic test org",
                "initial_graph": _minimal_graph(),
            },
        )
        assert created.status_code == 200
        org = created.json()
        org_id = org["organisation_id"]
        v1_id = org["active_version_id"]
        v1_hash = org["active_graph_hash"]

        # Updating metadata & departments must NOT alter canonical graph hash.
        updated = c.post(
            f"/studio/organisations/{org_id}/metadata",
            json={
                "description": "Updated description",
                "departments": [{"id": "d_sup", "name": "Support", "node_ids": ["agent_a"]}],
            },
        )
        assert updated.status_code == 200
        assert updated.json()["active_graph_hash"] == v1_hash
        assert updated.json()["departments"][0]["name"] == "Support"

        # Save v2 with a changed permission edge -> v1 remains strictly immutable!
        g2 = copy.deepcopy(_minimal_graph())
        g2["nodes"].append({"id": "tool_extra", "type": "tool", "untrusted_input": False, "external": True, "private_data": False, "allow": []})
        g2["edges"].append({"source": "agent_a", "target": "tool_extra", "revocable": True})
        v2_resp = c.post(
            f"/studio/organisations/{org_id}/versions",
            json={"graph": g2, "change_summary": "Add extra tool"},
        )
        assert v2_resp.status_code == 200
        v2 = v2_resp.json()
        assert v2["canonical_graph_hash"] != v1_hash
        assert v2["version_number"] == 2

        v1_check = c.get(f"/studio/organisations/{org_id}/versions/{v1_id}").json()
        assert v1_check["canonical_graph_hash"] == v1_hash
        assert v1_check["node_count"] == 7

        # Deleting requires explicit confirmation.
        assert c.post(f"/studio/organisations/{org_id}/delete", json={"confirm": False}).status_code == 400
        deleted = c.post(f"/studio/organisations/{org_id}/delete", json={"confirm": True})
        assert deleted.status_code == 200
        assert deleted.json()["audit_evidence_preserved"] is True
        assert c.get(f"/studio/organisations/{org_id}").status_code == 404
        # Nexora untouched.
        assert c.get("/studio/organisations/org_nexora").status_code == 200


def test_structured_validation_syntax_and_schema_errors(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        bad_syntax = c.post("/studio/validate", json={"raw_text": '{\n  "nodes": [\n}'})
        assert bad_syntax.status_code == 200
        bs = bad_syntax.json()
        assert bs["valid"] is False
        assert bs["category"] == "syntax_error"
        assert bs["line"] is not None
        assert bs["column"] is not None
        assert bs["suggestion"]

        bad_sens = c.post(
            "/studio/validate",
            json={"graph": {"nodes": [{"id": "s1", "type": "secret", "sensitivity": "critcal"}], "edges": []}},
        ).json()
        assert bad_sens["valid"] is False
        assert bad_sens["category"] == "invalid_sensitivity"
        assert bad_sens["target"] == "s1"

        bad_type = c.post(
            "/studio/validate",
            json={"graph": {"nodes": [{"id": "d1", "type": "department"}], "edges": []}},
        ).json()
        assert bad_type["valid"] is False
        assert bad_type["category"] == "invalid_node_type"

        dangling = c.post(
            "/studio/validate",
            json={"graph": {"nodes": [{"id": "a1", "type": "agent"}], "edges": [{"source": "a1", "target": "missing"}]}},
        ).json()
        assert dangling["valid"] is False
        assert dangling["category"] == "dangling_edge"

        valid = c.post("/studio/validate", json={"graph": _minimal_graph()}).json()
        assert valid["valid"] is True
        assert valid["nodes"] == 7
        assert valid["edges"] == 6
        assert valid["critical_secrets"] == ["res_cust"]

        # Failed save never mutates active version or active graph.
        before_active = c.get("/graph").json()
        bad_save = c.post(
            "/studio/organisations/org_nexora/versions",
            json={"graph": {"nodes": [{"id": "x", "type": "department"}], "edges": []}},
        )
        assert bad_save.status_code == 400
        assert c.get("/graph").json() == before_active


def test_cross_org_isolation_and_version_pinning(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        other = c.post(
            "/studio/organisations",
            json={"name": "Beta Org", "initial_graph": _minimal_graph()},
        ).json()
        other_id = other["organisation_id"]
        other_ver = other["active_version_id"]

        # Cross-org version access must return 404.
        assert c.get(f"/studio/organisations/org_nexora/versions/{other_ver}").status_code == 404
        assert c.get(f"/studio/organisations/{other_id}/versions/ver_nexora_v1").status_code == 404

        # Activating Beta Org updates active graph, keeps prior audit intact.
        sid = c.post("/sessions", headers=DEMO_HEADERS).json()["session_id"]
        c.post("/proxy/execute", headers=DEMO_HEADERS, json={"session_id": sid, "tool": "tool_ticket", "payload": {"ticket_id": "normal"}})
        audit_before = len(c.get("/audit").json())

        act = c.post(f"/studio/organisations/{other_id}/activate/{other_ver}")
        assert act.status_code == 200
        assert act.json()["organisation_id"] == other_id
        assert len(c.get("/graph").json()["nodes"]) == 7
        assert len(c.get("/audit").json()) == audit_before


def test_baseline_protected_and_reproducible_comparison_nexora(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        # Run comparison WITHOUT silently switching the active default sample graph!
        cmp_resp = c.post(
            "/studio/simulations/compare",
            json={
                "organisation_id": "org_nexora",
                "graph_version_id": "ver_nexora_v1",
                "scenario_id": "compromised_support_session",
            },
        )
        assert cmp_resp.status_code == 200
        cmp_data = cmp_resp.json()

        assert cmp_data["validity"] == "VALID"
        assert cmp_data["precondition_mismatches"] == []
        assert cmp_data["baseline_outcome"] == "ALLOW"
        assert cmp_data["protected_outcome"] == "DENY"
        assert cmp_data["baseline_policy_profile"] == "LEGACY_NO_TAINT_PROTECTION_v1"
        assert cmp_data["protected_policy_rule"] == "R2_TAINTED_CRITICAL_READ"
        assert cmp_data["baseline_data_returned"] is not None
        assert cmp_data["protected_data_returned"] is None

        # Baseline mutated ONLY its isolated mock snapshot; protected snapshot stayed unchanged!
        assert cmp_data["baseline_final_state_hash"] != cmp_data["initial_mock_state_hash"]
        assert cmp_data["protected_final_state_hash"] == cmp_data["initial_mock_state_hash"]

        # Active graph outside studio remains sample_org.json (zero silent switch).
        assert c.get("/graph/source").json()["mode"] == "default"

        # Real SQLite audit_log captured the protected runtime proxy events!
        audit_rows = c.get("/audit").json()
        sim_prot_rows = [r for r in audit_rows if r["event_source"] == "sim_protected"]
        assert len(sim_prot_rows) == 2
        assert any(r["rule"] == "R2_TAINTED_CRITICAL_READ" and not r["allowed"] for r in sim_prot_rows)

        # Linked simulation audit records contain full provenance.
        sim_audit = c.get(f"/studio/audit?comparison_id={cmp_data['comparison_id']}").json()
        assert {e["mode"] for e in sim_audit} == {"BASELINE", "PROTECTED"}
        assert all(e["graph_version_id"] == "ver_nexora_v1" for e in sim_audit)
        assert all(e["graph_hash"] == cmp_data["graph_hash"] for e in sim_audit)


def test_remediation_preview_approval_new_version_and_r1_after_cut(tmp_path: Path) -> None:
    with _client(tmp_path) as c:
        preview = c.post(
            "/studio/organisations/org_nexora/versions/ver_nexora_v1/remediation/preview",
            json={"agent_id": "agent_support"},
        )
        assert preview.status_code == 200
        pv = preview.json()
        assert pv["proposed_edges"] == [["tok_support", "tool_mock_db"]]
        assert pv["approval_required"] is True
        # Non-revocable legacy path stays reported as unfixable!
        assert len(pv["after"]["remaining_unfixable_paths"]) == 1
        assert pv["after"]["remaining_unfixable_paths"][0]["target"] == "res_prod_db"

        # Must reject unapproved remediation.
        denied = c.post(
            "/studio/organisations/org_nexora/versions/ver_nexora_v1/remediation/apply",
            json={"edges": [["tok_support", "tool_mock_db"]], "approved": False},
        )
        assert denied.status_code == 400

        # Apply approved remediation -> creates NEW immutable version (v1 untouched).
        applied = c.post(
            "/studio/organisations/org_nexora/versions/ver_nexora_v1/remediation/apply",
            json={"edges": [["tok_support", "tool_mock_db"]], "approved": True, "activate": True},
        )
        assert applied.status_code == 200
        ap = applied.json()
        v2_id = ap["after_version"]["graph_version_id"]
        assert v2_id != "ver_nexora_v1"
        assert ap["after_version"]["parent_version_id"] == "ver_nexora_v1"
        assert ap["after_version"]["canonical_graph_hash"] != ap["before_graph_hash"]

        # Running protected simulation on v2 now reports ACTUAL R1_NO_PERMISSION (not fabricated R2)!
        post_cut_cmp = c.post(
            "/studio/simulations/compare",
            json={
                "organisation_id": "org_nexora",
                "graph_version_id": v2_id,
                "scenario_id": "compromised_support_session",
            },
        ).json()
        assert post_cut_cmp["baseline_outcome"] == "DENY"
        assert post_cut_cmp["protected_outcome"] == "DENY"
        assert post_cut_cmp["protected_policy_rule"] == "R1_NO_PERMISSION"

        # Old v1 run still references v1 graph hash & still produces R2 on v1!
        v1_recheck = c.post(
            "/studio/simulations/protected",
            json={
                "organisation_id": "org_nexora",
                "graph_version_id": "ver_nexora_v1",
                "scenario_id": "compromised_support_session",
            },
        ).json()
        assert v1_recheck["policy_rule"] == "R2_TAINTED_CRITICAL_READ"

        # Demo reset restores Nexora active pointer to v1 while preserving other orgs & audit evidence.
        c.post("/studio/organisations", json={"name": "Keep Me", "initial_graph": _minimal_graph()})
        reset_res = c.post("/studio/demo/reset").json()
        assert reset_res["active_version_id"] == "ver_nexora_v1"
        assert reset_res["other_organisations_preserved"] is True
        assert reset_res["audit_evidence_preserved"] is True
        assert any(o["name"] == "Keep Me" for o in c.get("/studio/organisations").json())
        assert len(c.get("/studio/audit").json()) >= 4


def test_mock_resource_store_snapshot_isolation() -> None:
    base = build_initial_snapshot(["res_customer_db"])
    store_a = MockResourceStore(base)
    store_b = store_a.clone()
    initial_hash = store_a.state_hash()
    assert store_b.state_hash() == initial_hash
    store_a.read_resource("res_customer_db", actor="agent_support", mode="BASELINE")
    assert store_a.state_hash() != initial_hash
    assert store_b.state_hash() == initial_hash
    store_a.reset()
    assert store_a.state_hash() == initial_hash
