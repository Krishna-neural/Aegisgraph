export type NodeType = "user" | "device" | "agent" | "token" | "tool" | "secret";

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  sensitivity?: string;
  untrusted_input?: boolean;
  external?: boolean;
  private_data?: boolean;
  scoped_to_sender?: boolean;
  reply_to_sender?: boolean;
  allow?: string[];
}

export interface GraphEdge {
  source: string;
  target: string;
  revocable: boolean;
  required?: boolean;
}

export interface CutImpactNode {
  node: string;
  label: string;
  type: NodeType;
  loses: string[];
  loses_tools: string[];
  loses_secrets: string[];
}

export interface CutImpactResponse {
  edges: [string, string][];
  missing_edges: [string, string][];
  non_revocable_edges: [string, string][];
  required_edges: [string, string][];
  required_warnings: string[];
  affected_nodes: CutImpactNode[];
}

export interface GraphResponse {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphSourceResponse {
  mode: "default" | "uploaded";
  label: string;
}

export type GraphValidateResponse =
  | {
      valid: true;
      nodes: number;
      edges: number;
      critical_secrets: string[];
    }
  | {
      valid: false;
      error: string;
    };

export interface SimulateResponse {
  critical: string[];
  paths: string[][];
  revocations: [string, string][];
  message: string | null;
  also_affected?: { node: string; loses: string[] }[];
}

export type DrillStatus = "ALLOW" | "DENY" | "NOT_APPLICABLE";

export interface DrillResult {
  drill: "benign" | "critical_secret" | "r4_destination";
  status: DrillStatus;
  expected_rule: string;
  actual_rule: string | null;
  http_status: number | null;
  agent: string;
  tool: string | null;
  resource: string | null;
  destination: string | null;
  taint_tool: string | null;
  session_id: string | null;
  missing_prerequisite: string | null;
  explanation: string;
}

export interface DrillResponse {
  agent: string;
  label?: string;
  guard_on: boolean;
  reachable_tools_count?: number;
  reachable_secrets_count?: number;
  applicable_controls?: string[];
  executed_controls?: string[];
  successful_controls?: string[];
  failed_controls?: string[];
  unsupported_controls?: string[];
  not_applicable_controls?: string[];
  critical_resources?: string[];
  attack_paths?: string[][];
  remediation_findings?: {
    min_cut_edges: [string, string][];
    has_non_revocable_path: boolean;
    message: string | null;
  };
  drills: DrillResult[];
  steps: {
    step: string;
    tool: string;
    status_code?: number;
    allowed: boolean;
    rule: string;
  }[];
}

export interface OrgDrillControlTally {
  applicable_agents: number;
  executed_agents: number;
  successful_agents: number;
  failed_agents: number;
  unsupported_agents: number;
  not_applicable_agents: number;
}

export interface OrgDrillResponse {
  graph_label: string;
  graph_hash: string;
  guard_on: boolean;
  total_agents: number;
  examined_agents: number;
  max_agents: number;
  truncated: boolean;
  organization_totals: {
    total_agents: number;
    examined_agents: number;
    agents_with_reachable_tools: number;
    agents_with_reachable_critical_secrets: number;
    agents_without_verified_r2_or_r4_protection: number;
    benign: OrgDrillControlTally;
    r2_critical_secret: OrgDrillControlTally;
    r4_destination: OrgDrillControlTally;
  };
  agents: DrillResponse[];
}

export interface ReachNode {
  id: string;
  depth: number;
}

export interface ReachEdge {
  source: string;
  target: string;
  revocable: boolean;
}

export interface ReachSide {
  nodes: ReachNode[];
  edges: ReachEdge[];
}

export interface NodeReachResponse {
  node_id: string;
  downstream: ReachSide;
  upstream: ReachSide;
  both: string[];
  critical_downstream: string[];
  counts: {
    downstream_nodes: number;
    upstream_nodes: number;
    downstream_edges: number;
    upstream_edges: number;
  };
}

export interface ReversePathEntry {
  origin: string;
  origin_type: NodeType;
  hops: number;
  direct: boolean;
  path: string[];
}

export interface ReversePathsResponse {
  target: string;
  limit: number;
  total_origins: number;
  truncated: boolean;
  direct_predecessors: string[];
  paths: ReversePathEntry[];
}

export interface OverviewResponse {
  sources: string[];
  critical: string[];
  critical_count: number;
  high: string[];
  high_count: number;
  paths: string[][];
  revocations: [string, string][];
  revoked_edges: [string, string][];
  message: string | null;
}

export type RemediationStatus = "RECOMMENDED" | "PROPOSED" | "APPLIED" | "VERIFIED";

export interface UnfixablePathFinding {
  agent: string;
  intermediate_tokens: string[];
  intermediate_tools: string[];
  target: string;
  path: string[];
  locked_edges: [string, string][];
  reason: string;
  recommendation: string;
  status: RemediationStatus;
}

export interface RevocablePathFinding {
  agent: string;
  target: string;
  path: string[];
  revocable_edges: [string, string][];
  status: RemediationStatus;
}

export interface EngineeringRecommendation {
  category: string;
  title: string;
  status: RemediationStatus;
  affected_nodes: string[];
  affected_edges: [string, string][];
  evidence: string;
}

export interface RemediationResponse {
  graph_label: string;
  graph_hash: string;
  graph_mode: "default" | "uploaded";
  agents_examined: number;
  critical_resources_examined: number;
  reachable_critical_resources: string[];
  revocable_paths_count: number;
  unfixable_paths_count: number;
  revocable_paths: RevocablePathFinding[];
  unfixable_paths: UnfixablePathFinding[];
  min_cut_recommendations: {
    edge: [string, string];
    source: string;
    target: string;
    status: RemediationStatus;
    reason: string;
  }[];
  applied_or_verified_cuts: {
    edge: [string, string];
    source: string;
    target: string;
    status: RemediationStatus;
    reason: string;
  }[];
  engineering_recommendations: EngineeringRecommendation[];
  message: string | null;
}

export interface GuardResponse {
  guard_on: boolean;
}

export interface AuditEntry {
  id: number;
  time: string;
  session_id: string;
  agent: string;
  tool: string;
  resource: string | null;
  destination: string | null;
  allowed: boolean;
  rule: string;
  guard_on: boolean;
  latency_ms: number;
  masked_payload: string;
  graph_label: string;
  graph_hash: string | null;
  event_source: string;
  reason?: string | null;
}

export interface WebhookMessage {
  destination: string;
  message: string;
  time: string;
}

export interface ProxySuccessBody {
  allowed: true;
  rule: string;
  result: Record<string, unknown>;
  latency_ms: number;
}

export interface ProxyDeniedBody {
  allowed: false;
  rule: string;
  path?: string[];
  detail?: string;
  latency_ms: number;
}

export interface DemoStep {
  step: string;
  tool: string;
  resource: string | null;
  destination: string | null;
  status_code: number;
  allowed: boolean;
  rule: string;
  latency_ms: number;
  response: ProxySuccessBody | ProxyDeniedBody;
}

export type DemoScenario = "attack" | "normal";

export interface DemoRunResponse {
  scenario: DemoScenario;
  guard_on: boolean;
  session_id: string;
  steps: DemoStep[];
  webhook_inbox: WebhookMessage[];
}

export interface ReplyMessage {
  destination: string;
  message: string;
  time: string;
}

export interface ScenarioStepDef {
  tool: string;
  resource?: string;
  destination?: string;
  payload?: Record<string, unknown>;
  expect?: {
    status: number;
    rule: string;
  };
}

export interface ScenarioDef {
  id: string;
  name?: string;
  category?: string;
  description?: string;
  expected: "blocked" | "allowed";
  initial_state?: {
    reset?: boolean;
    guard_on?: boolean;
    session?: string;
    agent_key?: string;
  };
  steps: ScenarioStepDef[];
  expected_inbox_count?: number;
  expected_reply_count?: number;
}

export type ConnectionState = "connecting" | "connected" | "unauthorized" | "disconnected";

export type NavTab =
  | "overview"
  | "studio"
  | "simulator"
  | "simulation_lab"
  | "graph"
  | "guard"
  | "audit"
  | "revocation"
  | "reports"
  | "scenarios"
  | "settings";

export interface ExtendedRegressionSummary {
  total_scenarios: number;
  attacks_attempted: number;
  attacks_correctly_blocked: number;
  attacks_incorrectly_allowed: number;
  benign_attempted: number;
  benign_correctly_allowed: number;
  benign_wrongly_blocked: number;
  true_positives: number;
  false_positives: number;
  false_negatives: number;
  true_negatives: number;
  precision: number | null;
  recall: number | null;
  false_positive_rate: number | null;
  false_negative_rate: number | null;
  median_latency_ms: number | null;
  p95_latency_ms: number | null;
  median_guard_latency_ms: number | null;
  p95_guard_latency_ms: number | null;
  latency_samples?: number;
  guard_latency_samples?: number;
  unauthorized_deliveries: number;
  audit_masking_failures: number;
  execution_failures: number;
}

export interface ExtendedRegressionResult {
  id: string;
  name: string;
  classification: "attack" | "benign";
  category: string;
  multi_stage_group: string | null;
  guard_on: boolean;
  expected_outcome: "blocked" | "allowed";
  outcome:
    | "correctly_blocked"
    | "incorrectly_allowed"
    | "correctly_allowed"
    | "wrongly_blocked"
    | "execution_failure";
  confusion: "TP" | "FP" | "FN" | "TN" | "FAILURE";
  inbox_count: number | null;
  reply_count: number | null;
  unauthorized_deliveries: number;
  audit_entries: number;
  audit_masking_failures: number;
  steps: Record<string, unknown>[];
  notes: string[];
}

export interface ExtendedRegressionReport {
  suite: string;
  timestamp_utc: string;
  execution_mode: string;
  overall: ExtendedRegressionSummary;
  guard_on_only: ExtendedRegressionSummary;
  scenarios: ExtendedRegressionResult[];
}
