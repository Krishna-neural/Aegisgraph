import type {
  AuditEntry,
  CutImpactResponse,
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

const ADMIN_TOKEN_STORAGE_KEY = "aegis_admin_token";
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Capture #admin_token=... from the URL fragment into sessionStorage and strip
 * it from the address bar so it never stays in browser history or the bundle.
 * Returns true when an admin_token fragment was present.
 */
export function captureAdminTokenFromHash(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return false;
  const params = new URLSearchParams(hash.slice(1));
  if (!params.has("admin_token")) return false;
  const token = (params.get("admin_token") ?? "").trim();
  if (token) {
    try {
      window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token);
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }
  params.delete("admin_token");
  const remaining = params.toString();
  const nextUrl =
    window.location.pathname +
    window.location.search +
    (remaining ? `#${remaining}` : "");
  window.history.replaceState(null, "", nextUrl);
  return true;
}

captureAdminTokenFromHash();

export function getAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const token = window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export function setAdminToken(raw: string): boolean {
  if (typeof window === "undefined") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const match = trimmed.match(/[#?&]admin_token=([^&\s]+)/) ?? trimmed.match(/^admin_token=([^&\s]+)/);
  let extracted = (match ? match[1] : trimmed).trim();
  try {
    extracted = decodeURIComponent(extracted);
  } catch {
    // Keep raw token if it is not URL-encoded.
  }
  if (!extracted) return false;
  try {
    window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, extracted);
    return true;
  } catch {
    return false;
  }
}

export function getAdminHeaders(): Record<string, string> {
  const token = getAdminToken();
  return token ? { "X-Admin-Token": token } : {};
}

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

async function request<T>(
  path: string,
  init?: RequestInit,
  options?: { admin?: boolean },
): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(options?.admin ? getAdminHeaders() : {}),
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

async function probe(
  endpoint: string,
  options?: { admin?: boolean },
): Promise<EndpointProbeResult> {
  const start = performance.now();
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}${endpoint}`,
      options?.admin ? { headers: getAdminHeaders() } : undefined,
    );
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
    request<GraphResponse>(
      "/graph/import",
      {
        method: "POST",
        body: JSON.stringify({
          nodes: graph.nodes,
          edges: graph.edges,
          ...(sourceLabel ? { source_label: sourceLabel } : {}),
        }),
      },
      { admin: true },
    ),

  restoreSample: () =>
    request<GraphResponse>("/graph/sample", { method: "POST" }, { admin: true }),

  drill: (agentId: string) =>
    request<DrillResponse>(
      `/demo/drill/${encodeURIComponent(agentId)}`,
      { method: "POST" },
      { admin: true },
    ),

  drillAll: (maxAgents: number = 50) =>
    request<OrgDrillResponse>(
      `/demo/drill/all?max_agents=${encodeURIComponent(String(maxAgents))}`,
      { method: "POST" },
      { admin: true },
    ),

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
    request<GuardResponse>(
      "/guard",
      {
        method: "POST",
        body: JSON.stringify({ on }),
      },
      { admin: true },
    ),

  simulateCompromise: (nodeId: string) =>
    request<SimulateResponse>(
      `/simulate/compromise/${encodeURIComponent(nodeId)}`,
      { method: "POST" },
    ),

  previewRevocations: (edges: [string, string][]) =>
    request<CutImpactResponse>("/revocations/preview", {
      method: "POST",
      body: JSON.stringify({ edges }),
    }),

  applyRevocations: (edges: [string, string][]) =>
    request<GraphResponse>(
      "/revocations/apply",
      {
        method: "POST",
        body: JSON.stringify({ edges }),
      },
      { admin: true },
    ),

  reset: () =>
    request<GraphResponse>(
      "/reset",
      {
        method: "POST",
      },
      { admin: true },
    ),

  getAudit: () => request<AuditEntry[]>("/audit", undefined, { admin: true }),

  getWebhookInbox: () =>
    request<WebhookMessage[]>("/demo/webhook_inbox", undefined, { admin: true }),

  getReplies: () =>
    request<ReplyMessage[]>("/demo/replies", undefined, { admin: true }),

  getExtendedRegressionMetrics: () =>
    request<ExtendedRegressionReport>("/eval/nightfall"),

  runDemo: (scenario: DemoScenario) =>
    request<DemoRunResponse>(
      `/demo/run/${encodeURIComponent(scenario)}`,
      {
        method: "POST",
      },
      { admin: true },
    ),

  probeReadEndpoints: () =>
    Promise.all([
      probe("/graph"),
      probe("/graph/source"),
      probe("/overview"),
      probe("/guard"),
      probe("/audit", { admin: true }),
      probe("/demo/webhook_inbox", { admin: true }),
      probe("/demo/replies", { admin: true }),
      probe("/eval/nightfall"),
    ]),
};

export { API_BASE };
