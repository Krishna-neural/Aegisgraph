import type { GraphEdge, GraphNode, GraphResponse, NodeType } from "../types/api";

export const VALID_NODE_TYPES: readonly NodeType[] = [
  "user",
  "device",
  "agent",
  "token",
  "tool",
  "secret",
];

const VALID_NODE_TYPE_SET = new Set<string>(VALID_NODE_TYPES);

/**
 * Unified type aliases accepted from BlastMap/Lovable, IAM, cloud, or external
 * JSON exports and normalized cleanly into AegisGraph's canonical NodeType schema.
 */
const NODE_TYPE_ALIASES: Record<string, NodeType> = {
  user: "user",
  person: "user",
  human: "user",
  identity: "user",
  principal: "user",
  member: "user",
  account: "user",
  employee: "user",
  device: "device",
  laptop: "device",
  workstation: "device",
  host: "device",
  endpoint: "device",
  machine: "device",
  server: "device",
  agent: "agent",
  bot: "agent",
  ai: "agent",
  assistant: "agent",
  llm: "agent",
  copilot: "agent",
  service_account: "agent",
  workload: "agent",
  token: "token",
  key: "token",
  credential: "token",
  cred: "token",
  role: "token",
  permission: "token",
  scope: "token",
  policy: "token",
  api_key: "token",
  tool: "tool",
  api: "tool",
  service: "tool",
  connector: "tool",
  integration: "tool",
  mcp: "tool",
  action: "tool",
  function: "tool",
  plugin: "tool",
  secret: "secret",
  asset: "secret",
  resource: "secret",
  data: "secret",
  database: "secret",
  db: "secret",
  vault: "secret",
  bucket: "secret",
  table: "secret",
  store: "secret",
};

const CATEGORY_KEYS: Record<string, NodeType> = {
  users: "user",
  people: "user",
  identities: "user",
  principals: "user",
  devices: "device",
  endpoints: "device",
  hosts: "device",
  laptops: "device",
  agents: "agent",
  bots: "agent",
  assistants: "agent",
  tokens: "token",
  roles: "token",
  keys: "token",
  credentials: "token",
  tools: "tool",
  apis: "tool",
  services: "tool",
  connectors: "tool",
  integrations: "tool",
  secrets: "secret",
  resources: "secret",
  assets: "secret",
  databases: "secret",
  dbs: "secret",
  vaults: "secret",
};

const INLINE_REL_KEYS: { key: string; targetType: NodeType }[] = [
  { key: "users", targetType: "user" },
  { key: "tokens", targetType: "token" },
  { key: "roles", targetType: "token" },
  { key: "credentials", targetType: "token" },
  { key: "tools", targetType: "tool" },
  { key: "apis", targetType: "tool" },
  { key: "connectors", targetType: "tool" },
  { key: "secrets", targetType: "secret" },
  { key: "resources", targetType: "secret" },
  { key: "assets", targetType: "secret" },
  { key: "permissions", targetType: "tool" },
  { key: "can_access", targetType: "secret" },
  { key: "canAccess", targetType: "secret" },
  { key: "access", targetType: "secret" },
  { key: "targets", targetType: "secret" },
];

const EDGE_ARRAY_KEYS = [
  "edges",
  "links",
  "connections",
  "relationships",
  "relations",
  "permissions",
  "grants",
  "access",
];

const WRAPPER_KEYS = [
  "graph",
  "data",
  "org",
  "organization",
  "topology",
  "blast_radius",
  "blastRadius",
  "payload",
  "result",
  "model",
];

export type DetectedSourceFormat =
  | "aegisgraph"
  | "adapted"
  | "scenarios"
  | "entities"
  | "edge_list"
  | "invalid";

export interface AdaptGraphResult {
  ok: boolean;
  graph: GraphResponse | null;
  errors: string[];
  warnings: string[];
  backendCompatible: boolean;
  sourceFormat: DetectedSourceFormat;
  detectedLabel: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function toIdString(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function lookupTypeAlias(raw: string): NodeType | undefined {
  const key = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(NODE_TYPE_ALIASES, key)
    ? NODE_TYPE_ALIASES[key]
    : undefined;
}

function inferTypeFromId(id: string, fallback: NodeType = "tool"): NodeType {
  const lower = id.toLowerCase();
  if (/^(agent|bot|ai|assistant|llm|copilot)[_-]/.test(lower)) return "agent";
  if (/^(user|usr|person|member|owner|alice|bob)[_-]/.test(lower)) return "user";
  if (/^(dev|device|laptop|host|endpoint|ws|mac|pc)[_-]/.test(lower)) return "device";
  if (/^(tok|token|role|cred|oauth|iam|perm)[_-]/.test(lower)) return "token";
  if (/^(tool|api|svc|service|mcp|fn|func|connector|plugin)[_-]/.test(lower)) return "tool";
  if (/^(res|sec|secret|db|database|vault|bucket|key|asset|data)[_-]/.test(lower)) {
    return "secret";
  }
  if (/(prod|db|secret|key|vault|password|cred|bucket)/.test(lower)) return "secret";
  if (/(webhook|ticket|reply|mail|email|slack|repo|env|deploy)/.test(lower)) return "tool";
  if (/(token|role|scope)/.test(lower)) return "token";
  if (/(agent|bot)/.test(lower)) return "agent";
  return fallback;
}

function inferSensitivity(id: string, label?: string): string {
  const hay = `${id} ${label ?? ""}`.toLowerCase();
  if (/(staging|stage|dev|test|sandbox|mock|nonprod|preview)/.test(hay)) return "medium";
  if (/(prod|critical|cloud|deploy|key|secret|db|database|cred|pass|admin|root|auth|vault)/.test(hay)) {
    return "critical";
  }
  return "medium";
}

function isLikelyUntrustedTool(id: string): boolean {
  return /(ticket|mail|email|inbox|issue|comment|pr|chat|message|web|fetch|browse|search|doc|pdf)/.test(
    id.toLowerCase(),
  );
}

function isLikelyExternalTool(id: string): boolean {
  return /(webhook|reply|email|mail|slack|teams|discord|sms|notify|send|post|export|http|external)/.test(
    id.toLowerCase(),
  );
}

function humanizeId(id: string): string {
  return id
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim() || id;
}

/**
 * Strip any extra UI fields and produce a deterministic canonical GraphResponse
 * matching backend/graph_engine.py's serialize_graph() format.
 */
export function toBackendGraphPayload(graph: GraphResponse): GraphResponse {
  const nodes: GraphNode[] = [...graph.nodes]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((node) => {
      const normalized: GraphNode = {
        id: node.id,
        label: node.label,
        type: node.type,
      };
      if (node.sensitivity !== undefined) normalized.sensitivity = node.sensitivity;
      if (node.untrusted_input !== undefined) normalized.untrusted_input = node.untrusted_input;
      if (node.external !== undefined) normalized.external = node.external;
      if (node.allow !== undefined) normalized.allow = [...node.allow];
      return normalized;
    });

  const edges: GraphEdge[] = [...graph.edges]
    .sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target))
    .map((edge) => ({
      source: edge.source,
      target: edge.target,
      revocable: Boolean(edge.revocable),
    }));

  return { nodes, edges };
}

/**
 * Validate a GraphResponse strictly against the backend/graph_engine.py
 * build_graph() contract so imported/edited graphs stay compatible with
 * backend and guard endpoints.
 */
export function validateBackendCompatibility(graph: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(graph)) {
    return ["Graph JSON must be an object with 'nodes' and 'edges' lists."];
  }
  if (!Array.isArray(graph.nodes)) {
    errors.push("'nodes' must be a list.");
  }
  if (!Array.isArray(graph.edges)) {
    errors.push("'edges' must be a list.");
  }
  if (errors.length > 0) return errors;

  const nodeIds = new Set<string>();
  (graph.nodes as unknown[]).forEach((rawNode, idx) => {
    const ctx = `node[${idx}]`;
    if (!isRecord(rawNode)) {
      errors.push(`${ctx} must be an object.`);
      return;
    }
    if (!isNonEmptyString(rawNode.id)) {
      errors.push(`${ctx}: 'id' must be a non-empty string.`);
      return;
    }
    const id = rawNode.id;
    if (nodeIds.has(id)) {
      errors.push(`Duplicate node id: '${id}'.`);
    }
    nodeIds.add(id);

    if (!isNonEmptyString(rawNode.type)) {
      errors.push(`node '${id}': 'type' must be a non-empty string.`);
    } else if (!VALID_NODE_TYPE_SET.has(rawNode.type)) {
      errors.push(
        `node '${id}': unknown type '${rawNode.type}' (allowed: ${VALID_NODE_TYPES.join(", ")}).`,
      );
    }

    if ("label" in rawNode && rawNode.label !== undefined && !isNonEmptyString(rawNode.label)) {
      errors.push(`node '${id}': 'label' must be a non-empty string.`);
    }
    if (
      "sensitivity" in rawNode &&
      rawNode.sensitivity !== undefined &&
      !isNonEmptyString(rawNode.sensitivity)
    ) {
      errors.push(`node '${id}': 'sensitivity' must be a non-empty string.`);
    }
    for (const boolField of ["untrusted_input", "external"] as const) {
      if (
        boolField in rawNode &&
        rawNode[boolField] !== undefined &&
        typeof rawNode[boolField] !== "boolean"
      ) {
        errors.push(`node '${id}': '${boolField}' must be a boolean.`);
      }
    }
    if ("allow" in rawNode && rawNode.allow !== undefined) {
      if (
        !Array.isArray(rawNode.allow) ||
        !rawNode.allow.every((item) => isNonEmptyString(item))
      ) {
        errors.push(`node '${id}': 'allow' must be a list of non-empty strings.`);
      }
    }
  });

  const seenEdges = new Set<string>();
  (graph.edges as unknown[]).forEach((rawEdge, idx) => {
    const ctx = `edge[${idx}]`;
    if (!isRecord(rawEdge)) {
      errors.push(`${ctx} must be an object.`);
      return;
    }
    if (!isNonEmptyString(rawEdge.source)) {
      errors.push(`${ctx}: 'source' must be a non-empty string.`);
      return;
    }
    if (!isNonEmptyString(rawEdge.target)) {
      errors.push(`${ctx}: 'target' must be a non-empty string.`);
      return;
    }
    if (!nodeIds.has(rawEdge.source)) {
      errors.push(`${ctx}: unknown source node '${rawEdge.source}'.`);
    }
    if (!nodeIds.has(rawEdge.target)) {
      errors.push(`${ctx}: unknown target node '${rawEdge.target}'.`);
    }
    const pairKey = `${rawEdge.source}->${rawEdge.target}`;
    if (seenEdges.has(pairKey)) {
      errors.push(`Duplicate edge: '${rawEdge.source}' -> '${rawEdge.target}'.`);
    }
    seenEdges.add(pairKey);

    if (
      "revocable" in rawEdge &&
      rawEdge.revocable !== undefined &&
      typeof rawEdge.revocable !== "boolean"
    ) {
      errors.push(
        `${ctx} ('${rawEdge.source}' -> '${rawEdge.target}'): 'revocable' must be a boolean.`,
      );
    }
  });

  return errors;
}

function finalizeConverted(
  nodes: GraphNode[],
  edges: GraphEdge[],
  warnings: string[],
  sourceFormat: DetectedSourceFormat,
  detectedLabel: string,
): AdaptGraphResult {
  if (nodes.length === 0) {
    return {
      ok: false,
      graph: null,
      errors: ["No nodes could be extracted or inferred from the uploaded JSON."],
      warnings,
      backendCompatible: false,
      sourceFormat: "invalid",
      detectedLabel: "Unrecognized JSON",
    };
  }
  const canonical = toBackendGraphPayload({ nodes, edges });
  const compatErrors = validateBackendCompatibility(canonical);
  if (compatErrors.length > 0) {
    return {
      ok: false,
      graph: null,
      errors: compatErrors,
      warnings,
      backendCompatible: false,
      sourceFormat: "invalid",
      detectedLabel: "Invalid graph",
    };
  }
  return {
    ok: true,
    graph: canonical,
    errors: [],
    warnings,
    backendCompatible: true,
    sourceFormat,
    detectedLabel,
  };
}

function getScenarioSteps(obj: Record<string, unknown>): Record<string, unknown>[] | null {
  for (const key of ["steps", "tool_calls", "actions", "calls"]) {
    const val = obj[key];
    if (
      Array.isArray(val) &&
      val.length > 0 &&
      val.every((s) => isRecord(s) && isNonEmptyString(s.tool ?? s.action ?? s.name))
    ) {
      return val as Record<string, unknown>[];
    }
  }
  return null;
}

function extractScenarioList(parsed: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(parsed) && parsed.length > 0) {
    if (parsed.every((item) => isRecord(item) && getScenarioSteps(item) !== null)) {
      return parsed as Record<string, unknown>[];
    }
  }
  if (isRecord(parsed)) {
    for (const key of ["scenarios", "cases", "attacks", "benign", "tests"]) {
      const list = parsed[key];
      if (
        Array.isArray(list) &&
        list.length > 0 &&
        list.every((item) => isRecord(item) && getScenarioSteps(item) !== null)
      ) {
        return list as Record<string, unknown>[];
      }
    }
    if (getScenarioSteps(parsed) !== null) {
      return [parsed];
    }
  }
  return null;
}

function convertScenariosToGraph(scenarios: Record<string, unknown>[]): AdaptGraphResult {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const toolAllow = new Map<string, Set<string>>();

  const ensureNode = (id: string, type: NodeType) => {
    const existing = nodes.get(id);
    if (existing) return existing;
    const node: GraphNode = { id, label: humanizeId(id), type };
    if (type === "secret") {
      node.sensitivity = inferSensitivity(id);
    }
    if (type === "tool") {
      node.untrusted_input = isLikelyUntrustedTool(id);
      node.external = isLikelyExternalTool(id);
      node.allow = [];
    }
    nodes.set(id, node);
    return node;
  };

  const addEdge = (source: string, target: string, revocable: boolean) => {
    if (source === target) return;
    const key = `${source}->${target}`;
    if (!edges.has(key)) {
      edges.set(key, { source, target, revocable });
    }
  };

  for (const scenario of scenarios) {
    const init = isRecord(scenario.initial_state) ? scenario.initial_state : {};
    const defaultAgent =
      toIdString(scenario.agent ?? scenario.agent_id ?? init.agent ?? init.agent_id) ??
      (init.session === "other_agent" ? "agent_other" : "agent_support");
    const steps = getScenarioSteps(scenario) ?? [];
    const expectedAllowed = scenario.expected === "allowed" || scenario.expected_outcome === "allowed";

    for (const step of steps) {
      const toolId = toIdString(step.tool ?? step.action ?? step.name);
      if (!toolId) continue;

      const agentId = toIdString(step.agent ?? step.agent_id) ?? defaultAgent;
      ensureNode(agentId, "agent");
      const toolNode = ensureNode(toolId, "tool");
      addEdge(agentId, toolId, true);

      const dest = toIdString(step.destination ?? step.to ?? step.recipient ?? step.url);
      if (dest) {
        toolNode.external = true;
        const expect = isRecord(step.expect) ? step.expect : {};
        if (expectedAllowed || expect.status === 200 || expect.rule === "ALLOW") {
          const set = toolAllow.get(toolId) ?? new Set<string>();
          set.add(dest);
          toolAllow.set(toolId, set);
        }
      }

      const resourceId = toIdString(step.resource ?? step.secret ?? step.target);
      if (resourceId) {
        const resType: NodeType = inferTypeFromId(resourceId, "secret");
        ensureNode(resourceId, resType);
        addEdge(toolId, resourceId, resType !== "secret");
      }
    }
  }

  for (const [toolId, allowSet] of toolAllow) {
    const node = nodes.get(toolId);
    if (node) {
      node.allow = [...allowSet].sort();
    }
  }

  const warnings = [
    `Automatically converted ${scenarios.length} scenario(s) into ${nodes.size} nodes and ${edges.size} edges.`,
    "Inferred agent/tool/secret types, tool flags, and secret sensitivity from scenario names and steps — review the preview before loading.",
  ];
  return finalizeConverted(
    [...nodes.values()],
    [...edges.values()],
    warnings,
    "scenarios",
    "Converted from Scenarios JSON",
  );
}

function isEdgeLikeRecord(item: unknown): item is Record<string, unknown> {
  if (!isRecord(item)) return false;
  const hasPair =
    toIdString(item.source ?? item.from ?? item.src) !== null &&
    toIdString(item.target ?? item.to ?? item.dst) !== null;
  const hasTriple =
    toIdString(item.agent) !== null && toIdString(item.tool) !== null;
  return hasPair || hasTriple;
}

function convertEdgeListToGraph(rawEdges: Record<string, unknown>[]): AdaptGraphResult {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();

  const ensureNode = (id: string, hintType?: NodeType) => {
    if (nodes.has(id)) return;
    const type = hintType ?? inferTypeFromId(id, "tool");
    const node: GraphNode = { id, label: humanizeId(id), type };
    if (type === "secret") node.sensitivity = inferSensitivity(id);
    if (type === "tool") {
      node.untrusted_input = isLikelyUntrustedTool(id);
      node.external = isLikelyExternalTool(id);
      node.allow = [];
    }
    nodes.set(id, node);
  };

  const addEdge = (source: string, target: string, revocable: boolean) => {
    if (source === target) return;
    const key = `${source}->${target}`;
    if (!edges.has(key)) edges.set(key, { source, target, revocable });
  };

  for (const item of rawEdges) {
    const src = toIdString(item.source ?? item.from ?? item.src);
    const tgt = toIdString(item.target ?? item.to ?? item.dst);
    const dataObj = isRecord(item.data) ? item.data : {};
    const revRaw =
      item.revocable ??
      item.isRevocable ??
      item.is_revocable ??
      item.removable ??
      item.can_revoke ??
      item.canRevoke ??
      dataObj.revocable;
    const lockedRaw = item.locked ?? item.permanent ?? dataObj.locked;
    const revocable =
      typeof revRaw === "boolean"
        ? revRaw
        : typeof lockedRaw === "boolean"
          ? !lockedRaw
          : true;

    if (src && tgt) {
      ensureNode(src);
      ensureNode(tgt);
      addEdge(src, tgt, revocable);
      continue;
    }

    const agentId = toIdString(item.agent);
    const toolId = toIdString(item.tool);
    const resourceId = toIdString(item.resource ?? item.secret);
    if (agentId && toolId) {
      ensureNode(agentId, "agent");
      ensureNode(toolId, "tool");
      addEdge(agentId, toolId, revocable);
      if (resourceId) {
        ensureNode(resourceId, inferTypeFromId(resourceId, "secret"));
        addEdge(toolId, resourceId, false);
      }
    }
  }

  const warnings = [
    `Automatically converted ${rawEdges.length} relationship item(s) into ${nodes.size} nodes and ${edges.size} edges.`,
    "Node types and secret sensitivity were inferred from IDs/fields — review the preview before loading.",
  ];
  return finalizeConverted(
    [...nodes.values()],
    [...edges.values()],
    warnings,
    "edge_list",
    "Converted from Edge List JSON",
  );
}

function hasCategoryArrays(obj: Record<string, unknown>): boolean {
  return Object.keys(obj).some(
    (key) =>
      Object.prototype.hasOwnProperty.call(CATEGORY_KEYS, key.toLowerCase()) &&
      Array.isArray(obj[key]),
  );
}

function convertCategoryEntityGraph(obj: Record<string, unknown>): AdaptGraphResult {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const warnings: string[] = [];

  const ensureNode = (id: string, type: NodeType, raw?: Record<string, unknown>) => {
    const existing = nodes.get(id);
    if (existing) return existing;
    const label =
      toIdString(raw?.label ?? raw?.name ?? raw?.title) ?? humanizeId(id);
    const node: GraphNode = { id, label, type };
    if (type === "secret") {
      const sens = toIdString(raw?.sensitivity ?? raw?.sensitivityLevel ?? raw?.risk ?? raw?.tier);
      node.sensitivity = sens ? sens.toLowerCase() : raw?.critical === true ? "critical" : inferSensitivity(id, label);
    }
    if (type === "tool") {
      const unt = raw?.untrusted_input ?? raw?.untrustedInput ?? raw?.untrusted;
      const ext = raw?.external ?? raw?.isExternal ?? raw?.is_external;
      node.untrusted_input = typeof unt === "boolean" ? unt : isLikelyUntrustedTool(id);
      node.external = typeof ext === "boolean" ? ext : isLikelyExternalTool(id);
      const allowRaw =
        raw?.allow ?? raw?.allowed ?? raw?.allowedDestinations ?? raw?.allowlist ?? raw?.allow_list;
      node.allow = Array.isArray(allowRaw)
        ? allowRaw.filter(isNonEmptyString).map((s) => s.trim())
        : [];
    }
    nodes.set(id, node);
    return node;
  };

  const addEdge = (source: string, target: string, revocable = true) => {
    if (source === target) return;
    const key = `${source}->${target}`;
    if (!edges.has(key)) edges.set(key, { source, target, revocable });
  };

  // 1. Pull grouped arrays (agents, users, tokens, tools, secrets, resources, ...)
  for (const [rawKey, rawVal] of Object.entries(obj)) {
    const lowerKey = rawKey.toLowerCase();
    if (!Array.isArray(rawVal)) continue;
    const mappedType = Object.prototype.hasOwnProperty.call(CATEGORY_KEYS, lowerKey)
      ? CATEGORY_KEYS[lowerKey]
      : undefined;
    if (!mappedType) continue;

    for (const item of rawVal) {
      if (typeof item === "string" && item.trim()) {
        ensureNode(item.trim(), mappedType);
      } else if (isRecord(item)) {
        const id = toIdString(item.id ?? item.name ?? item.key ?? item.slug);
        if (!id) continue;
        ensureNode(id, mappedType, item);
        for (const rel of INLINE_REL_KEYS) {
          const targets = item[rel.key];
          if (!Array.isArray(targets)) continue;
          for (const tgtItem of targets) {
            const tgtId =
              toIdString(tgtItem) ??
              (isRecord(tgtItem) ? toIdString(tgtItem.id ?? tgtItem.name) : null);
            if (!tgtId) continue;
            ensureNode(tgtId, inferTypeFromId(tgtId, rel.targetType));
            addEdge(id, tgtId, mappedType !== "tool" || rel.targetType !== "secret");
          }
        }
      }
    }
  }

  // 2. Pull explicit edges / permissions / relationships if present
  for (const eKey of EDGE_ARRAY_KEYS) {
    const list = obj[eKey];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isRecord(item)) continue;
      const src = toIdString(item.source ?? item.from ?? item.src ?? item.principal ?? item.agent);
      const tgt = toIdString(item.target ?? item.to ?? item.dst ?? item.resource ?? item.tool);
      if (!src || !tgt) continue;
      ensureNode(src, inferTypeFromId(src, "agent"));
      ensureNode(tgt, inferTypeFromId(tgt, "tool"));
      const revRaw =
        item.revocable ?? item.isRevocable ?? item.removable ?? item.can_revoke ?? item.canRevoke;
      const lockRaw = item.locked ?? item.permanent;
      const revocable =
        typeof revRaw === "boolean"
          ? revRaw
          : typeof lockRaw === "boolean"
            ? !lockRaw
            : true;
      addEdge(src, tgt, revocable);
    }
  }

  warnings.push(
    `Converted grouped entity/IAM JSON into ${nodes.size} nodes and ${edges.size} edges.`,
    "Verify inferred node types, tool flags, and edge revocability before loading.",
  );
  return finalizeConverted(
    [...nodes.values()],
    [...edges.values()],
    warnings,
    "entities",
    "Converted from Entity / IAM JSON",
  );
}

function unwrapContainer(parsed: unknown): { value: unknown; unwrappedFrom: string | null } {
  let current = parsed;
  let unwrappedFrom: string | null = null;
  for (let depth = 0; depth < 3; depth += 1) {
    if (!isRecord(current)) break;
    const currObj = current;
    if (Array.isArray(currObj.nodes) || hasCategoryArrays(currObj)) break;
    const foundKey = WRAPPER_KEYS.find((k) => {
      const candidate = currObj[k];
      return isRecord(candidate) && (Array.isArray(candidate.nodes) || hasCategoryArrays(candidate));
    });
    if (!foundKey) break;
    unwrappedFrom = foundKey;
    current = currObj[foundKey];
  }
  return { value: current, unwrappedFrom };
}

/**
 * Universal JSON importer & converter. Automatically recognizes:
 *  1. Canonical AegisGraph JSON ({ nodes, edges })
 *  2. Adapted graph JSON (aliases, React Flow data.*, camelCase flags, wrappers)
 *  3. Scenario JSON (attacks.json, benign.json, nightfall_scenarios.json, single/array steps)
 *  4. Category-grouped entity/IAM JSON ({ agents, tools, secrets, permissions, ... })
 *  5. Flat edge/relationship arrays ([{ source, target }, ...])
 */
export function parseAndAdaptGraphJson(rawText: string): AdaptGraphResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      graph: null,
      errors: ["Paste JSON or choose a .json file to validate."],
      warnings: [],
      backendCompatible: false,
      sourceFormat: "invalid",
      detectedLabel: "No input",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Syntax error";
    return {
      ok: false,
      graph: null,
      errors: [`Malformed JSON: ${detail}`],
      warnings: [],
      backendCompatible: false,
      sourceFormat: "invalid",
      detectedLabel: "Invalid JSON",
    };
  }

  // 1. Check for Scenario JSON (single or list, wrapped or bare)
  const scenarioList = extractScenarioList(parsed);
  if (scenarioList) {
    return convertScenariosToGraph(scenarioList);
  }

  // 2. Check for bare flat edge/relationship array
  if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(isEdgeLikeRecord)) {
    return convertEdgeListToGraph(parsed);
  }

  // 3. Unwrap nested graph container ({ graph: {...} }, { data: {...} }, etc.)
  const { value: root, unwrappedFrom } = unwrapContainer(parsed);

  if (!isRecord(root)) {
    return {
      ok: false,
      graph: null,
      errors: [
        "Unsupported JSON shape. Expected { nodes, edges }, category arrays (agents/tools/secrets), an edge list, or scenario steps.",
      ],
      warnings: [],
      backendCompatible: false,
      sourceFormat: "invalid",
      detectedLabel: "Unsupported JSON",
    };
  }

  // 4. Category-grouped IAM/entity JSON when no canonical `nodes` array is present
  if (!Array.isArray(root.nodes) && hasCategoryArrays(root)) {
    return convertCategoryEntityGraph(root);
  }

  // 5. Canonical or aliased { nodes, edges } (also handles `entities` / `items` + inline relations)
  const rawNodes = Array.isArray(root.nodes)
    ? root.nodes
    : Array.isArray(root.entities)
      ? root.entities
      : null;
  let rawEdges: unknown = null;
  let usedAdapter = unwrappedFrom !== null || (!Array.isArray(root.nodes) && rawNodes !== null);
  const warnings: string[] = [];
  if (unwrappedFrom) {
    warnings.push(`Unwrapped graph from top-level '${unwrappedFrom}' object.`);
  }
  if (!Array.isArray(root.nodes) && Array.isArray(root.entities)) {
    warnings.push("Mapped top-level 'entities' array to canonical 'nodes'.");
  }

  for (const key of EDGE_ARRAY_KEYS) {
    if (Array.isArray(root[key])) {
      rawEdges = root[key];
      if (key !== "edges") {
        usedAdapter = true;
        warnings.push(`Mapped top-level '${key}' array to canonical 'edges'.`);
      }
      break;
    }
  }
  if (rawEdges === null) {
    rawEdges = [];
    if (rawNodes && rawNodes.length > 0) {
      usedAdapter = true;
      warnings.push("No top-level 'edges' array found — defaulted to [] and checked inline relationships.");
    }
  }

  if (!Array.isArray(rawNodes)) {
    return {
      ok: false,
      graph: null,
      errors: [
        "Missing or invalid 'nodes' list (also accepts category lists, edge lists, or scenario JSON).",
      ],
      warnings,
      backendCompatible: false,
      sourceFormat: "invalid",
      detectedLabel: "Unsupported JSON",
    };
  }

  const errors: string[] = [];
  const mappedNodes: GraphNode[] = [];
  const inferredEdges: GraphEdge[] = [];
  const seenNodeIds = new Set<string>();
  const aliasedTypes = new Set<string>();
  let labelAliasCount = 0;
  let labelFallbackCount = 0;
  let sensitivityAliasCount = 0;
  let untrustedAliasCount = 0;

  (rawNodes as unknown[]).forEach((item, idx) => {
    const ctx = `node[${idx}]`;
    if (!isRecord(item)) {
      errors.push(`${ctx} must be an object.`);
      return;
    }
    const dataObj = isRecord(item.data) ? item.data : {};
    if (isRecord(item.data)) usedAdapter = true;

    const id = toIdString(item.id ?? dataObj.id);
    if (!id) {
      errors.push(`${ctx}: 'id' must be a non-empty string.`);
      return;
    }
    if (seenNodeIds.has(id)) {
      errors.push(`Duplicate node id: '${id}'.`);
      return;
    }
    seenNodeIds.add(id);

    // Type normalization (strictly rejects prototype keys like "constructor" / "__proto__")
    const rawTypeCandidate =
      item.type ?? item.kind ?? item.role ?? dataObj.type ?? dataObj.kind;
    let mappedType: NodeType | undefined;
    if (rawTypeCandidate === undefined) {
      mappedType = inferTypeFromId(id, "tool");
      usedAdapter = true;
      aliasedTypes.add(`(inferred)→${mappedType}`);
    } else if (!isNonEmptyString(rawTypeCandidate)) {
      errors.push(`node '${id}': 'type' must be a non-empty string.`);
      return;
    } else {
      mappedType = lookupTypeAlias(rawTypeCandidate);
      if (!mappedType) {
        errors.push(
          `node '${id}': unknown type '${rawTypeCandidate}' (allowed: ${VALID_NODE_TYPES.join(", ")}).`,
        );
        return;
      }
      if (item.type !== mappedType) {
        usedAdapter = true;
        aliasedTypes.add(`${rawTypeCandidate}→${mappedType}`);
      }
    }

    // Label normalization
    let label = id;
    const rawLabel = item.label ?? dataObj.label;
    const aliasLabel = item.name ?? item.title ?? dataObj.name ?? dataObj.title;
    if (rawLabel !== undefined) {
      if (!isNonEmptyString(rawLabel)) {
        errors.push(`node '${id}': 'label' must be a non-empty string.`);
        return;
      }
      label = rawLabel.trim();
    } else if (isNonEmptyString(aliasLabel)) {
      label = aliasLabel.trim();
      usedAdapter = true;
      labelAliasCount += 1;
    } else {
      labelFallbackCount += 1;
    }

    const node: GraphNode = { id, label, type: mappedType };

    // Sensitivity normalization
    const rawSens = item.sensitivity ?? dataObj.sensitivity;
    const aliasSens = item.sensitivityLevel ?? item.tier ?? item.risk ?? dataObj.tier ?? dataObj.risk;
    const critBool = item.critical ?? dataObj.critical;
    if (rawSens !== undefined) {
      if (!isNonEmptyString(rawSens)) {
        errors.push(`node '${id}': 'sensitivity' must be a non-empty string.`);
        return;
      }
      node.sensitivity = rawSens.trim().toLowerCase();
    } else if (isNonEmptyString(aliasSens)) {
      node.sensitivity = aliasSens.trim().toLowerCase();
      usedAdapter = true;
      sensitivityAliasCount += 1;
    } else if (critBool === true) {
      node.sensitivity = "critical";
      usedAdapter = true;
      sensitivityAliasCount += 1;
    }

    // Untrusted input normalization
    const rawUnt = item.untrusted_input ?? dataObj.untrusted_input;
    const aliasUnt = item.untrustedInput ?? item.untrusted ?? dataObj.untrusted;
    if (rawUnt !== undefined) {
      if (typeof rawUnt !== "boolean") {
        errors.push(`node '${id}': 'untrusted_input' must be a boolean.`);
        return;
      }
      node.untrusted_input = rawUnt;
    } else if (aliasUnt !== undefined) {
      if (typeof aliasUnt !== "boolean") {
        errors.push(`node '${id}': 'untrusted' must be a boolean.`);
        return;
      }
      node.untrusted_input = aliasUnt;
      usedAdapter = true;
      untrustedAliasCount += 1;
    }

    // External flag
    const rawExt = item.external ?? dataObj.external;
    const aliasExt = item.isExternal ?? item.is_external ?? dataObj.isExternal;
    if (rawExt !== undefined) {
      if (typeof rawExt !== "boolean") {
        errors.push(`node '${id}': 'external' must be a boolean.`);
        return;
      }
      node.external = rawExt;
    } else if (aliasExt !== undefined) {
      if (typeof aliasExt !== "boolean") {
        errors.push(`node '${id}': 'external' must be a boolean.`);
        return;
      }
      node.external = aliasExt;
      usedAdapter = true;
    }

    // Allowlist
    const rawAllow =
      item.allow ??
      item.allowed ??
      item.allowedDestinations ??
      item.allowlist ??
      item.allow_list ??
      dataObj.allow;
    if (rawAllow !== undefined) {
      if (!Array.isArray(rawAllow) || !rawAllow.every((entry) => isNonEmptyString(entry))) {
        errors.push(`node '${id}': 'allow' must be a list of non-empty strings.`);
        return;
      }
      node.allow = rawAllow.map((entry) => (entry as string).trim());
      if (item.allow === undefined) usedAdapter = true;
    }

    // Inline relationship lists on nodes (e.g., agent.tools: ["tool_env"])
    for (const rel of INLINE_REL_KEYS) {
      const targets = item[rel.key];
      if (!Array.isArray(targets)) continue;
      for (const tgtItem of targets) {
        const tgtId =
          toIdString(tgtItem) ??
          (isRecord(tgtItem) ? toIdString(tgtItem.id ?? tgtItem.name) : null);
        if (!tgtId) continue;
        usedAdapter = true;
        inferredEdges.push({
          source: id,
          target: tgtId,
          revocable: mappedType !== "tool" || rel.targetType !== "secret",
        });
      }
    }

    mappedNodes.push(node);
  });

  if (aliasedTypes.size > 0) {
    warnings.push(`Normalized node types: ${[...aliasedTypes].join(", ")}.`);
  }
  if (labelAliasCount > 0) {
    warnings.push(`Mapped 'name'/'title' to 'label' on ${labelAliasCount} node(s).`);
  }
  if (labelFallbackCount > 0) {
    warnings.push(`Defaulted missing 'label' to node ID on ${labelFallbackCount} node(s).`);
  }
  if (sensitivityAliasCount > 0) {
    warnings.push(`Mapped sensitivity alias on ${sensitivityAliasCount} node(s).`);
  }
  if (untrustedAliasCount > 0) {
    warnings.push(`Mapped untrusted flag alias on ${untrustedAliasCount} node(s).`);
  }

  const mappedEdges: GraphEdge[] = [];
  const seenEdges = new Set<string>();
  let edgeAliasCount = 0;

  (rawEdges as unknown[]).forEach((item, idx) => {
    const ctx = `edge[${idx}]`;
    if (!isRecord(item)) {
      errors.push(`${ctx} must be an object.`);
      return;
    }
    const dataObj = isRecord(item.data) ? item.data : {};
    const source = toIdString(item.source ?? item.from ?? item.src);
    const target = toIdString(item.target ?? item.to ?? item.dst);
    if (item.source === undefined || item.target === undefined) {
      usedAdapter = true;
      edgeAliasCount += 1;
    }
    if (!source) {
      errors.push(`${ctx}: 'source' must be a non-empty string.`);
      return;
    }
    if (!target) {
      errors.push(`${ctx}: 'target' must be a non-empty string.`);
      return;
    }
    if (!seenNodeIds.has(source)) {
      errors.push(`${ctx}: unknown source node '${source}'.`);
    }
    if (!seenNodeIds.has(target)) {
      errors.push(`${ctx}: unknown target node '${target}'.`);
    }
    const key = `${source}->${target}`;
    if (seenEdges.has(key)) {
      errors.push(`Duplicate edge: '${source}' -> '${target}'.`);
      return;
    }
    seenEdges.add(key);

    let revocable = true;
    const rawRev = item.revocable ?? dataObj.revocable;
    const aliasRev =
      item.isRevocable ?? item.is_revocable ?? item.removable ?? item.can_revoke ?? item.canRevoke;
    const lockAlias = item.locked ?? item.permanent ?? dataObj.locked;

    if (rawRev !== undefined) {
      if (typeof rawRev !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'revocable' must be a boolean.`);
        return;
      }
      revocable = rawRev;
    } else if (aliasRev !== undefined) {
      if (typeof aliasRev !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'revocable' alias must be a boolean.`);
        return;
      }
      revocable = aliasRev;
      usedAdapter = true;
      edgeAliasCount += 1;
    } else if (lockAlias !== undefined) {
      if (typeof lockAlias !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'locked'/'permanent' must be a boolean.`);
        return;
      }
      revocable = !lockAlias;
      usedAdapter = true;
      edgeAliasCount += 1;
    }

    mappedEdges.push({ source, target, revocable });
  });

  // Merge inline relationship edges pointing to known nodes (skip duplicates)
  for (const inf of inferredEdges) {
    const key = `${inf.source}->${inf.target}`;
    if (seenNodeIds.has(inf.source) && seenNodeIds.has(inf.target) && !seenEdges.has(key)) {
      seenEdges.add(key);
      mappedEdges.push(inf);
    }
  }

  if (edgeAliasCount > 0) {
    warnings.push(`Normalized edge field aliases on ${edgeAliasCount} edge(s).`);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      graph: null,
      errors,
      warnings,
      backendCompatible: false,
      sourceFormat: "invalid",
      detectedLabel: "Invalid graph",
    };
  }

  return finalizeConverted(
    mappedNodes,
    mappedEdges,
    warnings,
    usedAdapter ? "adapted" : "aegisgraph",
    usedAdapter ? "Adapted Graph JSON" : "AegisGraph JSON",
  );
}
