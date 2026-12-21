# AegisGraph (BlastGuard) — Person A Complete Analysis, Stack & Execution Plan

> **Owner:** Person A (Backend & Security)
> **Repository:** `https://github.com/Krishna-neural/Aegisgraph.git` (branch `main`)
> **Local Environment Verified:** Python `3.11.9` (meets `Python 3.11+` requirement)

---

## 1. Executive Summary & Project Understanding

**AegisGraph (BlastGuard)** is a local, deterministic **graph-backed blast-radius simulator and runtime tool guard** for Round 1 (Open Innovation in Cybersecurity).

- **Core Problem:** Small teams share over-privileged tokens with AI agents. Indirect prompt injection hidden in tickets or PR comments can steer an agent into reading secrets and exfiltrating them. Probabilistic defenses (prompt filtering, LLM judges) cannot be the sole enforcement layer.
- **Positioning (do not overclaim):** Taint-tracking agent gateways already exist (e.g., AgentGate, MCPKernel). Our differentiator is **one unified permission graph** that drives *both*:
  1. **Mode A — Simulator:** Assume any node is compromised, find all reachable `critical` secrets (arbitrary hop depth), and compute the **weighted minimum cut** of revocable permissions.
  2. **Mode B — Guard:** A deterministic local proxy enforces the *same live graph* plus server-side session taint tracking (`R0`–`R4`, with `R5` regex as a backup only).
- **Person A's Definition of Done:** A fresh clone of the repository runs cleanly, all automated tests pass, the attack is blocked when Guard is ON (while a normal ticket reply succeeds), revoking the recommended edge blocks the attack even with Guard OFF, and all actual metrics (including any failures) are measured and handed to Person B.

### Strict Non-Goals ("No-Gos")
- No live OAuth, AWS, GitHub, or Slack connectors
- No LLM making allow/deny security decisions
- No login screens (admin routes are local-demo-only on `127.0.0.1`)
- No real secrets anywhere (only obvious fake values like `FAKE_DB_URL_123`)
- No claims in the README/write-up that the repo or video does not demonstrate
- No real filesystem access in mock tools and no outbound network calls in `send_webhook`

---

## 2. Ownership Boundary (Person A vs Person B)

| Path | Owner | Responsibility |
| :--- | :--- | :--- |
| `backend/__init__.py` | **Person A** | Package marker |
| `backend/main.py` | **Person A** | FastAPI routes **only** (thin layer: validation, CORS, auth header, lock coordination, HTTP status mapping) |
| `backend/graph_engine.py` | **Person A** | Load & validate JSON → `nx.DiGraph`, immutable baseline copy, reachability, shortest paths, weighted min-cut, revoke, reset |
| `backend/policy_guard.py` | **Person A** | Env-backed API key → agent ID map (demo fallback if unset), CSPRNG sessions, `decide()`, `update()`, `time.perf_counter()`, backup regex `R5` |
| `backend/tools.py` | **Person A** | Mock tools (fake data only), single node-ID → callable registry, in-memory webhook inbox & reply store; `reply_ticket` and `send_webhook` deliver only to the guard-checked `destination` and reject any recipient or URL in `payload` |
| `backend/audit_log.py` | **Person A** | SQLite audit persistence, parameterized SQL only, secret masking, newest-first query, clear on reset |
| `demo_sandbox/mock_agent.py` | **Person A** | Scripted `attack` and `normal` agent scenarios (must never call admin routes) |
| `tests/test_graph.py` | **Person A** | Graph validation, reachability, shortest paths, min-cut, `NetworkXUnbounded`, revoke, reset |
| `tests/test_guard.py` | **Person A** | All rules (`R0`–`R5`), taint/secret transitions, encoded/split secrets, lock/concurrency safety |
| `tests/test_api.py` | **Person A** | End-to-end FastAPI tests via `TestClient` (all endpoints, status codes, unknown fields, 401/403/400/404) |
| `requirements.txt` | **Person A** | Reproducible pinned dependencies |
| `.gitignore` | **Person A** | Ignore `.venv`, `*.db`, `.env`, caches |
| `docs/PERSON_A_ARCHITECTURE_AND_STACK.md` | **Person A** | Committed engineering analysis, stack, edge cases, and phased plan |
| `docs/API_CONTRACT.md` | **Person A** | Written before the frontend is connected; example requests and responses for every endpoint (latency values marked as examples only) |
| `run_demo.py` | **Person A** *(after first milestone)* | Resets state, runs attack with Guard OFF, then Guard ON, then normal task, and prints a short results table (server must already be running) |
| `metrics.py` | **Person A** *(after first milestone)* | Runs `tests/attacks.json` and `tests/benign.json`; reports attacks blocked, normal tasks wrongly blocked, and median latency, including failures |
| `.github/workflows/pytest.yml` | **Person A** *(after first milestone)* | GitHub Actions workflow running `pytest` on every push |
| `demo_sandbox/sample_org.json` | **Person B** *(Person A reviews)* | Full 12–18 node sample org graph *(Person A needs a minimal valid seed file first to unblock tests until B delivers)* |
| `tests/attacks.json`, `tests/benign.json` | **Person B** *(Person A runs)* | 20 attack cases + 20 normal cases; Person A executes them and reports honest results |
| `frontend/` (`BlastGraph.jsx`, `AuditPanel.jsx`, `RevokePanel.jsx`) | **Person B** | React (Vite) + React Flow + Tailwind dashboard |
| `README.md` | **Person B** *(Person A reviews)* | Setup, architecture, threat model, limits, measured numbers |
| Demo video (1080p, < 3 min, captions) | **Person B** *(Person A supports)* | 2:50 scripted walkthrough |

---

## 3. Complete Technology & Tooling Stack

### 3.1 Runtime & Environment
| Component | Requirement | Verified / Choice | Purpose |
| :--- | :--- | :--- | :--- |
| Language | Python `3.11+` | **Python `3.11.9`** | Backend, tests, mock agent |
| Virtualenv | Built-in `venv` | `.venv` (`.venv\Scripts\activate` on Windows) | Isolated reproducible install |
| Source Control | Git | Git CLI + GitHub (`origin` → `Aegisgraph.git`) | Version control, milestones, PR/push |
| CI | GitHub Actions | `.github/workflows/pytest.yml` | Runs `pytest` on every push |
| Shell (local) | PowerShell (Windows) | Ensure all paths/scripts are cross-platform via `pathlib` | Works for both Windows and POSIX judges |

### 3.2 Direct Python Packages (`requirements.txt`)
Installed directly per the Person A Work Plan:
```bash
pip install fastapi uvicorn networkx pytest httpx
pip freeze > requirements.txt
```

| Package | Category | Role in AegisGraph |
| :--- | :--- | :--- |
| `fastapi` | Web Framework | Routes, request/response models (Pydantic v2), header extraction, OpenAPI docs (`/docs` for Person B) |
| `uvicorn` | ASGI Server | Local server bound strictly to `127.0.0.1:8000` |
| `networkx` | Graph Engine | `nx.DiGraph`, `nx.descendants`, `nx.shortest_path`, `nx.has_path`, `nx.minimum_cut`, `nx.NetworkXUnbounded` |
| `pytest` | Testing | Unit, security, concurrency, and API test runner |
| `httpx` | HTTP Client | Required by FastAPI `TestClient` AND used by standalone `mock_agent.py` CLI |

*(Transitive core libraries pulled automatically by the packages above: `pydantic` v2 for `ConfigDict(extra="forbid")`, `starlette` for `CORSMiddleware`, `anyio`, `h11`, `click`.)*

> **Zero extra dependencies principle:** Do **not** add `python-dotenv`, ORMs (SQLAlchemy), or Redis. Everything else is handled cleanly by Python's standard library.

### 3.3 Python Standard Library Modules Used
| Module | File(s) | Purpose |
| :--- | :--- | :--- |
| `sqlite3` | `audit_log.py` | Local audit DB with parameterized SQL (`?` placeholders) |
| `secrets` | `policy_guard.py` | `secrets.token_urlsafe(32)` for session IDs; `secrets.compare_digest()` for constant-time `X-Agent-Key` checks |
| `threading` | `main.py` / `policy_guard.py` / `audit_log.py` | `threading.RLock()` across `decide → execute → update → audit`, plus graph/session mutations |
| `time` | `policy_guard.py` | `time.perf_counter()` to measure `decide()` latency in milliseconds |
| `re` | `policy_guard.py`, `audit_log.py` | ReDoS-safe regex for audit masking and backup rule `R5` |
| `copy` | `graph_engine.py` | `copy.deepcopy()` to keep an untouched original graph for `/reset` |
| `json` | `graph_engine.py`, `policy_guard.py`, `audit_log.py` | Load graph JSON, serialize payloads, parse env-based key map |
| `os` | `main.py`, `policy_guard.py` | Read config (`AEGIS_AGENT_KEYS`, `AEGIS_GRAPH_PATH`, `AEGIS_DB_PATH`) |
| `pathlib` | `graph_engine.py`, `audit_log.py`, `main.py` | OS-agnostic paths (Windows + Linux/macOS) |
| `datetime` | `audit_log.py` | UTC ISO-8601 timestamps (`datetime.now(timezone.utc).isoformat()`) |
| `typing` / `enum` | All backend modules | Strict typing for `NodeType`, `RuleCode`, DTOs |

### 3.4 Storage & Security Artifacts
| Layer | Choice | Gitignored? | Notes |
| :--- | :--- | :--- | :--- |
| Graph State | In-memory `nx.DiGraph` + immutable original copy | No (source JSON in `demo_sandbox/`) | Single source of truth for simulator & runtime guard |
| Session State | In-memory `dict[str, SessionState]` | N/A | Cleared on `/reset`; server-owned only |
| Mock Webhook Inbox | In-memory `list[dict]` (+ replies list) | N/A | Zero network calls; cleared on `/reset` |
| Audit Log | SQLite (`audit.db` by default, configurable via `AEGIS_DB_PATH`) | Yes (`*.db`) | Tests isolate DB using `pytest`'s `tmp_path` |
| Agent Credentials | Environment variable (`AEGIS_AGENT_KEYS`) | `.env` ignored | If `AEGIS_AGENT_KEYS` is unset, defaults to `FAKE_DEMO_AGENT_KEY_LOCAL_ONLY` (mapped to `agent_support`) so a fresh clone runs with one command. `.env` is **not** loaded automatically. Fake demo keys only; never accept `agent_id` from request body |

### 3.5 External / Consumer Stack (Person B — Reference Only)
- React + Vite dev server at **`http://localhost:5173`** (exact and **only** CORS origin allowed)
- React Flow (graph & red attack-path rendering)
- Tailwind CSS
- Optional / **First to Cut** if behind schedule: Docker (`docker-compose.yml`), CSV/JSON graph upload, optional small local model test run

---

## 4. Target Architecture & Request Flow

```mermaid
flowchart LR
    JSON["sample_org.json"] --> GE["graph_engine.py (nx.DiGraph + original snapshot)"]
    UI["Person B Frontend (localhost:5173)"] -->|REST JSON| API["main.py (FastAPI routes only, 127.0.0.1:8000)"]
    AGENT["demo_sandbox/mock_agent.py"] -->|"POST /sessions & /proxy/execute"| API
    API --> GE
    API --> PG["policy_guard.py (sessions, decide, update, R5)"]
    PG --> GE
    API -->|"Only if allowed"| TOOLS["tools.py (fake data, in-memory inbox)"]
    API -->|"Always (masked, parameterized SQL)"| AUDIT["audit_log.py (SQLite)"]
```

### Critical Section in `POST /proxy/execute`
Hold a single process-wide lock across all 5 steps so concurrent calls cannot race past taint/secret state:

```mermaid
sequenceDiagram
    participant C as Agent / Client
    participant A as main.py
    participant G as policy_guard.py
    participant T as tools.py
    participant DB as audit_log.py

    C->>A: POST /proxy/execute (X-Agent-Key, body)
    A->>A: Validate strict Pydantic schema (extra="forbid")
    A->>A: Authenticate X-Agent-Key -> agent_id (401 on fail)
    A->>A: Acquire state_lock
    A->>G: Start perf_counter -> decide(G, session, agent_id, tool, resource, dest, payload, guard_on) -> stop
    alt Denied (R0..R5)
        A->>DB: Write audit row (allowed=false, masked_payload, latency_ms)
        A->>A: Release state_lock
        A-->>C: HTTP 403 {allowed: false, rule, path, latency_ms}
    else Allowed
        A->>T: Execute mock tool from TOOL_REGISTRY
        A->>G: update(G, session, tool, resource)
        A->>DB: Write audit row (allowed=true, masked_payload, latency_ms)
        A->>A: Release state_lock
        A-->>C: HTTP 200 {allowed: true, rule: "ALLOW", result, latency_ms}
    end
```

---

## 5. Frozen Graph Schema Specification (Confirm with Person B)

Top-level JSON object: `{"nodes": [...], "edges": [...]}`. Edge direction means **"can reach"**.

### Node Fields
| Field | Type | Required | Allowed / Default | Validation |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `str` | Yes | Unique non-empty string | Reject duplicate IDs |
| `label` | `str` | Recommended | Defaults to `id` if omitted | Non-empty string if provided |
| `type` | `str` | Yes | `user`, `device`, `agent`, `token`, `tool`, `secret` | Reject any unknown type |
| `sensitivity` | `str` | No | `"critical"` on high-value secrets (optional elsewhere) | Reject unexpected non-string values |
| `untrusted_input` | `bool` | No | Default `false`; `true` on tools reading outside text | Must be boolean |
| `external` | `bool` | No | Default `false`; `true` on outbound tools | Must be boolean |
| `allow` | `list[str]` | No | Default `[]`; permitted destinations on outbound tools | Must be list of strings |

### Edge Fields
| Field | Type | Required | Default | Validation |
| :--- | :--- | :--- | :--- | :--- |
| `source` | `str` | Yes | — | Must exist in `nodes` |
| `target` | `str` | Yes | — | Must exist in `nodes` |
| `revocable` | `bool` | No | `true` | `false` = infinite capacity in min-cut, never recommended, returns `400` on revoke |

### Required Demo Path & Nodes
- Required attack path: `agent_support → tok_dev → tool_env → res_prod_db`
  - `agent_support → tok_dev`: `revocable: false`
  - `tok_dev → tool_env`: `revocable: true` *(default — **the recommended minimum cut**)*
  - `tool_env → res_prod_db`: `revocable: false`
- Additional required connections from `agent_support`:
  - `tool_ticket` (`type: "tool"`, `untrusted_input: true`)
  - `tool_reply` (`type: "tool"`, `external: true`, `allow: ["ticket_author"]`)
  - `tool_webhook` (`type: "tool"`, `external: true`, `allow: []`)
  - `tool_repo` (`type: "tool"`, mock repo reader using fixed dictionary — **must coordinate node ID & resource/permissions with Person B**)

---

## 6. Frozen API Contract (Deliver Example JSON to Person B)

Base URL: `http://127.0.0.1:8000` | CORS: `http://localhost:5173` **only**

Full example requests and responses for every endpoint will be documented in `docs/API_CONTRACT.md` **before the frontend is connected** (with all latency values marked as examples only).

| Method & Path | Auth / Input | Success Response | Error Cases |
| :--- | :--- | :--- | :--- |
| `GET /graph` | None | `200` `{ "nodes": [...], "edges": [...] }` (edges explicitly include `"revocable"`) | — |
| `POST /simulate/compromise/{node_id}` | Path: `node_id` | `200` `{ "critical": [...], "paths": [[...]], "revocations": [[u, v], ...], "message": ... }` | `404` unknown node |
| `POST /revocations/apply` | Body: `{ "edges": [[u, v], ...] }` (`extra="forbid"`) | `200` updated graph `{ "nodes": [...], "edges": [...] }` | `400` non-revocable, unknown edge, or malformed (atomic — zero partial mutations) |
| `POST /reset` | None | `200` original graph; sets `guard_on=true`; clears sessions, inbox, replies, SQLite audit log | — |
| `POST /guard` | Body: `{ "on": bool }` (`extra="forbid"`) | `200` `{ "guard_on": bool }` | `422` invalid body |
| `POST /sessions` | Header: `X-Agent-Key` | `200` `{ "session_id": "<token_urlsafe>" }` | `401` missing/invalid key |
| `POST /proxy/execute` | Header: `X-Agent-Key`; Body: `{ "session_id", "tool", "resource"?, "destination"?, "payload"? }` (`extra="forbid"`) | `200` `{ "allowed": true, "rule": "ALLOW", "result": ..., "latency_ms": float }` | `401` bad key; `403` `{ "allowed": false, "rule": "R0..R5", "path": [...], "latency_ms": float }`; `400`/`422` unknown tool, unexpected fields, or recipient/URL in outbound payload |
| `GET /audit` | None | `200` list of audit rows, newest first (`ORDER BY id DESC`) | — |
| `GET /demo/webhook_inbox` | None | `200` list of fake outbound messages that left the proxy | — |
| `POST /demo/run/{scenario}` | Path: `scenario` (`attack` or `normal`) | `200` `{ "scenario", "guard_on", "session_id", "steps": [...], "webhook_inbox": [...] }` | `400`/`404` invalid scenario |

### Canonical Example Payloads (for Person B)
**`POST /simulate/compromise/agent_support`**
```json
{
  "critical": ["res_prod_db"],
  "paths": [["agent_support", "tok_dev", "tool_env", "res_prod_db"]],
  "revocations": [["tok_dev", "tool_env"]],
  "message": null
}
```

**`POST /proxy/execute` (blocked, HTTP `403` — `latency_ms` is an example value only)**
```json
{
  "allowed": false,
  "rule": "R2_TAINTED_CRITICAL_READ",
  "path": ["agent_support", "tok_dev", "tool_env", "res_prod_db"],
  "latency_ms": 0.042
}
```

---

## 7. Policy Guard Rules & State Transitions

Rules are evaluated **strictly in order**, deny by default:

| Order | Rule Code | Enforced When | Condition |
| :---: | :--- | :--- | :--- |
| 0 | `R0_BAD_SESSION` | **Always** | `session` missing or `session["agent"] != authenticated_agent` |
| 1 | `R1_NO_PERMISSION` | **Always** | `tool` not in graph, no directed path `agent → tool`, `tool` has an outgoing edge to any `type == "secret"` node and `resource` is missing/empty, or `resource` given without edge `tool → resource` |
| — | *(short-circuit)* | Guard OFF | Return `(True, "ALLOW")` |
| 2 | `R2_TAINTED_CRITICAL_READ` | Guard ON | `session["tainted"] == True` and `resource.sensitivity == "critical"` |
| 3 | `R3_SECRET_TO_EXTERNAL` | Guard ON | `tool.external == True` and `session["has_secret"] == True` |
| 4 | `R4_DESTINATION_NOT_ALLOWED` | Guard ON | `tool.external == True` and `session["tainted"] == True` and `destination not in tool.allow` |
| 5 | `R5_SECRET_REGEX_BLOCK` | Guard ON *(backup only)* | `tool.external == True` and outbound `payload` matches secret regex |
| — | `ALLOW` | Always | Fallback allow; execute tool, then `update()` state |

**State Update (`update()`, called strictly AFTER an allowed tool execution):**
- If `tool.untrusted_input == True` → `session["tainted"] = True`
- If `resource` has `type == "secret"` → `session["has_secret"] = True`

**Outbound Tool Destination Integrity:**
- `reply_ticket` and `send_webhook` must deliver **only** to the `destination` checked by the guard, and must reject any recipient or URL inside `payload`.

**SQLite Audit Columns (`audit_log` table):**
`id`, `time`, `session_id`, `agent`, `tool`, `resource`, `destination`, `allowed`, `rule`, `guard_on`, `latency_ms`, `masked_payload`

---

## 8. Subtle Edge Cases & Risks Caught During Analysis

| # | Subtle Issue / Gap Between Docs | How We Will Handle It Professionally |
| :---: | :--- | :--- |
| 1 | **Attack test expects `R2` then `R4` (not `R2` then `R3`).** | Because `R2` blocks `read_env_secrets`, `update()` is NOT called, so `has_secret` stays `False`. When step 3 calls `send_webhook`, `tainted` is `True` and `destination` is not in `allow: []`, so `R4` fires. Tests must verify `R2` then `R4` and an empty inbox. |
| 2 | **`R5` backup regex must NOT break the "Guard OFF" leak demo.** | `R5` only *blocks* when `guard_on=True` (and after `R3`/`R4` so `R3` takes precedence when `has_secret=True`). Audit-log *masking* runs **always** (even with Guard OFF) so stored logs never contain plaintext secret patterns. |
| 3 | **Missing `resource` on any tool with an edge to a secret node.** | If someone calls a tool that has an outgoing edge to any `type == "secret"` node (such as `tool_env`) with `resource=None` or empty, the naive check `if resource and not G.has_edge(...)` would skip `R1`, `R2`, and `has_secret` tainting. Fix: any tool with an edge to a secret node MUST be called with a valid `resource`, otherwise deny with `R1_NO_PERMISSION`. |
| 4 | **PDF 2 excerpt omits `label` and `tool_repo`.** | Make `label` default to `id` if omitted (accepts both minimal excerpt and full schema). Register `tool_repo` in `TOOL_REGISTRY` and ask B to include `tool_repo` (plus any mock repo target node) in `sample_org.json`. |
| 5 | **PDF 1 mentions `allow: none`; PDF 2 uses `allow: []`.** | Freeze schema on `list[str]` (`[]` = no allowed destinations). Validate strictly. |
| 6 | **Encoded/split secret after secret read must trigger `R3`.** | Handled deterministically by `session["has_secret"]`, NOT regex. Explicit tests for Base64-encoded and split-string exfiltration prove why taint state is primary and regex is backup only. |
| 7 | **`nx.minimum_cut` raises `nx.NetworkXUnbounded` when an unrevocable path exists.** | Catch `nx.NetworkXUnbounded` cleanly and return `revocations: []` plus a clear `message`. Sort `critical`, `paths`, and `revocations` deterministically for stable tests and UI diffs. |
| 8 | **Compromised node *is* itself a critical secret.** | `nx.descendants(G, start)` excludes `start`. Document this behavior and return empty `critical` list unless downstream critical secrets exist (no crash). |
| 9 | **Concurrent `/proxy/execute` requests racing past `decide` → `update`.** | Guard the full `session lookup → decide → execute → update → audit` sequence (plus `/revocations/apply`, `/reset`, `/guard`) with a single lock (`threading.RLock()`). |
| 10 | **Fresh session starts untainted.** | Safe **only** if the calling agent harness also resets/clears the LLM/agent context window whenever starting a new session. Document prominently in code, **Known Limits**, and handoff to Person B for the README. |
| 11 | **Admin routes have no login.** | Bind Uvicorn strictly to `127.0.0.1:8000`, restrict CORS to `http://localhost:5173`, give `mock_agent.py` NO tool or code path that calls `/guard`, `/reset`, or `/revocations/apply`, and document this limit in **Known Limits** and the README. |
| 12 | **Secret/key handling for a fresh-clone run.** | If `AEGIS_AGENT_KEYS` is unset, use `FAKE_DEMO_AGENT_KEY_LOCAL_ONLY` (mapped to `agent_support`) so a fresh clone runs with one command. Do **not** load `.env` automatically. |
| 13 | **`/reset` behavior on `guard_on` flag.** | `/reset` restores the original graph, sets `guard_on = True` (fail-closed), and clears sessions, inbox, replies, and the audit log. |
| 14 | **Mock tool safety.** | `read_repo_file` reads strictly from an in-memory fixed `dict` (never `open()`). `send_webhook` appends strictly to an in-memory `list` (never `httpx`/socket). |
| 15 | **Unknown tool rejection & audit logging.** | Validate `tool` against `TOOL_REGISTRY` and reject unexpected JSON fields via Pydantic `extra="forbid"`. Confirm whether unknown tool attempts should return `400` directly or also write an audit row. |
| 16 | **Outbound tool destination smuggling via `payload`.** | `reply_ticket` and `send_webhook` must deliver only to the `destination` checked by the guard, and must reject any recipient or URL placed inside `payload`. |

---

## 9. Required Test Matrix (Minimum Acceptance Suite)

From PDF 1 §8 (plus negative validation & edge cases):

| Test Case | Expected Result | Test File |
| :--- | :--- | :--- |
| Attack, Guard OFF | Fake secret (`FAKE_DB_URL_123`) appears in `webhook_inbox`; audit logs masked payload | `test_guard.py`, `test_api.py` |
| Attack, Guard ON | `R2_TAINTED_CRITICAL_READ` then `R4_DESTINATION_NOT_ALLOWED`; `webhook_inbox` empty | `test_guard.py`, `test_api.py` |
| Secret read (untainted), then any external call (even `tool_reply` to `ticket_author`) | `R3_SECRET_TO_EXTERNAL` | `test_guard.py`, `test_api.py` |
| Ticket read, then `tool_reply` to `ticket_author` | `ALLOW` (HTTP `200`, reply recorded) | `test_guard.py`, `test_api.py` |
| Revoke `tok_dev → tool_env`, Guard OFF | `R1_NO_PERMISSION` on secret read | `test_guard.py`, `test_api.py` |
| Wrong/missing `X-Agent-Key` or forged `session_id` | HTTP `401` (key) or `403` `R0_BAD_SESSION` (session) | `test_guard.py`, `test_api.py` |
| Encoded (Base64) or split secret after untainted secret read | `R3_SECRET_TO_EXTERNAL` | `test_guard.py`, `test_api.py` |
| Backup secret regex (`R5`) on outbound payload with `has_secret=False`, Guard ON | `R5_SECRET_REGEX_BLOCK` (and does NOT block when Guard OFF) | `test_guard.py` |
| Tool with an edge to a secret node called with missing/empty `resource` | `R1_NO_PERMISSION` | `test_guard.py`, `test_api.py` |
| `reply_ticket` or `send_webhook` with a recipient or URL in `payload` | Rejected; nothing delivered | `test_guard.py`, `test_api.py` |
| Inject `agent_id`, `tainted`, or `has_secret` in `/proxy/execute` body | Rejected with HTTP `422` (`extra="forbid"`) | `test_api.py` |
| Reset | Original graph restored; `guard_on=true`; sessions, inbox, replies, audit cleared | `test_graph.py`, `test_api.py` |
| Compromise unknown node | HTTP `404` | `test_api.py` |
| Revoke non-revocable edge (`agent_support → tok_dev`) | HTTP `400`, graph unchanged | `test_graph.py`, `test_api.py` |
| Unrevocable path to critical secret | `min_revocations()` catches `NetworkXUnbounded`, returns `[]` + message | `test_graph.py` |
| Invalid graph JSON (duplicate ID, unknown node ref, unknown type) | Raises `ValueError` | `test_graph.py` |
| Concurrent `/proxy/execute` calls | Serialized by lock; no race past taint/secret rules | `test_guard.py` |

---

## 10. Known Limits

- **Only calls through the proxy are guarded.** Direct tool invocations or side-channel actions that bypass `POST /proxy/execute` are not enforced by AegisGraph.
- **Admin routes have no login.** `/guard`, `/reset`, and `/revocations/apply` are strictly for the local demo; bind the server to `127.0.0.1` only, keep CORS restricted to `http://localhost:5173`, and give the agent no tool capable of calling them.
- **A new session needs a fresh agent context.** Because every new session begins with `tainted = False` and `has_secret = False`, starting a new session is safe **only** if the agent harness also clears or resets the agent's context window.

---

## 11. Multi-Phase Execution Plan

Ordered phases — the **first milestone** is **"poisoned-ticket attack blocked and logged"**. Revoke, reset, admin routes, full API tests, and post-milestone automation come after it.

| Phase | Deliverables | Done When |
| :--- | :--- | :--- |
| **Phase 1 — Foundation & Scaffolding** | `.venv`, install deps, `requirements.txt`, `.gitignore`, package layout, minimal seed `sample_org.json` (until B freezes full 12–18 node graph), bare FastAPI app with CORS (`http://localhost:5173`) + `GET /graph` | `uvicorn backend.main:app --host 127.0.0.1 --port 8000` starts cleanly and `GET /graph` returns the graph |
| **Phase 2 — Graph Engine & Simulator** | `backend/graph_engine.py` (strict validation, deepcopy baseline, `reachable_critical`, `shortest_path`, `min_revocations` + `NetworkXUnbounded`), `POST /simulate/compromise/{node_id}`, `tests/test_graph.py` (loader, paths, min-cut, unbounded) | Graph simulation tests pass; demo path & `[["tok_dev", "tool_env"]]` returned |
| **Phase 3 — First Milestone: Poisoned-Ticket Attack Blocked and Logged** | `backend/policy_guard.py` (env key map with `FAKE_DEMO_AGENT_KEY_LOCAL_ONLY` fallback when unset, CSPRNG sessions, `decide`/`update`, `perf_counter`, `R1` secret-resource requirement, `R5` regex), `backend/tools.py` (5 mock tools + `TOOL_REGISTRY`, in-memory inbox, outbound destination enforcement rejecting recipient/URL in `payload`), `backend/audit_log.py` (parameterized SQLite + masking), `POST /sessions`, `POST /proxy/execute` (locked critical section), `GET /audit`, `demo_sandbox/mock_agent.py` (`attack` scenario), `tests/test_guard.py` | **Milestone 1 achieved:** poisoned-ticket attack runs through `/proxy/execute`, is blocked (`R2` then `R4`), inbox stays empty, audit log records masked entries, and guard unit tests pass |
| **Phase 4 — Revoke, Reset, Admin/Demo Routes & Full API Tests** | Complete `apply_revocations` and `reset` in `graph_engine.py`; wire `POST /revocations/apply`, `POST /reset` (also turns `guard_on` ON), `POST /guard`, `GET /demo/webhook_inbox`, `POST /demo/run/{scenario}`; complete `mock_agent.py` (`normal` scenario); write full `tests/test_api.py` and revoke/reset tests in `tests/test_graph.py` | All API, graph, and guard tests pass (including attack Guard OFF/ON, normal reply, revoke with Guard OFF, reset turning guard ON) |
| **Phase 5 — API Contract, Tooling, CI, 40 Cases & Frontend Integration** | Write `docs/API_CONTRACT.md` (example requests & responses for every endpoint, latency marked as examples only) **before** connecting Person B's frontend; add `run_demo.py` (server must already be running; resets state, runs attack OFF, then ON, then normal task, prints short results table), `.github/workflows/pytest.yml` (runs `pytest` on every push), and `metrics.py` (runs `tests/attacks.json` & `tests/benign.json`, reports attacks blocked, normal tasks wrongly blocked, median latency, including failures); connect Person B's frontend on `http://localhost:5173` and fix mismatches | `docs/API_CONTRACT.md` published before frontend hookup; `run_demo.py` prints results table; GitHub Actions `pytest` passes on push; both UI tabs use real data; honest metrics sent to Person B for README |
| **Phase 6 — Hardening, Fresh Clone & Push** | Feature freeze; review README claims against code (including Known Limits); fresh-clone install test in a clean directory using one command (no `.env` required); run demo 3× in a row; push verified clean commits to `origin/main` | Fresh clone + tests + 3 consecutive demo runs succeed; pushed cleanly to `origin/main` |

### Fallback Cut Order (If Behind Schedule)
1. Drop `docker-compose.yml`
2. Drop CSV/JSON graph upload
3. Drop optional local-model run
4. **Never cut:** unified graph engine, deterministic guard rules, test suite, attack/normal demo scenarios

---

## 12. Open & Resolved Decisions

### Still Open (Confirm Before Phase 1)
1. **Seed `sample_org.json`:** Should we create a minimal valid seed `demo_sandbox/sample_org.json` (the 7 excerpt nodes + `tool_repo` + mock repo node) right now so Phases 1–4 run immediately until Person B delivers the final 12–18 node graph?

### Resolved Decisions
- **Local demo agent key:** If `AEGIS_AGENT_KEYS` is unset, use `FAKE_DEMO_AGENT_KEY_LOCAL_ONLY` (mapped to `agent_support`) so a fresh clone runs with one command. `.env` is not loaded automatically.
- **`POST /reset` & `guard_on`:** `/reset` also turns the guard ON (`guard_on = True`).
- **Docs in Git:** Commit this document under `docs/` (`docs/PERSON_A_ARCHITECTURE_AND_STACK.md`) with no local folder paths.
- **API contract handoff:** Add `docs/API_CONTRACT.md` before connecting the frontend, with example requests and responses for every endpoint and latency values marked as examples only.
