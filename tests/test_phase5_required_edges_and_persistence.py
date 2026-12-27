"""Phase 5 tests: required edges, full cut-impact preview, and SQLite Studio persistence."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.graph_engine import build_graph, compute_graph_hash
from backend.main import create_app


def _make_client(tmp_path: Path, db_name: str = "phase5.db") -> tuple[TestClient, Any]:
    app = create_app(db_path=tmp_path / db_name)
    client = TestClient(app)
    client.headers["X-Admin-Token"] = app.state.admin_token
    return client, app


def _alt_cut_graph() -> dict[str, Any]:
    """Graph where a single required edge sits closest to the secret, while a revocable
    non-required edge exists upstream, so the recommended cut must pick the upstream edge."""
    return {
        "nodes": [
            {"id": "user_ops", "label": "Ops Lead", "type": "user"},
            {"id": "dev_ops", "label": "Ops Laptop", "type": "device"},
            {"id": "agent_ops", "label": "Ops Bot", "type": "agent"},
            {"id": "tok_ops", "label": "Ops Token", "type": "token"},
            {
                "id": "tool_db",
                "label": "DB Tool",
                "type": "tool",
                "untrusted_input": False,
                "external": False,
                "private_data": False,
            },
            {
                "id": "tool_helper",
                "label": "Helper Tool",
                "type": "tool",
                "untrusted_input": False,
                "external": False,
                "private_data": False,
            },
            {
                "id": "sec_prod",
                "label": "Prod Secret",
                "type": "secret",
                "sensitivity": "critical",
            },
            {
                "id": "sec_stage",
                "label": "Stage Secret",
                "type": "secret",
                "sensitivity": "medium",
            },
        ],
        "edges": [
            {"source": "user_ops", "target": "dev_ops", "revocable": False},
            {"source": "dev_ops", "target": "agent_ops", "revocable": False},
            {"source": "agent_ops", "target": "tok_ops", "revocable": True},
            {
                "source": "tok_ops",
                "target": "tool_db",
                "revocable": True,
                "required": True,
            },
            {"source": "tok_ops", "target": "tool_helper", "revocable": True},
            {"source": "tool_db", "target": "sec_prod", "revocable": False},
            {"source": "tool_db", "target": "sec_stage", "revocable": False},
        ],
    }


def _only_required_graph() -> dict[str, Any]:
    """Graph where the sole revocable edge on the path to sec_crit is required=true."""
    return {
        "nodes": [
            {"id": "founder", "label": "Founder", "type": "user"},
            {"id": "agent_core", "label": "Core Agent", "type": "agent"},
            {"id": "tok_founder", "label": "Founder Token", "type": "token"},
            {
                "id": "tool_vault",
                "label": "Vault",
                "type": "tool",
                "untrusted_input": False,
                "external": False,
                "private_data": False,
            },
            {
                "id": "sec_crit",
                "label": "Payroll Key",
                "type": "secret",
                "sensitivity": "critical",
            },
        ],
        "edges": [
            {"source": "founder", "target": "agent_core", "revocable": False},
            {
                "source": "agent_core",
                "target": "tok_founder",
                "revocable": True,
                "required": True,
            },
            {"source": "tok_founder", "target": "tool_vault", "revocable": False},
            {"source": "tool_vault", "target": "sec_crit", "revocable": False},
        ],
    }


def test_required_edge_validation_serialization_and_hash_sensitivity() -> None:
    bad = {
        "nodes": [
            {"id": "a", "type": "agent"},
            {"id": "b", "type": "token"},
        ],
        "edges": [{"source": "a", "target": "b", "required": "yes"}],
    }
    with pytest.raises(ValueError, match="required"):
        build_graph(bad)

    g_normal = build_graph(
        {
            "nodes": [
                {"id": "a", "type": "agent"},
                {"id": "b", "type": "token"},
            ],
            "edges": [{"source": "a", "target": "b", "revocable": True}],
        }
    )
    g_req = build_graph(
        {
            "nodes": [
                {"id": "a", "type": "agent"},
                {"id": "b", "type": "token"},
            ],
            "edges": [
                {"source": "a", "target": "b", "revocable": True, "required": True}
            ],
        }
    )
    assert compute_graph_hash(g_normal) != compute_graph_hash(g_req)
    assert g_req.edges["a", "b"]["required"] is True


def test_required_edge_never_recommended_and_blocking_path_named(
    tmp_path: Path,
) -> None:
    client, _ = _make_client(tmp_path)
    with client:
        # 1. Alternative non-required edge exists -> recommended cut avoids required edge.
        alt = _alt_cut_graph()
        assert client.post("/graph/import", json=alt).status_code == 200

        ov = client.get("/overview").json()
        assert ov["revocations"] == [["agent_ops", "tok_ops"]]
        assert ["tok_ops", "tool_db"] not in ov["revocations"]

        sim = client.post("/simulate/compromise/agent_ops").json()
        assert sim["revocations"] == [["agent_ops", "tok_ops"]]
        assert ["tok_ops", "tool_db"] not in sim["revocations"]

        # Studio analysis & remediation preview match the exact same rule.
        created = client.post(
            "/studio/organisations",
            json={"name": "Alt Cut Org", "initial_graph": alt},
        ).json()
        org_id = created["organisation_id"]
        ver_id = created["active_version_id"]
        st_an = client.get(
            f"/studio/organisations/{org_id}/versions/{ver_id}/analysis"
        ).json()
        assert st_an["min_cut_edges"] == [["agent_ops", "tok_ops"]]
        st_pv = client.post(
            f"/studio/organisations/{org_id}/versions/{ver_id}/remediation/preview",
            json={},
        ).json()
        assert st_pv["proposed_edges"] == [["agent_ops", "tok_ops"]]

        # 2. Only required edge exists -> NO cut recommended, blocking path explicitly named!
        req_only = _only_required_graph()
        assert client.post("/graph/import", json=req_only).status_code == 200

        ov2 = client.get("/overview").json()
        assert ov2["revocations"] == []
        assert ov2["message"] is not None
        assert "sec_crit" in ov2["message"]
        assert "tok_founder -> tool_vault -> sec_crit" in ov2["message"]

        sim2 = client.post("/simulate/compromise/founder").json()
        assert sim2["revocations"] == []
        assert sim2["message"] is not None
        assert (
            "founder -> agent_core -> tok_founder -> tool_vault -> sec_crit"
            in sim2["message"]
        )

        created2 = client.post(
            "/studio/organisations",
            json={"name": "Founder Org", "initial_graph": req_only},
        ).json()
        st_an2 = client.get(
            f"/studio/organisations/{created2['organisation_id']}/versions/{created2['active_version_id']}/analysis"
        ).json()
        assert st_an2["min_cut_edges"] == []
        assert st_an2["message"] is not None
        assert "tok_founder -> tool_vault -> sec_crit" in st_an2["message"]
        assert len(st_an2["unfixable_paths"]) == 1
        assert "required" in st_an2["unfixable_paths"][0]["reason"].lower()


def test_revocations_preview_full_impact_and_manual_required_warning(
    tmp_path: Path,
) -> None:
    client, _ = _make_client(tmp_path)
    with client:
        alt = _alt_cut_graph()
        assert client.post("/graph/import", json=alt).status_code == 200

        # Previewing the recommended cut lists EVERY node losing access to any tool or secret.
        pv_resp = client.post(
            "/revocations/preview",
            json={"edges": [["agent_ops", "tok_ops"]]},
        )
        assert pv_resp.status_code == 200
        pv = pv_resp.json()
        assert pv["required_edges"] == []
        assert pv["required_warnings"] == []
        affected = {row["node"]: row for row in pv["affected_nodes"]}
        assert set(affected.keys()) == {"user_ops", "dev_ops", "agent_ops"}
        for nid in ("user_ops", "dev_ops", "agent_ops"):
            assert affected[nid]["loses"] == [
                "sec_prod",
                "sec_stage",
                "tool_db",
                "tool_helper",
            ]

        # Previewing manual revocation of a REQUIRED edge emits an explicit warning.
        pv_req = client.post(
            "/revocations/preview",
            json={"edges": [["tok_ops", "tool_db"]]},
        ).json()
        assert pv_req["required_edges"] == [["tok_ops", "tool_db"]]
        assert len(pv_req["required_warnings"]) == 1
        assert "required" in pv_req["required_warnings"][0].lower()
        assert "tok_ops" in pv_req["required_warnings"][0]
        assert "tool_db" in pv_req["required_warnings"][0]
        assert "tok_ops" in {row["node"] for row in pv_req["affected_nodes"]}

        # Studio remediation preview also includes impact and required warning.
        created = client.post(
            "/studio/organisations",
            json={"name": "Preview Org", "initial_graph": alt},
        ).json()
        st_pv = client.post(
            f"/studio/organisations/{created['organisation_id']}/versions/{created['active_version_id']}/remediation/preview",
            json={"edges": [["tok_ops", "tool_db"]]},
        ).json()
        assert st_pv["impact"]["required_edges"] == [["tok_ops", "tool_db"]]
        assert len(st_pv["impact"]["required_warnings"]) == 1
        assert "user_ops" in {row["node"] for row in st_pv["impact"]["affected_nodes"]}

        # Manual revocation of a revocable required edge is still permitted after warning.
        applied = client.post(
            "/revocations/apply",
            json={"edges": [["tok_ops", "tool_db"]]},
        )
        assert applied.status_code == 200
        assert not any(
            e["source"] == "tok_ops" and e["target"] == "tool_db"
            for e in applied.json()["edges"]
        )


def test_studio_persists_orgs_versions_last_activated_and_deletions_across_restart(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "persist.db"

    app1 = create_app(db_path=db_path)
    with TestClient(app1) as c1:
        c1.headers["X-Admin-Token"] = app1.state.admin_token
        created = c1.post(
            "/studio/organisations",
            json={
                "name": "Persist Corp",
                "description": "Survives restart",
                "initial_graph": _alt_cut_graph(),
            },
        ).json()
        org_id = created["organisation_id"]
        v1_id = created["active_version_id"]

        # Save v2 and activate it.
        g2 = _only_required_graph()
        v2 = c1.post(
            f"/studio/organisations/{org_id}/versions",
            json={"graph": g2, "change_summary": "Switch to founder graph"},
        ).json()
        v2_id = v2["graph_version_id"]
        v2_hash = v2["canonical_graph_hash"]
        act = c1.post(f"/studio/organisations/{org_id}/activate/{v2_id}")
        assert act.status_code == 200
        assert act.json()["canonical_graph_hash"] == v2_hash

        # Create a second org and delete it; also delete org_nexora.
        gone = c1.post(
            "/studio/organisations",
            json={"name": "Delete Me Corp", "initial_graph": _alt_cut_graph()},
        ).json()
        gone_id = gone["organisation_id"]
        assert (
            c1.post(
                f"/studio/organisations/{gone_id}/delete", json={"confirm": True}
            ).status_code
            == 200
        )
        assert (
            c1.post(
                "/studio/organisations/org_nexora/delete", json={"confirm": True}
            ).status_code
            == 200
        )

    # Restart against the exact same SQLite database file.
    app2 = create_app(db_path=db_path)
    with TestClient(app2) as c2:
        c2.headers["X-Admin-Token"] = app2.state.admin_token
        orgs = c2.get("/studio/organisations").json()
        org_ids = [o["organisation_id"] for o in orgs]
        assert org_ids == [org_id]
        assert gone_id not in org_ids
        assert "org_nexora" not in org_ids

        detail = c2.get(f"/studio/organisations/{org_id}").json()
        assert detail["active_version_id"] == v2_id
        assert [v["graph_version_id"] for v in detail["versions"]] == [v1_id, v2_id]

        # Active live graph after restart MUST be the last activated version (v2)!
        assert c2.get("/graph/source").json()["mode"] == "uploaded"
        live_nodes = {n["id"] for n in c2.get("/graph").json()["nodes"]}
        assert "founder" in live_nodes
        assert "sec_crit" in live_nodes

        # Deleting the last-activated org and restarting falls back to sample_org.json.
        assert (
            c2.post(
                f"/studio/organisations/{org_id}/delete", json={"confirm": True}
            ).status_code
            == 200
        )

    app3 = create_app(db_path=db_path)
    with TestClient(app3) as c3:
        c3.headers["X-Admin-Token"] = app3.state.admin_token
        assert c3.get("/studio/organisations").json() == []
        assert c3.get("/graph/source").json() == {
            "mode": "default",
            "label": "sample_org.json",
        }


def test_old_database_without_studio_tables_migrates_cleanly(tmp_path: Path) -> None:
    db_path = tmp_path / "legacy_old.db"
    conn = sqlite3.connect(str(db_path))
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
            "old-sess",
            "agent_support",
            "tool_ticket",
            None,
            None,
            1,
            "ALLOW",
            1,
            0.05,
            "",
        ),
    )
    conn.commit()
    conn.close()

    app = create_app(db_path=db_path)
    with TestClient(app) as c:
        c.headers["X-Admin-Token"] = app.state.admin_token
        # Old audit row preserved; Nexora seeded once cleanly.
        assert len(c.get("/audit").json()) == 1
        assert c.get("/audit").json()[0]["session_id"] == "old-sess"
        orgs = c.get("/studio/organisations").json()
        assert len(orgs) == 1
        assert orgs[0]["organisation_id"] == "org_nexora"


def test_damaged_studio_rows_recover_without_crashing_or_activating_corrupt_graph(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "damaged.db"
    app1 = create_app(db_path=db_path)
    with TestClient(app1) as c1:
        c1.headers["X-Admin-Token"] = app1.state.admin_token
        created = c1.post(
            "/studio/organisations",
            json={"name": "Good Org", "initial_graph": _alt_cut_graph()},
        ).json()
        good_org = created["organisation_id"]
        good_ver = created["active_version_id"]
        c1.post(f"/studio/organisations/{good_org}/activate/{good_ver}")

    # Deliberately corrupt stored JSON, hash, and last_activated metadata.
    conn = sqlite3.connect(str(db_path))
    conn.execute(
        "UPDATE studio_versions SET graph_json = ? WHERE graph_version_id = ?",
        ("{not-valid-json", good_ver),
    )
    conn.execute(
        "INSERT OR REPLACE INTO studio_organisations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            "org_corrupt",
            "Corrupt Org",
            "broken",
            "2026-01-01T00:00:00+00:00",
            "2026-01-01T00:00:00+00:00",
            None,
            "{bad-depts",
            "{bad-versions",
            0,
        ),
    )
    conn.execute(
        "INSERT OR REPLACE INTO studio_meta (key, value) VALUES (?, ?)",
        ("last_activated", "{corrupt-pointer"),
    )
    conn.commit()
    conn.close()

    # Restart MUST succeed cleanly, skip corrupt data, record warnings, and fall back to sample_org.json.
    app2 = create_app(db_path=db_path)
    with TestClient(app2) as c2:
        c2.headers["X-Admin-Token"] = app2.state.admin_token
        assert len(app2.state.studio.load_warnings) >= 1
        assert c2.get("/graph/source").json() == {
            "mode": "default",
            "label": "sample_org.json",
        }
        # Nexora stays intact and usable.
        assert c2.get("/studio/organisations/org_nexora").status_code == 200


def test_org_wide_cut_filters_protected_paths_per_source_and_target(
    tmp_path: Path,
) -> None:
    """founder -> token_f -> db (both required), intern -> token_shared -> db (both revocable),
    db is critical. Org-wide cut must revoke intern's access, keep founder's intact, and
    still report db as reachable by founder through required access across Overview,
    remediation report, and Studio."""
    graph = {
        "nodes": [
            {"id": "founder", "label": "Founder", "type": "user"},
            {"id": "intern", "label": "Intern", "type": "user"},
            {"id": "token_f", "label": "Founder Token", "type": "token"},
            {"id": "token_shared", "label": "Shared Token", "type": "token"},
            {"id": "db", "label": "Critical DB", "type": "secret", "sensitivity": "critical"},
        ],
        "edges": [
            {"source": "founder", "target": "token_f", "revocable": True, "required": True},
            {"source": "token_f", "target": "db", "revocable": True, "required": True},
            {"source": "intern", "target": "token_shared", "revocable": True},
            {"source": "token_shared", "target": "db", "revocable": True},
        ],
    }

    client, _ = _make_client(tmp_path)
    with client:
        assert client.post("/graph/import", json=graph).status_code == 200

        # 1. Overview
        ov = client.get("/overview").json()
        assert ov["critical"] == ["db"]
        assert ov["revocations"] == [["intern", "token_shared"]]
        assert ["founder", "token_f"] not in ov["revocations"]
        assert ["token_f", "db"] not in ov["revocations"]
        assert ov["message"] is not None
        assert "db" in ov["message"]
        assert "founder" in ov["message"]
        assert "founder -> token_f -> db" in ov["message"]

        # 2. Remediation report
        rem = client.get("/remediation").json()
        assert [m["edge"] for m in rem["min_cut_recommendations"]] == [
            ["intern", "token_shared"]
        ]
        assert rem["reachable_critical_resources"] == ["db"]
        assert rem["message"] is not None
        assert "founder -> token_f -> db" in rem["message"]

        # 3. Studio analysis & remediation preview
        org = client.post(
            "/studio/organisations",
            json={"name": "Founder Intern Org", "initial_graph": graph},
        ).json()
        org_id = org["organisation_id"]
        ver_id = org["active_version_id"]
        st_an = client.get(
            f"/studio/organisations/{org_id}/versions/{ver_id}/analysis"
        ).json()
        assert st_an["min_cut_edges"] == [["intern", "token_shared"]]
        assert st_an["reachable_critical_resources"] == ["db"]
        assert st_an["message"] is not None
        assert "founder -> token_f -> db" in st_an["message"]

        st_pv = client.post(
            f"/studio/organisations/{org_id}/versions/{ver_id}/remediation/preview",
            json={},
        ).json()
        assert st_pv["proposed_edges"] == [["intern", "token_shared"]]

        # 4. Applying recommended cut disconnects intern while keeping founder -> db.
        assert (
            client.post("/revocations/apply", json={"edges": ov["revocations"]}).status_code
            == 200
        )
        after = client.get("/overview").json()
        assert after["critical"] == ["db"]
        assert after["revocations"] == []
        assert after["message"] is not None
        assert "founder -> token_f -> db" in after["message"]
        assert client.post("/simulate/compromise/intern").json()["critical"] == []
        assert client.post("/simulate/compromise/founder").json()["critical"] == ["db"]


def test_org_wide_cut_handles_same_source_protected_on_one_target_cuttable_on_another(
    tmp_path: Path,
) -> None:
    """founder has a required path to db1 and a revocable path to db2 -> db2 is still cut."""
    graph = {
        "nodes": [
            {"id": "founder", "label": "Founder", "type": "user"},
            {"id": "tok_req", "label": "Req Token", "type": "token"},
            {"id": "tok_opt", "label": "Opt Token", "type": "token"},
            {"id": "db1", "label": "DB 1", "type": "secret", "sensitivity": "critical"},
            {"id": "db2", "label": "DB 2", "type": "secret", "sensitivity": "critical"},
        ],
        "edges": [
            {"source": "founder", "target": "tok_req", "revocable": True, "required": True},
            {"source": "tok_req", "target": "db1", "revocable": True, "required": True},
            {"source": "founder", "target": "tok_opt", "revocable": True},
            {"source": "tok_opt", "target": "db2", "revocable": True},
        ],
    }
    client, _ = _make_client(tmp_path)
    with client:
        assert client.post("/graph/import", json=graph).status_code == 200
        ov = client.get("/overview").json()
        assert ov["critical"] == ["db1", "db2"]
        assert ov["revocations"] == [["founder", "tok_opt"]]
        assert ov["message"] is not None
        assert "founder -> tok_req -> db1" in ov["message"]
