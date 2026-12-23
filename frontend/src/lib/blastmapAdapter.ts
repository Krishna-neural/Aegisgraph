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
 * Unified type aliases accepted from BlastMap/Lovable or external JSON exports
 * and normalized cleanly into AegisGraph's canonical NodeType schema.
 */
const NODE_TYPE_ALIASES: Record<string, NodeType> = {
  user: "user",
  person: "user",
  human: "user",
  identity: "user",
  principal: "user",
  member: "user",
  device: "device",
  laptop: "device",
  workstation: "device",
  host: "device",
  endpoint: "device",
  machine: "device",
  agent: "agent",
  bot: "agent",
  ai: "agent",
  assistant: "agent",
  service_account: "agent",
  token: "token",
  key: "token",
  credential: "token",
  cred: "token",
  role: "token",
  permission: "token",
  scope: "token",
  tool: "tool",
  api: "tool",
  service: "tool",
  connector: "tool",
  integration: "tool",
  mcp: "tool",
  action: "tool",
  secret: "secret",
  asset: "secret",
  resource: "secret",
  data: "secret",
  database: "secret",
  db: "secret",
  vault: "secret",
};

export interface AdaptGraphResult {
  ok: boolean;
  graph: GraphResponse | null;
  errors: string[];
  warnings: string[];
  backendCompatible: boolean;
  sourceFormat: "aegisgraph" | "adapted" | "invalid";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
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

/**
 * Unified importer & mapper that parses JSON text, accepts either native
 * AegisGraph schema or common BlastMap/Lovable JSON field aliases, validates
 * everything strictly, and emits a canonical backend-compatible GraphResponse.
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
    };
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      graph: null,
      errors: ["Graph JSON must be a top-level object containing 'nodes' and 'edges'."],
      warnings: [],
      backendCompatible: false,
      sourceFormat: "invalid",
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  let usedAdapter = false;

  const rawNodes = parsed.nodes;
  let rawEdges = parsed.edges;
  if (!Array.isArray(rawEdges)) {
    if (Array.isArray(parsed.links)) {
      rawEdges = parsed.links;
      usedAdapter = true;
      warnings.push("Mapped top-level 'links' array to canonical 'edges'.");
    } else if (Array.isArray(parsed.connections)) {
      rawEdges = parsed.connections;
      usedAdapter = true;
      warnings.push("Mapped top-level 'connections' array to canonical 'edges'.");
    }
  }

  if (!Array.isArray(rawNodes)) {
    errors.push("Missing or invalid 'nodes' list.");
  }
  if (!Array.isArray(rawEdges)) {
    errors.push("Missing or invalid 'edges' list (also accepts 'links' or 'connections').");
  }
  if (errors.length > 0) {
    return {
      ok: false,
      graph: null,
      errors,
      warnings,
      backendCompatible: false,
      sourceFormat: "invalid",
    };
  }

  const mappedNodes: GraphNode[] = [];
  const seenNodeIds = new Set<string>();
  const aliasedTypes = new Set<string>();
  let labelFallbackCount = 0;
  let labelAliasCount = 0;
  let sensitivityAliasCount = 0;
  let untrustedAliasCount = 0;

  (rawNodes as unknown[]).forEach((item, idx) => {
    const ctx = `node[${idx}]`;
    if (!isRecord(item)) {
      errors.push(`${ctx} must be an object.`);
      return;
    }

    if (!isNonEmptyString(item.id)) {
      errors.push(`${ctx}: 'id' must be a non-empty string.`);
      return;
    }
    const id = item.id.trim();
    if (seenNodeIds.has(id)) {
      errors.push(`Duplicate node id: '${id}'.`);
      return;
    }
    seenNodeIds.add(id);

    // Type normalization
    const rawTypeCandidate = item.type ?? item.kind ?? item.role;
    if (!isNonEmptyString(rawTypeCandidate)) {
      errors.push(`node '${id}': 'type' must be a non-empty string.`);
      return;
    }
    if (item.type === undefined) {
      usedAdapter = true;
    }
    const loweredType = rawTypeCandidate.trim().toLowerCase();
    const mappedType = Object.prototype.hasOwnProperty.call(
      NODE_TYPE_ALIASES,
      loweredType,
    )
      ? NODE_TYPE_ALIASES[loweredType]
      : undefined;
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

    // Label normalization
    let label = id;
    if (item.label !== undefined) {
      if (!isNonEmptyString(item.label)) {
        errors.push(`node '${id}': 'label' must be a non-empty string.`);
        return;
      }
      label = item.label.trim();
    } else if (isNonEmptyString(item.name)) {
      label = item.name.trim();
      usedAdapter = true;
      labelAliasCount += 1;
    } else if (isNonEmptyString(item.title)) {
      label = item.title.trim();
      usedAdapter = true;
      labelAliasCount += 1;
    } else {
      labelFallbackCount += 1;
    }

    const node: GraphNode = { id, label, type: mappedType };

    // Sensitivity normalization
    if (item.sensitivity !== undefined) {
      if (!isNonEmptyString(item.sensitivity)) {
        errors.push(`node '${id}': 'sensitivity' must be a non-empty string.`);
        return;
      }
      node.sensitivity = item.sensitivity.trim().toLowerCase();
    } else if (isNonEmptyString(item.tier)) {
      node.sensitivity = item.tier.trim().toLowerCase();
      usedAdapter = true;
      sensitivityAliasCount += 1;
    } else if (isNonEmptyString(item.risk)) {
      node.sensitivity = item.risk.trim().toLowerCase();
      usedAdapter = true;
      sensitivityAliasCount += 1;
    } else if (item.critical === true) {
      node.sensitivity = "critical";
      usedAdapter = true;
      sensitivityAliasCount += 1;
    } else if (mappedType === "secret") {
      // Keep explicit sensitivity optional for backend parity; UI treats unspecified secret as medium
    }

    // Untrusted input normalization
    if (item.untrusted_input !== undefined) {
      if (typeof item.untrusted_input !== "boolean") {
        errors.push(`node '${id}': 'untrusted_input' must be a boolean.`);
        return;
      }
      node.untrusted_input = item.untrusted_input;
    } else if (item.untrusted !== undefined) {
      if (typeof item.untrusted !== "boolean") {
        errors.push(`node '${id}': 'untrusted' must be a boolean.`);
        return;
      }
      node.untrusted_input = item.untrusted;
      usedAdapter = true;
      untrustedAliasCount += 1;
    }

    // External flag
    if (item.external !== undefined) {
      if (typeof item.external !== "boolean") {
        errors.push(`node '${id}': 'external' must be a boolean.`);
        return;
      }
      node.external = item.external;
    }

    // Allowlist
    if (item.allow !== undefined) {
      if (
        !Array.isArray(item.allow) ||
        !item.allow.every((entry) => isNonEmptyString(entry))
      ) {
        errors.push(`node '${id}': 'allow' must be a list of non-empty strings.`);
        return;
      }
      node.allow = item.allow.map((entry) => (entry as string).trim());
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
    warnings.push(`Mapped 'critical'/'tier'/'risk' to 'sensitivity' on ${sensitivityAliasCount} node(s).`);
  }
  if (untrustedAliasCount > 0) {
    warnings.push(`Mapped 'untrusted' to 'untrusted_input' on ${untrustedAliasCount} node(s).`);
  }

  const mappedEdges: GraphEdge[] = [];
  const seenEdges = new Set<string>();
  let fromToAliasCount = 0;
  let revocableAliasCount = 0;

  (rawEdges as unknown[]).forEach((item, idx) => {
    const ctx = `edge[${idx}]`;
    if (!isRecord(item)) {
      errors.push(`${ctx} must be an object.`);
      return;
    }

    const rawSource = item.source ?? item.from;
    const rawTarget = item.target ?? item.to;
    if (item.source === undefined && item.from !== undefined) {
      usedAdapter = true;
      fromToAliasCount += 1;
    } else if (item.target === undefined && item.to !== undefined) {
      usedAdapter = true;
      fromToAliasCount += 1;
    }

    if (!isNonEmptyString(rawSource)) {
      errors.push(`${ctx}: 'source' must be a non-empty string.`);
      return;
    }
    if (!isNonEmptyString(rawTarget)) {
      errors.push(`${ctx}: 'target' must be a non-empty string.`);
      return;
    }

    const source = rawSource.trim();
    const target = rawTarget.trim();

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
    if (item.revocable !== undefined) {
      if (typeof item.revocable !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'revocable' must be a boolean.`);
        return;
      }
      revocable = item.revocable;
    } else if (item.removable !== undefined) {
      if (typeof item.removable !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'removable' must be a boolean.`);
        return;
      }
      revocable = item.removable;
      usedAdapter = true;
      revocableAliasCount += 1;
    } else if (item.can_revoke !== undefined) {
      if (typeof item.can_revoke !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'can_revoke' must be a boolean.`);
        return;
      }
      revocable = item.can_revoke;
      usedAdapter = true;
      revocableAliasCount += 1;
    } else if (item.locked !== undefined) {
      if (typeof item.locked !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'locked' must be a boolean.`);
        return;
      }
      revocable = !item.locked;
      usedAdapter = true;
      revocableAliasCount += 1;
    } else if (item.permanent !== undefined) {
      if (typeof item.permanent !== "boolean") {
        errors.push(`${ctx} ('${source}' -> '${target}'): 'permanent' must be a boolean.`);
        return;
      }
      revocable = !item.permanent;
      usedAdapter = true;
      revocableAliasCount += 1;
    }

    mappedEdges.push({ source, target, revocable });
  });

  if (fromToAliasCount > 0) {
    warnings.push(`Mapped 'from'/'to' fields to canonical 'source'/'target' on ${fromToAliasCount} edge(s).`);
  }
  if (revocableAliasCount > 0) {
    warnings.push(`Normalized 'revocable' from alias fields on ${revocableAliasCount} edge(s).`);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      graph: null,
      errors,
      warnings,
      backendCompatible: false,
      sourceFormat: "invalid",
    };
  }

  const canonical = toBackendGraphPayload({ nodes: mappedNodes, edges: mappedEdges });
  const compatErrors = validateBackendCompatibility(canonical);
  if (compatErrors.length > 0) {
    return {
      ok: false,
      graph: null,
      errors: compatErrors,
      warnings,
      backendCompatible: false,
      sourceFormat: "invalid",
    };
  }

  return {
    ok: true,
    graph: canonical,
    errors: [],
    warnings,
    backendCompatible: true,
    sourceFormat: usedAdapter ? "adapted" : "aegisgraph",
  };
}
