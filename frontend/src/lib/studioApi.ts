import { API_BASE, getAdminHeaders } from "./api";
import type {
  DepartmentMeta,
  GraphResponse,
  GraphVersionDetail,
  MockResourceCatalogItem,
  OrganisationDetail,
  OrganisationSummary,
  RemediationPreview,
  SimulationAuditEvent,
  SimulationComparison,
  SimulationOptions,
  SimulationRun,
  StudioAnalysis,
  StudioScenario,
  StudioValidationResult,
} from "../types/studio";

async function studioRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...getAdminHeaders(),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let detail = res.statusText || `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (body.detail && typeof body.detail === "object") {
        const obj = body.detail as { error?: string };
        detail = obj.error ?? JSON.stringify(body.detail);
      }
    } catch {
      // keep status text
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export const studioApi = {
  listOrgs: () => studioRequest<OrganisationSummary[]>("/studio/organisations"),

  getOrg: (orgId: string) =>
    studioRequest<OrganisationDetail>(`/studio/organisations/${encodeURIComponent(orgId)}`),

  createOrg: (payload: {
    name: string;
    description?: string;
    initial_graph?: GraphResponse;
    departments?: DepartmentMeta[];
    graph_label?: string;
  }) =>
    studioRequest<OrganisationDetail>("/studio/organisations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateMetadata: (
    orgId: string,
    payload: { name?: string; description?: string; departments?: DepartmentMeta[] },
  ) =>
    studioRequest<OrganisationDetail>(
      `/studio/organisations/${encodeURIComponent(orgId)}/metadata`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  deleteOrg: (orgId: string) =>
    studioRequest<{ deleted: boolean }>(
      `/studio/organisations/${encodeURIComponent(orgId)}/delete`,
      { method: "POST", body: JSON.stringify({ confirm: true }) },
    ),

  validate: (payload: { graph?: unknown; raw_text?: string }) =>
    studioRequest<StudioValidationResult>("/studio/validate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  saveVersion: (
    orgId: string,
    payload: {
      graph: GraphResponse;
      graph_label?: string;
      parent_version_id?: string | null;
      change_summary?: string;
    },
  ) =>
    studioRequest<GraphVersionDetail>(
      `/studio/organisations/${encodeURIComponent(orgId)}/versions`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  getVersion: (orgId: string, versionId: string) =>
    studioRequest<GraphVersionDetail>(
      `/studio/organisations/${encodeURIComponent(orgId)}/versions/${encodeURIComponent(versionId)}`,
    ),

  activateVersion: (orgId: string, versionId: string) =>
    studioRequest<{
      activated: boolean;
      organisation_id: string;
      graph_version_id: string;
      graph_label: string;
      canonical_graph_hash: string;
      graph: GraphResponse;
    }>(
      `/studio/organisations/${encodeURIComponent(orgId)}/activate/${encodeURIComponent(versionId)}`,
      { method: "POST" },
    ),

  analyzeVersion: (orgId: string, versionId: string) =>
    studioRequest<StudioAnalysis>(
      `/studio/organisations/${encodeURIComponent(orgId)}/versions/${encodeURIComponent(versionId)}/analysis`,
    ),

  getSimulationOptions: (orgId: string, versionId: string) =>
    studioRequest<SimulationOptions>(
      `/studio/organisations/${encodeURIComponent(orgId)}/versions/${encodeURIComponent(versionId)}/simulation-options`,
    ),

  previewRemediation: (
    orgId: string,
    versionId: string,
    payload: { edges?: [string, string][]; agent_id?: string },
  ) =>
    studioRequest<RemediationPreview>(
      `/studio/organisations/${encodeURIComponent(orgId)}/versions/${encodeURIComponent(versionId)}/remediation/preview`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  applyRemediation: (
    orgId: string,
    versionId: string,
    payload: {
      edges: [string, string][];
      approved: boolean;
      activate?: boolean;
      change_summary?: string;
    },
  ) =>
    studioRequest<{
      before_version_id: string;
      before_graph_hash: string;
      after_version: GraphVersionDetail;
      revoked_edges: [string, string][];
      remediation_run_id: string;
      activated: boolean;
    }>(
      `/studio/organisations/${encodeURIComponent(orgId)}/versions/${encodeURIComponent(versionId)}/remediation/apply`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listScenarios: () =>
    studioRequest<{
      scenarios: StudioScenario[];
      mock_resources: MockResourceCatalogItem[];
    }>("/studio/scenarios"),

  runBaseline: (payload: {
    organisation_id: string;
    graph_version_id: string;
    scenario_id: string;
    agent_id?: string;
    taint_tool?: string;
    target_tool?: string;
    target_resource?: string;
  }) =>
    studioRequest<SimulationRun>("/studio/simulations/baseline", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  runProtected: (payload: {
    organisation_id: string;
    graph_version_id: string;
    scenario_id: string;
    agent_id?: string;
    taint_tool?: string;
    target_tool?: string;
    target_resource?: string;
  }) =>
    studioRequest<SimulationRun>("/studio/simulations/protected", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  runComparison: (payload: {
    organisation_id: string;
    graph_version_id: string;
    scenario_id: string;
    agent_id?: string;
    taint_tool?: string;
    target_tool?: string;
    target_resource?: string;
  }) =>
    studioRequest<SimulationComparison>("/studio/simulations/compare", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listComparisons: (orgId?: string) =>
    studioRequest<SimulationComparison[]>(
      `/studio/comparisons${orgId ? `?organisation_id=${encodeURIComponent(orgId)}` : ""}`,
    ),

  listSimAudit: (params?: {
    organisation_id?: string;
    mode?: string;
    run_id?: string;
    comparison_id?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.organisation_id) qs.set("organisation_id", params.organisation_id);
    if (params?.mode) qs.set("mode", params.mode);
    if (params?.run_id) qs.set("run_id", params.run_id);
    if (params?.comparison_id) qs.set("comparison_id", params.comparison_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return studioRequest<SimulationAuditEvent[]>(`/studio/audit${suffix}`);
  },

  resetDemo: () =>
    studioRequest<{
      reset: boolean;
      organisation_id: string;
      active_version_id: string;
      graph_label: string;
      canonical_graph_hash: string;
    }>("/studio/demo/reset", { method: "POST" }),
};
