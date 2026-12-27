"""FastAPI routes for Organisation Studio, Simulation Lab, and Judge Presentation."""

from __future__ import annotations

import json
from typing import Any, Callable

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict

from backend.graph_engine import GraphEngine
from backend.studio_store import validate_graph_structured


class CreateOrgRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    description: str = ""
    initial_graph: dict[str, Any] | None = None
    departments: list[dict[str, Any]] | None = None
    graph_label: str | None = None


class UpdateOrgMetadataRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    description: str | None = None
    departments: list[dict[str, Any]] | None = None


class DeleteOrgRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirm: bool = False


class SaveVersionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    graph: dict[str, Any]
    graph_label: str | None = None
    parent_version_id: str | None = None
    change_summary: str = "Saved graph version."


class ValidateStudioGraphRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    graph: dict[str, Any] | None = None
    raw_text: str | None = None


class RemediationPreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edges: list[list[str]] | None = None
    agent_id: str | None = None


class RemediationApplyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edges: list[list[str]]
    approved: bool = False
    activate: bool = True
    change_summary: str | None = None


class RunSimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organisation_id: str
    graph_version_id: str
    scenario_id: str = "compromised_support_session"
    agent_id: str | None = None
    taint_tool: str | None = None
    target_tool: str | None = None
    target_resource: str | None = None


def build_studio_router(
    *,
    verify_local_origin: Callable[..., None],
    require_admin: Callable[..., None],
    execute_proxy_fn: Callable[..., tuple[int, dict[str, Any]]],
) -> APIRouter:
    """Create the /studio API router wired to the shared app lock and proxy."""
    router = APIRouter(
        prefix="/studio",
        tags=["studio"],
        dependencies=[Depends(verify_local_origin), Depends(require_admin)],
    )

    @router.get("/organisations")
    def list_organisations(request: Request) -> list[dict[str, Any]]:
        return request.app.state.studio.list_organisations()

    @router.post("/organisations", dependencies=[Depends(verify_local_origin)])
    def create_organisation(
        body: CreateOrgRequest, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.create_organisation(
                name=body.name,
                description=body.description,
                initial_graph=body.initial_graph,
                departments=body.departments,
                graph_label=body.graph_label,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @router.get("/organisations/{org_id}")
    def get_organisation(org_id: str, request: Request) -> dict[str, Any]:
        try:
            return request.app.state.studio.get_organisation(org_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc

    @router.post(
        "/organisations/{org_id}/metadata",
        dependencies=[Depends(verify_local_origin)],
    )
    def update_organisation_metadata(
        org_id: str, body: UpdateOrgMetadataRequest, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.update_metadata(
                org_id,
                name=body.name,
                description=body.description,
                departments=body.departments,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @router.post(
        "/organisations/{org_id}/delete",
        dependencies=[Depends(verify_local_origin)],
    )
    def delete_organisation(
        org_id: str, body: DeleteOrgRequest, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.delete_organisation(
                org_id, confirm=body.confirm
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @router.post("/validate", dependencies=[Depends(verify_local_origin)])
    def validate_studio_graph(body: ValidateStudioGraphRequest) -> dict[str, Any]:
        return validate_graph_structured(body.graph, raw_text=body.raw_text)

    @router.post(
        "/organisations/{org_id}/versions",
        dependencies=[Depends(verify_local_origin)],
    )
    def save_version(
        org_id: str, body: SaveVersionRequest, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.save_version(
                org_id,
                graph_data=body.graph,
                graph_label=body.graph_label,
                parent_version_id=body.parent_version_id,
                change_summary=body.change_summary,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc
        except ValueError as exc:
            msg = str(exc)
            try:
                detail = json.loads(msg)
            except json.JSONDecodeError:
                detail = msg
            raise HTTPException(status_code=400, detail=detail) from exc

    @router.get("/organisations/{org_id}/versions/{version_id}")
    def get_version(
        org_id: str, version_id: str, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.get_version(org_id, version_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc

    @router.post(
        "/organisations/{org_id}/activate/{version_id}",
        dependencies=[Depends(verify_local_origin)],
    )
    def activate_version(
        org_id: str, version_id: str, request: Request
    ) -> dict[str, Any]:
        app_state = request.app.state
        try:
            ver = app_state.studio.mark_active_version(org_id, version_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        engine = GraphEngine.from_raw(ver["graph"])
        engine.imported = True
        with app_state.lock:
            app_state.graph_engine = engine
            app_state.guard.clear_sessions()
            app_state.tools.clear()
            app_state.guard.set_guard(True)
            app_state.graph_source = {
                "mode": "uploaded",
                "label": ver["graph_label"],
            }
        return {
            "activated": True,
            "organisation_id": org_id,
            "graph_version_id": version_id,
            "graph_label": ver["graph_label"],
            "canonical_graph_hash": ver["canonical_graph_hash"],
            "graph": engine.serialize(),
        }

    @router.get("/organisations/{org_id}/versions/{version_id}/analysis")
    def analyze_version(
        org_id: str, version_id: str, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.analyze_version(org_id, version_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc

    @router.get("/organisations/{org_id}/versions/{version_id}/simulation-options")
    def get_simulation_options(
        org_id: str, version_id: str, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.get_simulation_options(org_id, version_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc

    @router.post(
        "/organisations/{org_id}/versions/{version_id}/remediation/preview",
        dependencies=[Depends(verify_local_origin)],
    )
    def preview_remediation(
        org_id: str,
        version_id: str,
        body: RemediationPreviewRequest,
        request: Request,
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.preview_remediation(
                org_id,
                version_id,
                edges=body.edges,
                agent_id=body.agent_id,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @router.post(
        "/organisations/{org_id}/versions/{version_id}/remediation/apply",
        dependencies=[Depends(verify_local_origin)],
    )
    def apply_remediation(
        org_id: str,
        version_id: str,
        body: RemediationApplyRequest,
        request: Request,
    ) -> dict[str, Any]:
        app_state = request.app.state
        try:
            result = app_state.studio.apply_remediation(
                org_id,
                version_id,
                edges=body.edges,
                approved=body.approved,
                change_summary=body.change_summary,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        if body.activate:
            new_ver = result["after_version"]
            app_state.studio.mark_active_version(org_id, new_ver["graph_version_id"])
            engine = GraphEngine.from_raw(new_ver["graph"])
            engine.imported = True
            with app_state.lock:
                app_state.graph_engine = engine
                app_state.guard.clear_sessions()
                app_state.tools.clear()
                app_state.guard.set_guard(True)
                app_state.graph_source = {
                    "mode": "uploaded",
                    "label": new_ver["graph_label"],
                }
            result["activated"] = True
        else:
            result["activated"] = False
        return result

    @router.get("/scenarios")
    def list_scenarios(request: Request) -> dict[str, Any]:
        return request.app.state.studio.list_scenarios()

    @router.post(
        "/simulations/baseline",
        dependencies=[Depends(verify_local_origin)],
    )
    def run_baseline(
        body: RunSimulationRequest, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.run_baseline_simulation(
                org_id=body.organisation_id,
                version_id=body.graph_version_id,
                scenario_id=body.scenario_id,
                agent_id=body.agent_id,
                taint_tool=body.taint_tool,
                target_tool=body.target_tool,
                target_resource=body.target_resource,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc

    @router.post(
        "/simulations/protected",
        dependencies=[Depends(verify_local_origin)],
    )
    def run_protected(
        body: RunSimulationRequest, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.run_protected_simulation(
                app_state=request.app.state,
                execute_proxy_fn=execute_proxy_fn,
                org_id=body.organisation_id,
                version_id=body.graph_version_id,
                scenario_id=body.scenario_id,
                agent_id=body.agent_id,
                taint_tool=body.taint_tool,
                target_tool=body.target_tool,
                target_resource=body.target_resource,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc

    @router.post(
        "/simulations/compare",
        dependencies=[Depends(verify_local_origin)],
    )
    def run_comparison(
        body: RunSimulationRequest, request: Request
    ) -> dict[str, Any]:
        try:
            return request.app.state.studio.run_comparison(
                app_state=request.app.state,
                execute_proxy_fn=execute_proxy_fn,
                org_id=body.organisation_id,
                version_id=body.graph_version_id,
                scenario_id=body.scenario_id,
                agent_id=body.agent_id,
                taint_tool=body.taint_tool,
                target_tool=body.target_tool,
                target_resource=body.target_resource,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc

    @router.get("/runs")
    def list_runs(
        request: Request,
        organisation_id: str | None = Query(default=None),
    ) -> list[dict[str, Any]]:
        return request.app.state.studio.list_runs(org_id=organisation_id)

    @router.get("/comparisons")
    def list_comparisons(
        request: Request,
        organisation_id: str | None = Query(default=None),
    ) -> list[dict[str, Any]]:
        return request.app.state.studio.list_comparisons(org_id=organisation_id)

    @router.get("/audit")
    def list_simulation_audit(
        request: Request,
        organisation_id: str | None = Query(default=None),
        mode: str | None = Query(default=None),
        run_id: str | None = Query(default=None),
        comparison_id: str | None = Query(default=None),
    ) -> list[dict[str, Any]]:
        return request.app.state.sim_audit.list_events(
            organisation_id=organisation_id,
            mode=mode,
            run_id=run_id,
            comparison_id=comparison_id,
        )

    @router.post("/demo/reset", dependencies=[Depends(verify_local_origin)])
    def reset_demo(request: Request) -> dict[str, Any]:
        app_state = request.app.state
        res = app_state.studio.reset_demo_nexora()
        ver = app_state.studio.get_version("org_nexora", "ver_nexora_v1")
        engine = GraphEngine.from_raw(ver["graph"])
        engine.imported = True
        with app_state.lock:
            app_state.graph_engine = engine
            app_state.guard.clear_sessions()
            app_state.tools.clear()
            app_state.guard.set_guard(True)
            app_state.graph_source = {
                "mode": "uploaded",
                "label": ver["graph_label"],
            }
        return {**res, "graph_label": ver["graph_label"], "canonical_graph_hash": ver["canonical_graph_hash"]}

    return router
