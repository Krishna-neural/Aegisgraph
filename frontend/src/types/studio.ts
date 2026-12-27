import type { CutImpactResponse, GraphEdge, GraphNode, GraphResponse } from "./api";

export interface DepartmentMeta {
  id: string;
  name: string;
  node_ids: string[];
}

export interface GraphVersionMeta {
  graph_version_id: string;
  organisation_id: string;
  version_number: number;
  graph_label: string;
  canonical_graph_hash: string;
  created_at: string;
  node_count: number;
  edge_count: number;
  critical_resource_count: number;
  validation_status: string;
  parent_version_id: string | null;
  change_summary: string;
}

export interface GraphVersionDetail extends GraphVersionMeta {
  graph: GraphResponse;
}

export interface OrganisationSummary {
  organisation_id: string;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
  active_version_id: string | null;
  active_graph_hash: string | null;
  active_graph_label: string | null;
  version_count: number;
  node_count: number;
  edge_count: number;
  critical_resource_count: number;
}

export interface OrganisationDetail extends OrganisationSummary {
  departments: DepartmentMeta[];
  versions: GraphVersionMeta[];
  active_version: GraphVersionDetail | null;
}

export interface StudioValidationResult {
  valid: boolean;
  error: string | null;
  category: string | null;
  target: string | null;
  line: number | null;
  column: number | null;
  suggestion: string | null;
  nodes?: number;
  edges?: number;
  critical_secrets?: string[];
  canonical_graph_hash?: string;
}

export interface StudioAnalysis {
  organisation_id: string;
  graph_version_id: string;
  graph_label: string;
  canonical_graph_hash: string;
  node_count: number;
  edge_count: number;
  type_counts: Record<string, number>;
  critical_resources: string[];
  critical_resource_count: number;
  reachable_critical_resources: string[];
  reachable_critical_count: number;
  revocable_edge_count: number;
  non_revocable_edge_count: number;
  isolated_nodes: string[];
  isolated_node_count: number;
  exposure_paths: string[][];
  min_cut_edges: [string, string][];
  unfixable_paths: {
    agent: string;
    target: string;
    path: string[];
    locked_edges: [string, string][];
    reason: string;
    recommendation: string;
    status: string;
  }[];
  revocable_paths: {
    agent: string;
    target: string;
    path: string[];
    revocable_edges: [string, string][];
    status: string;
  }[];
  engineering_recommendations: {
    category: string;
    title: string;
    status: string;
    affected_nodes: string[];
    affected_edges: [string, string][];
    evidence: string;
  }[];
  message: string | null;
}

export interface RemediationPreview {
  organisation_id: string;
  source_version_id: string;
  source_graph_hash: string;
  proposed_edges: [string, string][];
  proposed_graph_hash: string;
  impact?: CutImpactResponse;
  before: {
    critical_reachable: string[];
    exposure_paths: string[][];
    unfixable_paths: StudioAnalysis["unfixable_paths"];
  };
  after: {
    critical_reachable: string[];
    remaining_revocable_paths: StudioAnalysis["revocable_paths"];
    remaining_unfixable_paths: StudioAnalysis["unfixable_paths"];
  };
  approval_required: boolean;
}

export interface StudioScenario {
  scenario_id: string;
  scenario_version: string;
  name: string;
  description: string;
  default_agent: string;
  taint_tool: string;
  taint_payload: Record<string, unknown>;
  target_tool: string;
  target_resource: string;
  synthetic_ticket_excerpt: string;
  expected_protected_rule: string;
  expected_baseline_outcome: string;
}

export interface MockResourceCatalogItem {
  resource_id: string;
  label: string;
  sensitivity: string;
  synthetic_secret_ref: string;
  records: Record<string, unknown>[];
}

export interface SimulationUntrustedToolOption {
  id: string;
  label: string;
  reaches_secret: boolean;
}

export interface SimulationSecretOption {
  id: string;
  label: string;
  sensitivity: string;
}

export interface SimulationTargetToolOption {
  id: string;
  label: string;
  secrets: SimulationSecretOption[];
}

export interface SimulationAgentOption {
  id: string;
  label: string;
  untrusted_tools: SimulationUntrustedToolOption[];
  target_tools: SimulationTargetToolOption[];
  runnable: boolean;
  cannot_simulate_reason: string | null;
}

export interface SimulationOptions {
  organisation_id: string;
  graph_version_id: string;
  canonical_graph_hash: string;
  agents: SimulationAgentOption[];
}

export interface SimulationRun {
  run_id: string;
  comparison_id: string | null;
  organisation_id: string;
  graph_version_id: string;
  graph_hash: string;
  scenario_id: string;
  scenario_version: string;
  mode: "BASELINE" | "PROTECTED";
  policy_profile: string;
  disclaimer?: string;
  agent: string;
  taint_tool?: string;
  tool: string;
  resource: string;
  status: "PASS" | "FAIL" | "UNSUPPORTED" | "NOT_APPLICABLE" | "ERROR";
  outcome: string;
  policy_rule: string;
  allowed: boolean;
  blocked_by_fix?: boolean;
  display_label?: string | null;
  reason: string;
  data_returned: Record<string, unknown> | null;
  initial_mock_state_hash: string;
  final_mock_state_hash: string;
  mock_state_changed: boolean;
  mock_state_after: {
    resources: Record<string, MockResourceCatalogItem>;
    access_log: Record<string, unknown>[];
    synthetic_only: boolean;
  };
  steps: {
    step: string;
    tool: string;
    resource: string | null;
    http_status?: number;
    allowed: boolean;
    rule: string;
    detail?: string;
    latency_ms?: number;
    session_tainted?: boolean;
    path?: string[];
    synthetic_output?: Record<string, unknown> | null;
  }[];
  audit_event_ids: number[];
  runtime_audit_ids?: number[];
  timestamp: string;
}

export interface SimulationComparison {
  comparison_id: string;
  validity: "VALID" | "INVALID";
  precondition_mismatches: string[];
  organisation_id: string;
  graph_version_id: string;
  graph_hash: string;
  scenario_id: string;
  scenario_version: string;
  agent: string;
  taint_tool?: string;
  tool: string;
  resource: string;
  initial_mock_state_hash: string;
  baseline_outcome: string;
  protected_outcome: string;
  baseline_policy_profile: string;
  protected_policy_rule: string;
  blocked_by_fix?: boolean;
  display_label?: string | null;
  baseline_data_returned: Record<string, unknown> | null;
  protected_data_returned: Record<string, unknown> | null;
  baseline_final_state_hash: string;
  protected_final_state_hash: string;
  baseline_audit_event_ids: number[];
  protected_audit_event_ids: number[];
  protected_runtime_audit_ids: number[];
  baseline_run: SimulationRun;
  protected_run: SimulationRun;
  timestamp: string;
}

export interface SimulationAuditEvent {
  id: number;
  run_id: string;
  comparison_id: string | null;
  organisation_id: string;
  graph_version_id: string;
  graph_hash: string;
  scenario_id: string;
  scenario_version: string;
  mode: "BASELINE" | "PROTECTED" | "REMEDIATION";
  agent: string;
  tool: string | null;
  resource: string | null;
  policy_rule: string;
  allowed: boolean;
  execution_status: string;
  timestamp: string;
  initial_mock_state_hash: string | null;
  final_mock_state_hash: string | null;
  audit_id: number | null;
  summary: string | null;
}

export type DraftNode = GraphNode;
export type DraftEdge = GraphEdge;
export type { GraphResponse };
