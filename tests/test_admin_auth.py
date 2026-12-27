"""Phase 1 tests: X-Admin-Token protection on admin, demo, audit, and all /studio routes."""

from __future__ import annotations

import secrets
from pathlib import Path
from typing import Any

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from backend.main import create_app

PROTECTED_ROUTES: list[tuple[str, str, dict[str, Any] | None]] = [
    # Core admin / audit routes
    ("POST", "/guard", {"on": False}),
    ("POST", "/reset", None),
    ("POST", "/graph/import", {"nodes": [], "edges": []}),
    ("POST", "/graph/sample", None),
    ("POST", "/revocations/apply", {"edges": [["tok_dev", "tool_env"]]}),
    ("GET", "/audit", None),
    # All /demo/* routes
    ("GET", "/demo/webhook_inbox", None),
    ("GET", "/demo/replies", None),
    ("POST", "/demo/run/attack", None),
    ("POST", "/demo/run/normal", None),
    ("POST", "/demo/drill/agent_support", None),
    ("POST", "/demo/drill/all", None),
    # All /studio/* routes
    ("GET", "/studio/organisations", None),
    ("POST", "/studio/organisations", {"name": "Blocked Org"}),
    ("GET", "/studio/organisations/org_nexora", None),
    ("POST", "/studio/organisations/org_nexora/metadata", {"name": "Tampered"}),
    ("POST", "/studio/organisations/org_nexora/delete", {"confirm": True}),
    ("POST", "/studio/validate", {"graph": {"nodes": [], "edges": []}}),
    (
        "POST",
        "/studio/organisations/org_nexora/versions",
        {"graph": {"nodes": [], "edges": []}},
    ),
    ("GET", "/studio/organisations/org_nexora/versions/ver_nexora_v1", None),
    ("POST", "/studio/organisations/org_nexora/activate/ver_nexora_v1", None),
    ("GET", "/studio/organisations/org_nexora/versions/ver_nexora_v1/analysis", None),
    (
        "POST",
        "/studio/organisations/org_nexora/versions/ver_nexora_v1/remediation/preview",
        {},
    ),
    (
        "POST",
        "/studio/organisations/org_nexora/versions/ver_nexora_v1/remediation/apply",
        {"edges": [["tok_support", "tool_mock_db"]], "approved": True},
    ),
    ("GET", "/studio/scenarios", None),
    (
        "POST",
        "/studio/simulations/baseline",
        {
            "organisation_id": "org_nexora",
            "graph_version_id": "ver_nexora_v1",
        },
    ),
    (
        "POST",
        "/studio/simulations/protected",
        {
            "organisation_id": "org_nexora",
            "graph_version_id": "ver_nexora_v1",
        },
    ),
    (
        "POST",
        "/studio/simulations/compare",
        {
            "organisation_id": "org_nexora",
            "graph_version_id": "ver_nexora_v1",
        },
    ),
    ("GET", "/studio/runs", None),
    ("GET", "/studio/comparisons", None),
    ("GET", "/studio/audit", None),
    ("POST", "/studio/demo/reset", None),
]


def _normalize_route_path(path: str) -> str:
    return (
        path.replace("{scenario}", "attack")
        .replace("{agent_id}", "agent_support")
        .replace("{org_id}", "org_nexora")
        .replace("{version_id}", "ver_nexora_v1")
    )


def _call_route(
    client: TestClient,
    method: str,
    path: str,
    body: dict[str, Any] | None,
    *,
    headers: dict[str, str] | None = None,
):
    if method == "GET":
        return client.get(path, headers=headers)
    if body is None:
        return client.post(path, headers=headers)
    return client.post(path, json=body, headers=headers)


def test_protected_route_list_covers_every_matching_app_route(tmp_path: Path) -> None:
    """Guard against new /demo/* or /studio/* routes escaping test coverage."""
    app = create_app(db_path=tmp_path / "cov.db")
    covered = {(method, path) for method, path, _ in PROTECTED_ROUTES}
    required_exact = {
        ("POST", "/guard"),
        ("POST", "/reset"),
        ("POST", "/graph/import"),
        ("POST", "/graph/sample"),
        ("POST", "/revocations/apply"),
        ("GET", "/audit"),
    }
    discovered: set[tuple[str, str]] = set()
    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        for method in route.methods:
            if method not in ("GET", "POST"):
                continue
            pair = (method, route.path)
            if (
                pair in required_exact
                or route.path.startswith("/demo/")
                or route.path.startswith("/studio/")
            ):
                discovered.add((method, _normalize_route_path(route.path)))
    missing = sorted(discovered - covered)
    assert not missing, f"Protected routes missing from test matrix: {missing}"


@pytest.mark.parametrize("method,path,body", PROTECTED_ROUTES)
def test_protected_routes_reject_missing_and_wrong_token(
    tmp_path: Path,
    method: str,
    path: str,
    body: dict[str, Any] | None,
) -> None:
    app = create_app(db_path=tmp_path / "auth.db")
    with TestClient(app) as client:
        no_tok = _call_route(client, method, path, body)
        assert no_tok.status_code in (401, 403), (
            f"{method} {path} without token returned {no_tok.status_code}: {no_tok.text}"
        )

        wrong_tok = _call_route(
            client,
            method,
            path,
            body,
            headers={"X-Admin-Token": "definitely-wrong-admin-token"},
        )
        assert wrong_tok.status_code in (401, 403), (
            f"{method} {path} with wrong token returned {wrong_tok.status_code}: {wrong_tok.text}"
        )

        allowed_origin_no_tok = _call_route(
            client,
            method,
            path,
            body,
            headers={"Origin": "http://localhost:5173"},
        )
        assert allowed_origin_no_tok.status_code in (401, 403), (
            f"{method} {path} with allowed Origin but no token returned {allowed_origin_no_tok.status_code}"
        )

        foreign_origin_valid_tok = _call_route(
            client,
            method,
            path,
            body,
            headers={
                "Origin": "https://evil.example",
                "X-Admin-Token": app.state.admin_token,
            },
        )
        assert foreign_origin_valid_tok.status_code == 403, (
            f"{method} {path} with foreign Origin and valid token returned "
            f"{foreign_origin_valid_tok.status_code}"
        )


def test_valid_admin_token_allows_protected_routes(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "valid.db")
    with TestClient(app) as client:
        hdrs = {
            "Origin": "http://localhost:5173",
            "X-Admin-Token": app.state.admin_token,
        }
        assert client.get("/audit", headers=hdrs).status_code == 200
        assert client.get("/demo/webhook_inbox", headers=hdrs).status_code == 200
        assert client.get("/demo/replies", headers=hdrs).status_code == 200
        assert client.post("/guard", json={"on": False}, headers=hdrs).json() == {
            "guard_on": False
        }
        assert client.post("/reset", headers=hdrs).status_code == 200
        assert client.get("/guard").json() == {"guard_on": True}
        assert client.get("/studio/organisations", headers=hdrs).status_code == 200
        assert client.post("/demo/run/normal", headers=hdrs).status_code == 200


def test_public_read_routes_do_not_require_admin_token(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "public.db")
    with TestClient(app) as client:
        for path in ("/graph", "/graph/source", "/overview", "/guard", "/remediation"):
            resp = client.get(path)
            assert resp.status_code == 200, f"GET {path} returned {resp.status_code}"


def test_admin_token_generation_env_override_and_fail_closed(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("AEGIS_ADMIN_TOKEN", raising=False)
    app_a = create_app(db_path=tmp_path / "a.db")
    app_b = create_app(db_path=tmp_path / "b.db")
    assert isinstance(app_a.state.admin_token, str)
    assert len(app_a.state.admin_token) >= 32
    assert app_a.state.admin_token != app_b.state.admin_token

    monkeypatch.setenv("AEGIS_ADMIN_TOKEN", "FAKE_TEST_ENV_ADMIN_TOKEN_12345")
    app_env = create_app(db_path=tmp_path / "env.db")
    assert app_env.state.admin_token == "FAKE_TEST_ENV_ADMIN_TOKEN_12345"

    monkeypatch.setenv("AEGIS_ADMIN_TOKEN", "   ")
    with pytest.raises(ValueError, match="AEGIS_ADMIN_TOKEN"):
        create_app(db_path=tmp_path / "empty.db")


def test_admin_token_uses_constant_time_compare(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[str, str]] = []
    real_compare = secrets.compare_digest

    def spy_compare(a: Any, b: Any) -> bool:
        calls.append((str(a), str(b)))
        return real_compare(a, b)

    monkeypatch.setattr(secrets, "compare_digest", spy_compare)
    app = create_app(db_path=tmp_path / "ct.db")
    with TestClient(app) as client:
        resp = client.get("/audit", headers={"X-Admin-Token": app.state.admin_token})
        assert resp.status_code == 200
    assert (app.state.admin_token, app.state.admin_token) in calls


def test_startup_prints_dashboard_link_with_fragment(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    app = create_app(db_path=tmp_path / "banner.db")
    with TestClient(app):
        pass
    out = capsys.readouterr().out
    assert f"http://localhost:5173/#admin_token={app.state.admin_token}" in out


def test_cors_allows_admin_token_header(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "cors.db")
    with TestClient(app) as client:
        resp = client.options(
            "/guard",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type, X-Admin-Token",
            },
        )
        assert resp.status_code == 200
        allow_headers = resp.headers.get("access-control-allow-headers", "").lower()
        assert "x-admin-token" in allow_headers
