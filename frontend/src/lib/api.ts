import type {
  AuditEntry,
  DrillResponse,
  DemoRunResponse,
  DemoScenario,
  ExtendedRegressionReport,
  GraphResponse,
  GraphSourceResponse,
  GraphValidateResponse,
  GuardResponse,
  NodeReachResponse,
  OrgDrillResponse,
  OverviewResponse,
  RemediationResponse,
  ReplyMessage,
  ReversePathsResponse,
  SimulateResponse,
  WebhookMessage,
} from "../types/api";

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ||
  "http://127.0.0.1:8000";

const DEFAULT_TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function extractErrorDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: unknown };
    if (typeof body.detail === "string") {
      return body.detail;
    }
    if (Array.isArray(body.detail)) {
      return body.detail
        .map((item) =>
          typeof item === "object" && item !== null && "msg" in item
            ? String((item as { msg: unknown }).msg)
            : JSON.stringify(item),
        )
        .join("; ");
    }
  } catch {
    // Non-JSON error response; fall through to HTTP status text.
  }
  return res.statusText || `HTTP ${res.status}`;
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (externalSignal?.aborted) {
      throw err;
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError(0, `Request timed out after ${timeoutMs / 1000}s`);
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const detail = await extractErrorDetail(res);
    throw new ApiError(res.status, detail);
  }
  return (await res.json()) as T;
}

export interface EndpointProbeResult {
  endpoint: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  error: string | null;
}

async function probe(endpoint: string): Promise<EndpointProbeResult> {
  const start = performance.now();
  try {
    const res = await fetchWithTimeout(`${API_BASE}${endpoint}`);
    const latencyMs = Math.round((performance.now() - start) * 10) / 10;
    if (!res.ok) {
      return {
        endpoint,
        ok: false,
        status: res.status,
        latencyMs,
        error: await extractErrorDetail(res),
      };
    }
    return { endpoint, ok: true, status: res.status, latencyMs, error: null };
  } catch (err) {
    return {
      endpoint,
      ok: false,
      status: err instanceof ApiError && err.status > 0 ? err.status : null,
      latencyMs: Math.round((performance.now() - start) * 10) / 10,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

/**
 * Frontend API client strictly following docs/API_CONTRACT.md.
 * Never holds an agent API key and never calls agent-only endpoints.
 */
export const api = {
  getGraph: () => request<GraphResponse>("/graph"),

  getGraphSource: () => request<GraphSourceResponse>("/graph/source"),

  validateGraph: (raw: unknown) =>
    request<GraphValidateResponse>("/graph/validate", {
      method: "POST",
      body: JSON.stringify(raw),
    }),

  importGraph: (graph: GraphResponse, sourceLabel?: string) =>
    request<GraphResponse>("/graph/import", {
      method: "POST",
      body: JSON.stringify({
        nodes: graph.nodes,
        edges: graph.edges,
        ...(sourceLabel ? { source_label: sourceLabel } : {}),
      }),
    }),

  restoreSample: () => request<GraphResponse>("/graph/sample", { method: "POST" }),

  drill: (agentId: string) =>
    request<DrillResponse>(`/demo/drill/${encodeURIComponent(agentId)}`, { method: "POST" }),

  drillAll: (maxAgents: number = 50) =>
    request<OrgDrillResponse>(`/demo/drill/all?max_agents=${encodeURIComponent(String(maxAgents))}`, {
      method: "POST",
    }),

  getOverview: () => request<OverviewResponse>("/overview"),

  getRemediation: () => request<RemediationResponse>("/remediation"),

  getNodeReach: (nodeId: string, signal?: AbortSignal) =>
    request<NodeReachResponse>(
      `/graph/reach/${encodeURIComponent(nodeId)}`,
      signal ? { signal } : undefined,
    ),

  getPathsTo: (nodeId: string, limit: number = 10) =>
    request<ReversePathsResponse>(
      `/graph/paths/to/${encodeURIComponent(nodeId)}?limit=${encodeURIComponent(String(limit))}`,
    ),

  getGuard: () => request<GuardResponse>("/guard"),

  setGuard: (on: boolean) =>
    request<GuardResponse>("/guard", {
      method: "POST",
      body: JSON.stringify({ on }),
    }),

  simulateCompromise: (nodeId: string) =>
    request<SimulateResponse>(
      `/simulate/compromise/${encodeURIComponent(nodeId)}`,
      { method: "POST" },
    ),

  applyRevocations: (edges: [string, string][]) =>
    request<GraphResponse>("/revocations/apply", {
      method: "POST",
      body: JSON.stringify({ edges }),
    }),

  reset: () =>
    request<GraphResponse>("/reset", {
      method: "POST",
    }),

  getAudit: () => request<AuditEntry[]>("/audit"),

  getWebhookInbox: () => request<WebhookMessage[]>("/demo/webhook_inbox"),

  getReplies: () => request<ReplyMessage[]>("/demo/replies"),

  getExtendedRegressionMetrics: () =>
    request<ExtendedRegressionReport>("/eval/nightfall"),

  runDemo: (scenario: DemoScenario) =>
    request<DemoRunResponse>(`/demo/run/${encodeURIComponent(scenario)}`, {
      method: "POST",
    }),

  probeReadEndpoints: () =>
    Promise.all([
      probe("/graph"),
      probe("/graph/source"),
      probe("/overview"),
      probe("/guard"),
      probe("/audit"),
      probe("/demo/webhook_inbox"),
      probe("/demo/replies"),
      probe("/eval/nightfall"),
    ]),
};

export { API_BASE };
