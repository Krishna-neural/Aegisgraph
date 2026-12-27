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
    description: "Allowed by the map permissions and active safety rules.",
    typicalStatus: "200",
    alwaysOn: true,
    category: "outcome",
  },
  R0_BAD_SESSION: {
    code: "R0_BAD_SESSION",
    label: "Invalid session",
    description:
      "The session is missing, invalid, or belongs to a different assistant.",
    typicalStatus: "403",
    alwaysOn: true,
    category: "policy",
  },
  R1_NO_PERMISSION: {
    code: "R1_NO_PERMISSION",
    label: "No permission",
    description:
      "The tool is unknown, not reachable by this assistant on the map, or missing a required resource.",
    typicalStatus: "403 / 400",
    alwaysOn: true,
    category: "policy",
  },
  R2_TAINTED_CRITICAL_READ: {
    code: "R2_TAINTED_CRITICAL_READ",
    label: "Secret blocked after outside message",
    description:
      "Blocked: after reading outside content in this conversation, the assistant cannot open a critical secret.",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  R3_SECRET_TO_EXTERNAL: {
    code: "R3_SECRET_TO_EXTERNAL",
    label: "Outgoing blocked after secret read",
    description:
      "Blocked: after opening a secret in this conversation, the assistant cannot send anything out.",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  R4_DESTINATION_NOT_ALLOWED: {
    code: "R4_DESTINATION_NOT_ALLOWED",
    label: "Destination blocked",
    description:
      "Blocked: after reading outside content, the assistant tried to send to a destination that is not approved.",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  R5_SECRET_REGEX_BLOCK: {
    code: "R5_SECRET_REGEX_BLOCK",
    label: "Backup secret check",
    description:
      "Blocked by backup check: outgoing text matched a secret-like pattern.",
    typicalStatus: "403",
    alwaysOn: false,
    category: "policy",
  },
  INVALID_PAYLOAD: {
    code: "INVALID_PAYLOAD",
    label: "Invalid request",
    description:
      "Rejected: the request did not match what the tool expects (for example, an extra destination inside message text).",
    typicalStatus: "400",
    alwaysOn: true,
    category: "error",
  },
  TOOL_ERROR: {
    code: "TOOL_ERROR",
    label: "Tool error",
    description:
      "The simulated tool could not finish (for example, an unknown file); conversation state was not changed.",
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
