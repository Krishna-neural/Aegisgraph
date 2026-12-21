export interface RuleMeta {
  code: string;
  label: string;
  description: string;
  typicalStatus: string;
  alwaysOn: boolean;
  category: "policy" | "outcome" | "error";
}

/**
 * Exact rule-code-to-UI-text mapping table from docs/API_CONTRACT.md.
 * The backend intentionally omits a `reason` field.
 */
export const RULE_META: Record<string, RuleMeta> = {
  ALLOW: {
    code: "ALLOW",
    label: "Allowed",
    description: "Permitted by graph permissions and active policy rules.",
    typicalStatus: "200",
    alwaysOn: true,
    category: "outcome",
  },
  R0_BAD_SESSION: {
    code: "R0_BAD_SESSION",
    label: "Bad session",
    description:
      "Session is missing, forged, malformed, or bound to a different agent.",
    typicalStatus: "403",
    alwaysOn: true,
    category: "policy",
  },
  R1_NO_PERMISSION: {
    code: "R1_NO_PERMISSION",
    label: "No permission",
    description:
      "Tool is unknown, unreachable from the agent in the graph, or missing/mismatched resource edge (including secret-reaching tools called without a resource).",
    typicalStatus: "403 / 400",
    alwaysOn: true,
    category: "policy",
  },
  R2_TAINTED_CRITICAL_READ: {
    code: "R2_TAINTED_CRITICAL_READ",
    label: "Tainted critical read",
    description:
      "Blocked: untrusted input tainted this session before a critical secret read.",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  R3_SECRET_TO_EXTERNAL: {
    code: "R3_SECRET_TO_EXTERNAL",
    label: "Secret to external",
    description:
      "Blocked: this session holds secret data and cannot call external tools (regardless of payload encoding or allowlist).",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  R4_DESTINATION_NOT_ALLOWED: {
    code: "R4_DESTINATION_NOT_ALLOWED",
    label: "Destination blocked",
    description:
      "Blocked: tainted session tried to call an external destination not on the tool's allowlist.",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  R5_SECRET_REGEX_BLOCK: {
    code: "R5_SECRET_REGEX_BLOCK",
    label: "Secret regex backup",
    description:
      "Blocked (backup rule): outbound payload matched a secret-like pattern.",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  INVALID_PAYLOAD: {
    code: "INVALID_PAYLOAD",
    label: "Invalid payload",
    description:
      "Rejected: payload did not match the tool schema (e.g., extra routing/destination field on an outbound tool).",
    typicalStatus: "400",
    alwaysOn: true,
    category: "error",
  },
  TOOL_ERROR: {
    code: "TOOL_ERROR",
    label: "Tool error",
    description:
      "Tool execution failed (e.g., unknown mock repo file); session state was not updated.",
    typicalStatus: "400",
    alwaysOn: true,
    category: "error",
  },
};

export const POLICY_RULES: RuleMeta[] = [
  RULE_META.R0_BAD_SESSION,
  RULE_META.R1_NO_PERMISSION,
  RULE_META.R2_TAINTED_CRITICAL_READ,
  RULE_META.R3_SECRET_TO_EXTERNAL,
  RULE_META.R4_DESTINATION_NOT_ALLOWED,
  RULE_META.R5_SECRET_REGEX_BLOCK,
];

export const ERROR_CODES: RuleMeta[] = [
  RULE_META.INVALID_PAYLOAD,
  RULE_META.TOOL_ERROR,
];

export function getRuleMeta(rule: string): RuleMeta {
  return (
    RULE_META[rule] ?? {
      code: rule,
      label: rule,
      description: "Unrecognized rule code returned by the backend.",
      typicalStatus: "—",
      alwaysOn: true,
      category: "error",
    }
  );
}
