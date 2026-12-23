export type NodeType = "user" | "device" | "agent" | "token" | "tool" | "secret";

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  sensitivity?: string;
  untrusted_input?: boolean;
  external?: boolean;
  allow?: string[];
}

export interface GraphEdge {
  source: string;
  target: string;
  revocable: boolean;
}

export interface GraphResponse {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface SimulateResponse {
  critical: string[];
  paths: string[][];
  revocations: [string, string][];
  message: string | null;
  also_affected?: { node: string; loses: string[] }[];
}

export interface DrillResponse {
  agent: string;
  guard_on: boolean;
  steps: { step: string; tool: string; allowed: boolean; rule: string }[];
}

export interface OverviewResponse {
  sources: string[];
  critical: string[];
  critical_count: number;
  paths: string[][];
  revocations: [string, string][];
  revoked_edges: [string, string][];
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

export type ConnectionState = "connecting" | "connected" | "disconnected";

export type NavTab =
  | "overview"
  | "simulator"
  | "graph"
  | "guard"
  | "audit"
  | "revocation"
  | "scenarios"
  | "settings";
