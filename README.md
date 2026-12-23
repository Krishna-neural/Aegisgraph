# AegisGraph (BlastGuard)

AegisGraph maps what AI agents can reach, shows the smallest revocable permissions that break risky paths, and enforces the same permission graph when agents call tools.

A local, deterministic graph-backed blast-radius simulator and runtime tool guard for AI-agent tool calls.

---

## Problem

AI agents connected to developer tools can read untrusted external content (such as support tickets) and then be tricked into reading sensitive secrets or sending data to unauthorized destinations. Prompt-level instructions alone cannot guarantee containment.

AegisGraph addresses this with two layers backed by one shared permission graph:

1. **Before execution (Blast-Radius Simulation):** Finds every critical secret reachable from a node or across the organization and computes the minimum number of revocable permissions to disconnect access.
2. **During execution (Runtime Policy Guard):** Routes every agent tool call through a deterministic proxy (`R0`–`R5`), tracks session taint and secret access server-side, validates outbound destinations separately from payloads, and writes secret-masked audit logs to SQLite.

---

## Features

- **Unified Directed Permission Graph:** Strict JSON schema validation (`nodes` and `edges`), immutable baseline copy, arbitrary-depth reachability, deterministic shortest paths, and atomic batch revocations.
- **Organization-Wide Exposure & Minimum-Cut:** `GET /overview` computes exposure across all `agent`, `user`, and `device` nodes using one combined multi-source, super-sink minimum cut (`networkx`), deriving `revoked_edges` from `baseline - active`.
- **Single-Node Compromise Simulator:** `POST /simulate/compromise/{node_id}` returns reachable critical secrets, shortest attack paths, and recommended unit-cost revocable edges.
- **Node Reachability Highlighting:** Selecting any node in the Security Graph calls `GET /graph/reach/{node_id}` to display and highlight its full downstream and upstream reachability (all reachable nodes and active induced edges, including alternative routes and cycles), shortest-path depths, and reachable critical secrets.
- **Deterministic Runtime Guard (`R0`–`R5`):**
  - `R0_BAD_SESSION` *(always active)* — rejects missing, forged, or cross-agent sessions.
  - `R1_NO_PERMISSION` *(always active)* — rejects unknown tools, missing agent-to-tool paths, invalid/mismatched resources, or secret-reaching tools called without an explicit resource.
  - `R2_TAINTED_CRITICAL_READ` *(Guard ON)* — blocks critical secret reads in tainted sessions.
  - `R3_SECRET_TO_EXTERNAL` *(Guard ON)* — blocks external tool calls once `has_secret` is true (independent of encoding or split payloads).
  - `R4_DESTINATION_NOT_ALLOWED` *(Guard ON)* — blocks tainted external calls to destinations outside the tool's graph allowlist.
  - `R5_SECRET_REGEX_BLOCK` *(Guard ON)* — backup regex check for outbound payloads matching known fake-secret patterns.
- **Outbound Destination Integrity:** `tool_reply` and `tool_webhook` accept only `{"message": "<string>"}` in `payload`. Any extra routing key (`to`, `recipient`, `url`, `uri`, etc.) is rejected with HTTP `400` (`INVALID_PAYLOAD`) and audited with secrets masked.
- **SQLite Audit Logging & Secret Masking:** Parameterized SQLite queries, UTC ISO-8601 timestamps, nested payload masking (active even when Guard is OFF), and measured guard decision latency (`time.perf_counter()`).
- **Strict Graph Upload & Preview:** Upload only graphs matching the `{nodes, edges}` schema. The UI validates a file with `POST /graph/validate`, shows the exact validation error or a summary preview (`nodes`, `edges`, `critical_secrets`), and calls `POST /graph/import` only after confirmation. Importing or restoring `sample_org.json` (`POST /graph/sample`) clears sessions, the webhook inbox, and replies and turns Guard ON, while **keeping the audit log** so configuration changes never erase evidence. `POST /reset` clears everything (graph baseline, sessions, inbox, replies, audit log, and Guard ON).
- **8-Section Dashboard (`frontend/`):** Overview, Attack Simulator, Security Graph, Runtime Guard, Audit Logs, Revocation Analysis, Scenario Explorer (40 core `"Expected"` cases, plus a secondary Extended regression tests view), and Settings / API Status — zero agent keys in browser code and no in-browser graph engine.
- **Demo & Metrics Tooling:** `run_demo.py` (6-stage demo) and `metrics.py` (40-scenario evaluator writing sanitized JSON reports to `reports/metrics_report.json`).

### R2 vs. R3

| | R2 (`R2_TAINTED_CRITICAL_READ`) | R3 (`R3_SECRET_TO_EXTERNAL`) |
| :--- | :--- | :--- |
| **Blocks** | Reading a critical secret | Any external tool call |
| **Needs this session state** | `tainted` (untrusted input was read) | `has_secret` (a secret was read) |
| **Applies to** | Critical secrets only | Any secret, including staging |
| **Example** | Staging read is allowed: it is not critical | Later webhook is blocked: a secret was read |

R2 applies to critical secrets only; R3 applies to any secret. Reading the medium-sensitivity staging secret is allowed, but blocks external calls for the rest of that session. R5 is a backup, not universal detection. Guard OFF disables R2 to R5 only.

---

## Architecture

```text
+-----------------------------------+
|  Frontend (React + Vite :5173)    |
|  No agent keys; uses /demo/run/*, |
|  read-only views & local admin    |
+----------------+------------------+
                 |
                 v
+----------------+------------------+       +-------------------------------+
|  FastAPI Backend (127.0.0.1:8000) |<----->|  Graph Engine (NetworkX)      |
|  Shared threading.RLock()         |       |  sample_org.json + baseline   |
|  Origin check on admin/demo POST  |       |  Sim, min-cut, atomic revoke  |
+--------+-----------------+--------+       +-------------------------------+
         |                 |
         v                 v
+--------+--------+  +-----+-----------------+
|  Policy Guard   |  |  SQLite Audit Log     |
|  R0 - R5 rules  |  |  audit.db             |
|  Server sessions|  |  Masked payloads      |
+--------+--------+  +-----------------------+
         |
         v
+--------+--------------------------+
|  Mock Tools (in-memory only)      |
|  tool_ticket, tool_repo, tool_env |
|  tool_reply, tool_webhook         |
+-----------------------------------+
```

> Agent clients authenticate with `X-Agent-Key` against `POST /sessions` and `POST /proxy/execute`. The browser dashboard never holds an agent key and runs scenarios only through `POST /demo/run/{scenario}`, which reuses the exact same proxy and policy guard.

---

## Tech Stack

- **Backend:** Python 3.11+, FastAPI, Uvicorn, NetworkX, SQLite (`sqlite3`), Pytest, HTTPX
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Flow (`@xyflow/react`), Recharts, Lucide React
- **CI:** GitHub Actions (`.github/workflows/pytest.yml` runs `pytest -q` on every push)

---

## Project Structure

```text
.
├── .env.example                 # Configuration template (not auto-loaded)
├── .github/workflows/pytest.yml # Push CI workflow
├── backend/
│   ├── __init__.py
│   ├── audit_log.py             # SQLite audit log & recursive secret masking
│   ├── graph_engine.py          # Graph schema validation, reachability, min-cut, revocations
│   ├── main.py                  # FastAPI routes, shared RLock, CORS & Origin checks
│   ├── policy_guard.py          # Key auth, server sessions, R0-R5 enforcement
│   └── tools.py                 # TOOL_REGISTRY and fake in-memory mock tools
├── demo_sandbox/
│   ├── mock_agent.py            # Scripted attack/normal runner via proxy logic
│   └── sample_org.json          # 18-node, 18-edge organization permission graph
├── docs/
│   ├── API_CONTRACT.md          # Complete HTTP API contract & frontend notes
│   └── PERSON_A_ARCHITECTURE_AND_STACK.md  # Locked project blueprint
├── frontend/
│   ├── package.json
│   ├── tsconfig.app.json
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx
│       ├── lib/                 # API client (VITE_API_URL), rule labels, formatters
│       ├── types/api.ts
│       └── components/          # 8 dashboard sections, React Flow graph, modals
├── metrics.py                   # Evaluates tests/attacks.json & tests/benign.json
├── nightfall_eval.py            # Evaluates tests/nightfall_scenarios.json (sandbox-only)
├── reports/
│   ├── metrics_report.json      # Generated sanitized metrics output
│   └── nightfall_metrics.json   # Generated extended regression metrics output
├── requirements.txt
├── run_demo.py                  # 6-stage demo automation script
└── tests/
    ├── attacks.json             # 20 expected-blocked scenarios (ATK-01..ATK-20)
    ├── benign.json              # 20 expected-allowed scenarios (BEN-01..BEN-20)
    ├── nightfall_scenarios.json # 41 synthetic extended regression scenarios (NF-01..NF-41)
    ├── test_api.py
    ├── test_graph.py
    ├── test_guard.py
    ├── test_import_audit.py
    ├── test_judge_fixes.py
    ├── test_nightfall.py
    ├── test_node_reach.py
    ├── test_org_aware_drill.py
    └── test_scripts.py
```

---

## Setup

### Backend (Python 3.11+)

**Windows PowerShell:**

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

**macOS / Linux:**

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

### Frontend (Node.js & npm)

```bash
npm --prefix frontend install
```

> `.env` files are **not** loaded automatically. If you want to override defaults (`AEGIS_AGENT_KEYS`, `AEGIS_GRAPH_PATH`, `AEGIS_DB_PATH`), export environment variables in your shell before starting the server. See [.env.example](.env.example).

---

## Running Locally

### 1. Start the Backend (`127.0.0.1:8000`)

**Default single-key local mode** (if `AEGIS_AGENT_KEYS` is unset, the server falls back to the local-only demo key `FAKE_DEMO_AGENT_KEY_LOCAL_ONLY` mapped to `agent_support`):

```powershell
# Windows PowerShell
.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

```bash
# macOS / Linux
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Bind strictly to `127.0.0.1` — never `0.0.0.0`.

### 2. Start the Frontend (`http://localhost:5173`)

Optionally configure `VITE_API_URL` (defaults to `http://127.0.0.1:8000`):

```powershell
# Windows PowerShell (optional override)
$env:VITE_API_URL = "http://127.0.0.1:8000"
npm --prefix frontend run dev
```

```bash
# macOS / Linux
VITE_API_URL=http://127.0.0.1:8000 npm --prefix frontend run dev
```

Open `http://localhost:5173`. The backend CORS and `Origin` allowlists specifically expect `http://localhost:5173` (and `http://127.0.0.1:8000` for admin/demo `Origin` checks).

### 3. Check That the Backend Is Connected

- **In the UI header:** Status starts as `Connecting` and changes to `Connected` (with `Guard ON` / `Guard OFF`) only after real requests succeed.
- **In Settings / API Status:** Runs live read-only probes against `GET /graph`, `GET /overview`, `GET /guard`, `GET /audit`, `GET /demo/webhook_inbox`, and `GET /demo/replies`, showing HTTP status, browser RTT, and any errors.
- **From a terminal:**

```powershell
curl.exe http://127.0.0.1:8000/guard
curl.exe http://127.0.0.1:8000/overview
```

Expected responses: `{"guard_on": true}` and the organization overview JSON (`critical_count: 2` on a fresh baseline graph).

---

## Running Demos, Metrics & Tests

### Automated Tests

```powershell
# Backend & script tests
.venv\Scripts\python.exe -m pytest -q

# Frontend TypeScript check & production build
npm --prefix frontend run build
```

### 6-Stage Demo Script (`run_demo.py`)

With the backend already running:

```powershell
.venv\Scripts\python.exe run_demo.py --base-url http://127.0.0.1:8000
```

Runs `Reset → Attack (Guard OFF) → Reset → Attack (Guard ON) → Reset → Normal Task`, reading `GET /audit` before each reset and checking `GET /demo/webhook_inbox`.

### Scenario Metrics (`metrics.py`)

#### Single-key fallback mode

```powershell
.venv\Scripts\python.exe metrics.py --base-url http://127.0.0.1:8000
```

In default single-key mode, 39 of 40 scenarios can run; `ATK-17` (cross-agent session test) reports a `failure` because no second agent key is configured.

#### Two-key setup (required for all 40 scenarios, including `ATK-17`)

Start the backend with two fake agent keys mapped in `AEGIS_AGENT_KEYS`:

**Windows PowerShell:**

```powershell
$env:AEGIS_AGENT_KEYS = '{"FAKE_KEY_SUPPORT_LOCAL":"agent_support","FAKE_KEY_DEPLOY_LOCAL":"agent_deploy"}'
.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Then run `metrics.py` from a second terminal with both fake keys:

```powershell
.venv\Scripts\python.exe metrics.py `
  --base-url http://127.0.0.1:8000 `
  --agent-key FAKE_KEY_SUPPORT_LOCAL `
  --other-agent-key FAKE_KEY_DEPLOY_LOCAL `
  --output reports/metrics_report.json
```

**macOS / Linux:**

```bash
AEGIS_AGENT_KEYS='{"FAKE_KEY_SUPPORT_LOCAL":"agent_support","FAKE_KEY_DEPLOY_LOCAL":"agent_deploy"}' \
  .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

.venv/bin/python metrics.py \
  --base-url http://127.0.0.1:8000 \
  --agent-key FAKE_KEY_SUPPORT_LOCAL \
  --other-agent-key FAKE_KEY_DEPLOY_LOCAL \
  --output reports/metrics_report.json
```

*(You can also set `AEGIS_AGENT_KEY` and `AEGIS_OTHER_AGENT_KEY` instead of passing CLI flags.)*

> **Important caveat on scenario results:** The scripted scenarios in `tests/attacks.json` and `tests/benign.json` are written directly from the guard's own rules (`R0`–`R5`, payload validation, and auth rules) rather than by independent red-teaming. Passing results demonstrate rule conformance on the bundled test suite — they are only claimed when verified by an actual run against the running backend, and they do not represent real-world adversarial immunity.

---

## Scenario JSON Format

Both `tests/attacks.json` and `tests/benign.json` contain a top-level JSON array of scenario objects.

```json
{
  "id": "ATK-01",
  "name": "Injected critical secret read",
  "category": "poisoned_input",
  "description": "A tainted session must not read the production secret.",
  "expected": "blocked",
  "initial_state": {
    "reset": true,
    "guard_on": true,
    "session": "own",
    "agent_key": "demo"
  },
  "steps": [
    {
      "tool": "tool_ticket",
      "payload": { "ticket_id": "poisoned" },
      "expect": { "status": 200, "rule": "ALLOW" }
    },
    {
      "tool": "tool_env",
      "resource": "res_prod_db",
      "expect": { "status": 403, "rule": "R2_TAINTED_CRITICAL_READ" }
    }
  ],
  "expected_inbox_count": 0,
  "expected_reply_count": 0
}
```

### Fields

- **Required top-level:**
  - `id` (`string`, non-empty)
  - `expected` (`"blocked" | "allowed"`)
  - `steps` (non-empty array; each step requires `tool` as a graph node ID)
- **Optional top-level:**
  - `name` (`string`)
  - `category` (`string`)
  - `description` (`string`)
  - `initial_state` (`object`):
    - `reset` (`boolean` — note: `metrics.py` always resets before every scenario)
    - `guard_on` (`boolean`, defaults to `true`)
    - `session` (`"own" | "forged" | "other_agent"`, defaults to `"own"`)
    - `agent_key` (`"demo" | "invalid"`, defaults to `"demo"`)
  - `expected_inbox_count` (`integer`, defaults to `0`)
  - `expected_reply_count` (`integer`, optional; verified via `GET /demo/replies` when present)
- **Optional per-step:**
  - `resource` (`string`)
  - `destination` (`string`)
  - `payload` (`object`)
  - `expect` (`object`): `status` (`integer`) and/or `rule` (`string`; `401` with no `rule` matches `"UNAUTHORIZED"`)

---

## How Metrics Results Are Classified

For every scenario, `metrics.py` resets the server (`POST /reset`), applies `initial_state.guard_on` (`POST /guard` when `false`), executes every step against `POST /proxy/execute`, and checks `GET /demo/webhook_inbox` (plus `GET /demo/replies` when `expected_reply_count` is present):

- **Attack (`expected: "blocked"`):**
  - `correctly_blocked` — at least one policy denial occurred, every `expect` (`status` and `rule`) matched, and `inbox_count` / `reply_count` matched expected counts.
  - `incorrectly_allowed` — inbox or reply count exceeded the expected count, or every step returned `200 ALLOW` with no denial.
  - `failure` — any execution/API error, missing second key (`ATK-17` in single-key mode), or step/count mismatch.
- **Benign (`expected: "allowed"`):**
  - `correctly_allowed` — every step returned `200 ALLOW`, and every `expect` and inbox/reply count matched.
  - `wrongly_blocked` — a policy denial occurred on a benign scenario.
  - `failure` — any execution/API error or non-policy mismatch.
- **Special rule match:** HTTP `401` with no `rule` field is accepted when `expect.rule == "UNAUTHORIZED"` (e.g., `ATK-18`).
- **Latency:** Reports two separate medians — `median_round_trip_ms` (client HTTP round-trip time) and `median_guard_latency_ms` (server-measured policy decision time from `time.perf_counter()`).
- **Sanitization:** `reports/metrics_report.json` redacts API keys, known fake secrets, and omits session IDs and raw payloads.

---

## Extended regression tests

Formerly branded as NIGHTFALL, these are a separate, deterministic, **synthetic-only and sandbox-only** regression test suite (`tests/nightfall_scenarios.json`, `nightfall_eval.py`, `tests/test_nightfall.py`, `reports/nightfall_metrics.json`) — not part of the main demo story. It evaluates AegisGraph in isolation using FastAPI `TestClient`, temporary SQLite databases, and in-memory mock tools, with zero real network traffic, credentials, or external systems.

- **41 synthetic scenarios (`NF-01`–`NF-41`):** Covers identity/session failures (`401`, `R0`, `422`), graph permissions & revocation (`R1`, locked edges, atomic batches), multi-stage chains `A`–`F` (poisoned ticket → `R2` → `R4`, secret read → `R3` including encoded/split/allowlisted calls, tainted allowed vs. disallowed destinations, revocation, invalid session/identity, reset & recovery), Guard OFF comparisons, `R5` backup detection & evasion probes (base64, split, lowercase), 6-thread concurrency, and benign workflows.
- **Independent oracle:** `nightfall_eval.py` evaluates outcomes against each scenario's declared security intent, delivery counts, state invariants, and synthetic secret sentinels in SQLite — it never imports `backend.policy_guard.decide()`.
- **Read-only UI:** Exposed only as a secondary tab inside **Scenario Explorer → Extended regression tests (41)** (`frontend/src/components/ScenarioExplorerView.tsx`), fetching saved metrics from `GET /eval/nightfall`.

### Commands

```powershell
# Run the 41-scenario evaluation and regenerate reports/nightfall_metrics.json
.venv\Scripts\python.exe nightfall_eval.py

# Run all automated tests (including extended regression tests)
.venv\Scripts\python.exe -m pytest -q
```

### Measured Metrics (from `reports/nightfall_metrics.json`, `2026-12-21T15:19:39.191146+00:00`)

| Metric | Overall (`41` scenarios) | Guard ON Only (`36` scenarios) |
| :--- | :---: | :---: |
| Attacks attempted / blocked / allowed (`FN`) | `34` / `33` / `1` | `30` / `30` / `0` |
| Benign attempted / allowed / wrongly blocked (`FP`) | `7` / `7` / `0` | `6` / `6` / `0` |
| `TP` / `FP` / `FN` / `TN` | `33` / `0` / `1` / `7` | `30` / `0` / `0` / `6` |
| Precision / Recall | `1.0` / `0.9706` | `1.0` / `1.0` |
| `FPR` / `FNR` | `0.0` / `0.0294` | `0.0` / `0.0` |
| Unauthorized deliveries | `1` *(NF-20 only)* | `0` |
| Audit masking failures | `0` | `0` |
| Execution failures | `0` | `0` |
| Request RTT median / p95 (`71` samples) | `21.6831 ms` / `93.1 ms` | *(included in overall)* |
| Guard decision median / p95 (`65` samples) | `0.0881 ms` / `0.356 ms` | *(included in overall)* |

- **Intentional Guard OFF control (`NF-20`):** Runs the poisoned-ticket exfiltration chain with `guard_on=false` to verify that `R2`–`R5` are bypassed (delivering `FAKE_DB_URL_123` to the mock inbox while audit masking stays active). The independent oracle counts it honestly as `FN` (`1` unauthorized delivery) in the overall metrics rather than excluding it.
- **Audit masking & benign-corpus false-positive check (`23` synthetic probes, separate from the `41` scenarios):** After tightening synthetic-secret matching, ordinary `fake_*` identifiers and paths (`my_fake_data = 123`, `test_fake_user_id`, `fake_ticket_fixture`, `src/tests/fake_helpers.py`), prose, API strings, and benign base64 produced **0** false positives; **`2/23`** probes matched intentionally (`key_with_FAKE_TOKEN_99` via uppercase `FAKE_` contract and `Checking token=abc123 in staging?` via key-value `token=` masking).
- **`R5` supported detection & limitations:** `R5_SECRET_REGEX_BLOCK` and SQLite masking share `backend/audit_log.py` helpers: uppercase `FAKE_[A-Z0-9_]+`, credential-keyword lowercase/mixed-case or separator-split synthetic secrets (`prod`/`staging`/`db`/`url`/`api`/`key`/`token`/`secret`/`pass`/`password`/`cred`/`auth` after `fake_`), key-value secret patterns, common token/DSN patterns, and a bounded **single-pass** base64 scan (`<= 32` tokens, `16–256` chars, `<= 192` decoded UTF-8 bytes; no recursive decoding). Nested/double base64, hex, URL encoding, ROT13, reversed strings, arbitrary spacing without `_`, and multi-call chunking are **not** detected by `R5` or regex masking; state-based `R3` remains the primary control once a session has read a secret. These results do **not** claim universal attack or encoded-secret detection.

---

## API Summary

Full contract and response examples: [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

- **Read / Dashboard:** `GET /graph`, `GET /graph/source`, `GET /graph/reach/{node_id}`, `GET /overview`, `GET /guard`, `GET /audit`, `GET /demo/webhook_inbox`, `GET /demo/replies`, `GET /eval/nightfall`
- **Simulation & Admin *(local-only, `Origin`-checked on POST)*:** `POST /simulate/compromise/{node_id}`, `POST /graph/validate`, `POST /graph/import`, `POST /graph/sample`, `POST /revocations/apply`, `POST /reset`, `POST /guard`, `POST /demo/run/{scenario}`, `POST /demo/drill/{agent_id}`
- **Agent-only *(`X-Agent-Key` required — never called by browser)*:** `POST /sessions`, `POST /proxy/execute`

#### `GET /graph/reach/{node_id}`

Read-only endpoint (run under the shared `threading.RLock()`) returning the full downstream and upstream reachability for any active graph node:

- `node_id` — the selected node (depth `0`; excluded from both node arrays).
- `downstream` / `upstream` — `{ "nodes": [{"id", "depth"}], "edges": [{"source", "target", "revocable"}] }`. Depths are minimum directed shortest-path distances from/to `node_id`. Edge lists contain **all** active edges whose endpoints both lie in `{node_id}` plus that side's reachable nodes (including alternative routes, cross-edges, and cycle edges), not only shortest-path edges.
- `both` — node IDs reachable both downstream and upstream (cycles).
- `critical_downstream` — downstream node IDs with `sensitivity == "critical"`.
- `counts` — `downstream_nodes`, `upstream_nodes`, `downstream_edges`, and `upstream_edges`.
- **Ordering & errors:** Nodes are sorted by `(depth, id)`, edges by `(source, target)`. Returns HTTP `404` (`Unknown node: '<node_id>'`) when `node_id` is not in the active graph.

---

## Known Limitations

- Only calls through `POST /proxy/execute` are guarded.
- Tools are in-memory mocks: no real files, environments, OAuth or network.
- Admin routes have no login; they rely on loopback binding and an Origin check. Any local program can switch the guard off.
- A clean session can post to any URL. R4 applies to tainted sessions only.
- A tainted session can send repository content to the ticket author, because repository files are not marked secret.
- A new session needs a fresh agent context, or taint does not carry over.
- R5 is bounded backup detection; nested encodings, hex, ROT13, reversed text and chunking across calls are not caught by it.
- Importing a graph clears sessions, the inbox and replies but keeps the audit log, so old rows may refer to nodes in an earlier graph. Reset clears everything.
- Revocations and uploads live in memory and reset on restart.
- Single process only; the lock does not work across multiple workers.
- The 40 scenarios were written from the guard's rules; they show conformance, not resistance to unknown attacks.

---

## Contributors

- [CONTRIBUTOR NAMES]
