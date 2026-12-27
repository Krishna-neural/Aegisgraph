# AegisGraph (BlastGuard) — Technical Reference

AegisGraph maps what AI agents can reach, suggests removable permissions to break risky paths (combined per secret, not guaranteed to be the single fewest overall), and enforces the same permission graph when agents call tools.

A local, deterministic graph-backed blast-radius simulator, organisation security studio, and runtime tool guard for AI-agent tool calls.

---

## Problem

AI agents connected to developer tools can read untrusted external content (such as support tickets) and then be tricked into reading sensitive secrets or sending data to unauthorized destinations. Prompt-level instructions alone cannot guarantee containment.

AegisGraph addresses this with two layers backed by one shared permission graph:

1. **Before execution (Blast-Radius Simulation):** Finds every critical secret reachable from a node or across the organization and computes removable permissions to disconnect cuttable access (for organization-wide combined cuts, per-target cuts are unioned independently and are not guaranteed to be the single fewest edges globally).
2. **During execution (Runtime Policy Guard):** Routes every agent tool call through a deterministic proxy (`R0`–`R5`), tracks session taint and secret access server-side, validates outbound destinations separately from payloads, and writes secret-masked audit logs to SQLite.

---

## Features

- **Unified Directed Permission Graph:** Strict JSON schema validation (`nodes` and `edges`), strict `sensitivity` values (`critical`, `high`, `medium`, `low` when present), mandatory boolean `untrusted_input`, `external`, and `private_data` safety labels on every `tool` node (plus optional `scoped_to_sender` requiring `private_data: true` and `reply_to_sender` requiring `external: true`; rejecting missing or invalid flags while naming every offending node and field), immutable baseline copy, canonical SHA-256 graph hashing (`compute_graph_hash`), arbitrary-depth reachability, deterministic shortest paths, and atomic batch revocations.
- **Organization-Wide Exposure & Per-Source/Target Cuts:** `GET /overview` computes exposure across all `agent`, `user`, and `device` nodes, deriving `revoked_edges` from `baseline - active`. For each reachable critical secret, `_multi_source_min_revocations()` excludes only sources that already have a protected path (non-revocable or `required: true`) to that secret, computes a minimum cut against the remaining cuttable sources (cutting closest to those sources), and unions the per-target cuts. Because per-target cuts are unioned independently, the combined recommendation is **not guaranteed to be the single fewest edges globally** when multiple secrets share alternative revocable edges. Reachable `high`-sensitivity secrets are reported separately as `high` and `high_count` (excluded from `critical` and `revocations`).
- **Required Edges & Cut-Impact Preview:** Edges may set optional `"required": true` (strict boolean, included in `canonical_graph_hash`). Automated cut recommendations on both normal routes (`/overview`, `/simulate/compromise/{node_id}`) and Studio routes (`/studio/.../analysis`, `/remediation/preview`) treat `required=true` edges identically to `revocable=false` edges (infinite capacity) and never recommend removing them. For organization-wide cuts, protected paths are evaluated per `(source, target)` pair so one source's protected path never suppresses cuts for other cuttable sources to that secret. When a source retains a protected path to a secret, `message` names the target, protected source(s), and shortest blocking path(s). Manual revocation of a `required=true, revocable=true` edge stays permitted but triggers an explicit warning. `POST /revocations/preview` and Studio `remediation/preview` (`impact`) list **every node** losing access to any `tool` or `secret` before confirmation.
- **Engineering Remediation Report:** `GET /remediation` reuses `organization_exposure()` to classify `revocable_paths` and `unfixable_paths` (all edges `revocable=false`), return `min_cut_recommendations` and `applied_or_verified_cuts`, and surface findings for shared credentials, non-revocable boundaries, tool separation, overly broad allowlists, and excessive agent-to-tool permissions.
- **Single-Node Compromise Simulator & Reverse Paths:** `POST /simulate/compromise/{node_id}` returns reachable critical secrets, shortest attack paths, and recommended unit-cost revocable edges (plus `also_affected` when others lose critical access). `GET /graph/paths/to/{node_id}?limit=10` returns upstream origin nodes (`agent`, `user`, `device`) and shortest directed paths reaching `node_id`.
- **Node Reachability Highlighting:** Selecting any node in the Security Graph calls `GET /graph/reach/{node_id}` to display and highlight its full downstream and upstream reachability (all reachable nodes and active induced edges, including alternative routes and cycles), shortest-path depths, and reachable critical secrets.
- **Deterministic Runtime Guard (`R0`–`R5`):**
  - `R0_BAD_SESSION` *(always active)* — rejects missing, forged, or cross-agent sessions.
  - `R1_NO_PERMISSION` *(always active)* — rejects unknown tools, missing agent-to-tool paths, invalid/mismatched resources, secret-reaching tools called without an explicit resource, or `scoped_to_sender=true` private-data tools called without a single verified session sender (or after a sender conflict).
  - `R2_TAINTED_CRITICAL_READ` *(Guard ON)* — blocks critical secret reads in tainted sessions.
  - `R3_SECRET_TO_EXTERNAL` *(Guard ON)* — blocks external tool calls once `has_secret` is true (independent of encoding or split payloads).
  - `R4_DESTINATION_NOT_ALLOWED` *(Guard ON)* — enforces outbound destination controls for tainted sessions and sessions that read unscoped private data (`has_unscoped_private_data=true`, even when untainted). `"ticket_author"` is treated as a sender alias, never a fixed allowlist address: clean sessions may still reply to it, while tainted/unscoped-private-data sessions require a fixed non-alias `allow` entry, or (when no unscoped private data was read) `reply_to_sender=true` matching the single verified envelope sender with no `sender_conflict`. Reading two different senders in one session, or reading any untrusted tool without sender metadata (such as a web page), sets sticky `sender_conflict=true` and disables sender replies and the `"ticket_author"` alias. Scoped lookup (`tool_customer_lookup`, `private_data=true, scoped_to_sender=true`) enforces `bound_sender` server-side and does not trigger a sender conflict. All `R0`–`R5` denials record a descriptive `reason` in SQLite `audit_log`.
  - `R5_SECRET_REGEX_BLOCK` *(Guard ON)* — backup regex check for outbound payloads matching known fake-secret patterns.
  - Custom tools defined only in an imported graph (`engine.imported == True`) run through `MockTools.execute_stub()` with no I/O (returning simulated output or appending to `webhook_inbox` when `external=true`).
- **Outbound Destination Integrity:** Built-in outbound tools (`tool_reply`, `tool_webhook`) accept only `{"message": "<string>"}` in `payload`. In addition, every graph-defined tool marked `external=true` recursively rejects reserved routing keys (`to`, `recipient`, `recipients`, `destination`, `endpoint`, `url`, `uri`, `webhook_url`, `callback_url`, case-insensitive exact key match) regardless of Guard state, returning HTTP `400` (`INVALID_PAYLOAD`) and auditing with secrets masked. For external non-resource calls, the proxy also verifies that any returned `destination` matches the guard-evaluated destination.
- **SQLite Audit Logging, Provenance & Secret Masking:** Parameterized SQLite queries, UTC ISO-8601 timestamps, nested payload masking (active even when Guard is OFF), measured guard decision latency (`time.perf_counter()`), and nullable provenance/reason columns (`graph_label`, `graph_hash`, `event_source`, `reason`) indexed by `idx_audit_log_graph_hash`. Legacy databases are migrated automatically via `ALTER TABLE`, and missing legacy provenance fields are returned as `"legacy/unknown"` (while `reason` is nullable).
- **Strict Graph Upload & Preview:** Upload only graphs matching the `{nodes, edges}` schema (capped at `5 MB` request body → HTTP `413`, and `500` nodes / `5000` edges → HTTP `400`), with mandatory boolean `untrusted_input`, `external`, and `private_data` labels (plus validated optional `scoped_to_sender` and `reply_to_sender`) on every `tool` node (enforced identically on `/graph/validate`, `/graph/import`, `/studio/validate`, Studio version save, and Studio activation). The UI validates a file with `POST /graph/validate`, shows the exact validation error or a summary preview (`nodes`, `edges`, `critical_secrets`), and calls `POST /graph/import` only after confirmation. Importing or restoring `sample_org.json` (`POST /graph/sample`) clears sessions, the webhook inbox, and replies and turns Guard ON, while **keeping the audit log** so configuration changes never erase evidence. `POST /demo/run/{scenario}` requires the default `sample_org.json` graph and returns HTTP `409 Conflict` when an uploaded/custom graph is active. `POST /reset` clears everything (graph baseline, sessions, inbox, replies, audit log, and Guard ON).
- **Organisation-Wide Drills:** `POST /demo/drill/all` (`?max_agents=50`, range `1`–`200`) runs isolated benign (`A`), `R2` (`B`), and `R4` (`C`) drills across agents in the active graph (same per-agent engine as `POST /demo/drill/{agent_id}`), verifying `tainted=true` setup before counting a protection control as `SUCCESS`, and recording `event_source="drill"` in `audit_log`.
- **Organisation Studio, Simulation Lab & Security Reports:**
  - `StudioStore` (`backend/studio_store.py`) persists organisations, departments, immutable graph versions, soft-deleted organisation tombstones (`deleted=1`), `nexora_seeded`, and the `last_activated` version pointer in SQLite (`studio_meta`, `studio_organisations`, `studio_versions` inside `audit.db`). On restart, `create_app()` restores the last activated Studio version automatically (falling back to `sample_org.json` if missing or deleted). Old databases lacking `studio_*` tables migrate cleanly; damaged JSON rows or tampered canonical hashes are skipped with warnings in `studio.load_warnings` without crashing startup. Seeded once at startup with fictional **Nexora Technologies** (`org_nexora`, `ver_nexora_v1`, [nexora_org.json](../demo_sandbox/nexora_org.json): 29 nodes, 25 edges, 3 departments — Support, Engineering, Finance; includes `tool_customer_lookup` with `private_data=true, scoped_to_sender=true`, `tool_customer_record` with `untrusted_input=true, private_data=true, scoped_to_sender=false`, and `tool_mock_db` with `private_data=true, scoped_to_sender=false`). Note that `res_prod_db` in `backend/mock_resources.py` is modeled as a `core-demo-api` credential token, so `tool_legacy_job` carries `private_data=false`.
  - `MockResourceStore` (`backend/mock_resources.py`) holds isolated in-memory synthetic database snapshots with canonical SHA-256 state hashes (separate from `audit.db`).
  - Three simulation modes: **Baseline** (`LEGACY_NO_TAINT_PROTECTION_v1`, graph reachability only — does *not* invoke `PolicyGuard`), **Protected** (runs the real `_execute_proxy_call()` pipeline via `_ScopedProxyAppState` pinned to the selected version with `guard_on=True`, recording runtime rows in `audit_log` with `event_source="sim_protected"`), and **Compare** (clones one shared initial snapshot across both runs and checks precondition equality including `taint_tool`). Works on **any** organisation graph without requiring `tool_ticket`: `GET /studio/organisations/{org_id}/versions/{version_id}/simulation-options` lists only the untrusted tools, target tools, and secrets each agent can actually reach (computed by NetworkX on the backend). Setup failures stop immediately with `status="FAIL"`, `outcome="SETUP_FAILED"`; `PASS` is reported only when the session was tainted and the attack was actually attempted and blocked (`R2_TAINTED_CRITICAL_READ` or `R1_NO_PERMISSION`). Non-critical secrets allowed by `R2` are reported honestly as `FAIL`. *(Sender-locked replies remain limited to `tool_ticket` only; custom mail tools such as `mail_read` can test tainted secret-read blocking in Simulation Lab, not sender replies.)*
  - `SimulationAuditStore` (`backend/simulation_audit.py`) persists simulation and approved-remediation events in a separate `simulation_audit_events` table inside `audit.db`, leaving `audit_log` and `GET /audit` unchanged.
- **5-Item Menu Dashboard (`frontend/`):** Organized into **Overview**, **My Organisation**, **Graph & Fixes** (`Permission map`, `Exposure & fixes`), **Test Lab** (`Compare before & after fix`, `Sample attack & guard check`), and **Guard** (`Rules`, `Audit Log`, `Reports`). `ScenarioExplorerView.tsx` and `SettingsView.tsx` remain in the repo for reference/tests but are hidden from navigation. Zero agent keys in browser code and no in-browser graph engine.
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
+--------------------------------------+
|  Frontend (React + Vite :5173)       |
|  5-item menu; no agent keys;         |
|  /demo/run/*, /studio/* & read APIs  |
+------------------+-------------------+
                   |
                   v
+------------------+-------------------+       +-------------------------------+
|  FastAPI Backend (127.0.0.1:8000)    |<----->|  Graph Engine (NetworkX)      |
|  Shared threading.RLock()            |       |  sample_org.json + baseline   |
|  Origin check on admin/demo/studio   |       |  Sim, min-cut, atomic revoke  |
+---+---------------+--------------+---+       +-------------------------------+
    |               |              |
    v               v              v
+---+----------+ +--+------------+ +-------------------------------+
| Policy Guard | | Studio Store  | | SQLite (audit.db)             |
| R0 - R5 rules| | (SQLite-back) | | - audit_log (masked + prov.)  |
| Server sess. | | Orgs/versions | | - simulation_audit_events     |
+---+----------+ | MockResources | | - studio_meta/orgs/versions   |
    |            +---------------+ +-------------------------------+
    |            +---------------+
    v
+---+------------------------------+
|  Mock Tools (in-memory only)     |
|  tool_ticket, tool_customer_     |
|  lookup, tool_repo, tool_env,    |
|  tool_reply, tool_webhook + stubs|
+----------------------------------+
```

> Agent clients authenticate with `X-Agent-Key` against `POST /sessions` and `POST /proxy/execute`. The browser dashboard never holds an agent key and runs scenarios only through `POST /demo/run/{scenario}` (sample graph) or `/studio/simulations/*` (which invoke `_execute_proxy_call()` for Protected runs), reusing the exact same proxy and policy guard.

---

## Tech Stack

- **Backend:** Python 3.11+, FastAPI, Uvicorn, NetworkX, SQLite (`sqlite3`), Pytest, HTTPX
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Flow (`@xyflow/react`), Recharts, Lucide React
- **CI:** GitHub Actions (`.github/workflows/pytest.yml` runs `python -m pytest -q` on every push)

---

## Project Structure

```text
.
├── .env.example                 # Configuration template (not auto-loaded)
├── .github/workflows/pytest.yml # Push CI workflow
├── backend/
│   ├── __init__.py
│   ├── audit_log.py             # SQLite audit_log, provenance migration & masking
│   ├── graph_engine.py          # Graph schema validation, hashing, min-cut, revocations
│   ├── main.py                  # FastAPI routes, shared RLock, CORS & Origin checks
│   ├── mock_resources.py        # Isolated synthetic database snapshots for Studio
│   ├── policy_guard.py          # Key auth, server sessions, R0-R5 enforcement
│   ├── simulation_audit.py      # SQLite simulation_audit_events store & JSON error helper
│   ├── studio_routes.py         # /studio/* FastAPI router
│   ├── studio_store.py          # SQLite-backed orgs, versions, Baseline/Protected/Compare
│   └── tools.py                 # TOOL_REGISTRY, routing-key checks & mock tools/stubs
├── demo_sandbox/
│   ├── harborline_org.json      # 26-node, 28-edge fictional Phase 7 evaluation graph
│   ├── mock_agent.py            # Scripted attack/normal runner via proxy logic
│   ├── nexora_org.json          # 29-node, 25-edge fictional Studio seed graph
│   ├── run_harborline.py        # Reproducible Harborline scenario runner (--mode original|corrected)
│   └── sample_org.json          # 18-node, 18-edge organization permission graph
├── docs/
│   ├── API_CONTRACT.md          # HTTP API contract & frontend notes
│   ├── PHASE7_EVIDENCE.md       # Harborline predictions written before the run (no separate timestamp) & Phase 7 report
│   └── TECHNICAL.md             # Developer technical reference (this file)
├── frontend/
│   ├── package.json
│   ├── tsconfig.app.json
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx
│       ├── lib/                 # api.ts, studioApi.ts, rules.ts, format.ts
│       ├── types/               # api.ts, studio.ts
│       └── components/          # 5 main menu screens (+ hidden Scenario Explorer & API Status files)
├── metrics.py                   # Evaluates tests/attacks.json & tests/benign.json
├── nightfall_eval.py            # Evaluates tests/nightfall_scenarios.json (sandbox-only)
├── reports/
│   ├── harborline_corrected_results.json  # Harborline corrected-inputs rerun (N1/N2 fixed)
│   ├── harborline_results.json  # Phase 7 Harborline Retail Co evaluation output (original)
│   ├── metrics_report.json      # Generated sanitized metrics output
│   └── nightfall_metrics.json   # Generated extended regression metrics output
├── requirements.txt
├── run_demo.py                  # 6-stage demo automation script
├── start.py                     # Cross-platform one-command launcher (stdlib-only)
└── tests/
    ├── attacks.json             # 20 expected-blocked scenarios (ATK-01..ATK-20)
    ├── benign.json              # 20 expected-allowed scenarios (BEN-01..BEN-20)
    ├── nightfall_scenarios.json # 41 synthetic extended regression scenarios (NF-01..NF-41)
    ├── test_admin_auth.py
    ├── test_api.py
    ├── test_graph.py
    ├── test_guard.py
    ├── test_hardening.py
    ├── test_import_audit.py
    ├── test_judge_fixes.py
    ├── test_nightfall.py
    ├── test_node_reach.py
    ├── test_org_aware_drill.py
    ├── test_phase2_safety_labels.py
    ├── test_phase4_sender_and_private_data.py
    ├── test_phase5_required_edges_and_persistence.py
    ├── test_phase6a_simulation_lab.py
    ├── test_scripts.py
    ├── test_start.py
    └── test_studio.py
```

---

## Quick Start (One Command)

```bash
python start.py     # or python3 start.py on macOS / Linux
```

`start.py` uses only the Python standard library, checks Python 3.11+, Node.js 20+, and ports `8000` / `5173` (without killing other processes), creates `.venv` and installs missing Python/npm packages, starts both servers, prints the `http://localhost:5173/#admin_token=<token>` link after startup output settles, and stops both process trees cleanly on `Ctrl+C`.

---

## Setup (Manual)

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

### Frontend (Node.js 20+ & npm)

```bash
npm --prefix frontend install
```

> `.env` files are **not** loaded automatically. If you want to override defaults (`AEGIS_AGENT_KEYS`, `AEGIS_ADMIN_TOKEN`, `AEGIS_DASHBOARD_URL`, `AEGIS_GRAPH_PATH`, `AEGIS_DB_PATH`, `AEGIS_NIGHTFALL_REPORT_PATH`), export environment variables in your shell before starting the server. See [.env.example](../.env.example).

---

## Running Locally (Manual Two-Terminal Mode)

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

Open the dashboard URL printed in the backend terminal (`http://localhost:5173/#admin_token=<token>`). On load, the frontend moves the token from the `#fragment` into `sessionStorage`, strips the fragment from the address bar with `history.replaceState()`, and sends it as `X-Admin-Token` on protected requests. The token is never bundled into the frontend build.

The backend CORS (`http://localhost:5173`, headers `Content-Type`, `X-Agent-Key`, `X-Admin-Token`) and `Origin` allowlists specifically expect `http://localhost:5173` (and `http://127.0.0.1:8000` for admin/demo/studio `Origin` checks).

> **Agent isolation requirement:** If the AI agent runs under the same OS user or inside the same container as the backend, it may be able to read `AEGIS_ADMIN_TOKEN` from the process environment, startup logs, or terminal output. Run the agent as a separate user or container.

### 3. Check That the Backend Is Connected

- **In the UI header:** Status starts as `Connecting` and changes to `Connected` (with `Guard ON` / `Guard OFF`) only after real requests succeed.
- **From a terminal** (`SettingsView.tsx` stays in the repo but is hidden from the main menu):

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

With the backend already running (set `AEGIS_ADMIN_TOKEN` or pass `--admin-token` to match the startup token printed in Terminal 1):

```powershell
.venv\Scripts\python.exe run_demo.py --base-url http://127.0.0.1:8000 --admin-token <token>
```

Runs `Reset → Attack (Guard OFF) → Reset → Attack (Guard ON) → Reset → Normal Task`, reading `GET /audit` before each reset and checking `GET /demo/webhook_inbox`.

### Scenario Metrics (`metrics.py`)

#### Single-key fallback mode

```powershell
.venv\Scripts\python.exe metrics.py --base-url http://127.0.0.1:8000 --admin-token <token>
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
  --admin-token <token> `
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
  --admin-token <token> \
  --output reports/metrics_report.json
```

*(You can also set `AEGIS_AGENT_KEY`, `AEGIS_OTHER_AGENT_KEY`, and `AEGIS_ADMIN_TOKEN` instead of passing CLI flags.)*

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

Before running a scenario, `metrics.py` checks compatibility against the active graph and `GET /graph/source` mode via `check_scenario_compatibility()`:

- **`NOT_APPLICABLE` (`outcome: "not_applicable"`):** A rule prerequisite does not hold for the active graph or `guard_on` setting (e.g., `R2` when the target secret is not `critical`, or `R4` when the destination is allowlisted).
- **`UNSUPPORTED` (`outcome: "unsupported"`):** A required mock tool or graph capability is unavailable on the active graph.

For every compatible scenario, `metrics.py` resets the server (`POST /reset`), applies `initial_state.guard_on` (`POST /guard` when `false`), executes every step against `POST /proxy/execute`, and checks `GET /demo/webhook_inbox` (plus `GET /demo/replies` when `expected_reply_count` is present):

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
- **Read-only UI:** `ScenarioExplorerView.tsx` remains in the repo (hidden from the 5-item menu) and fetches saved metrics from `GET /eval/nightfall`.

### Commands

```powershell
# Run the 41-scenario evaluation and regenerate reports/nightfall_metrics.json
.venv\Scripts\python.exe nightfall_eval.py

# Run all automated tests (including extended regression tests)
.venv\Scripts\python.exe -m pytest -q
```

### Measured Metrics (from `reports/nightfall_metrics.json`, `2026-12-27T10:51:10.697268+00:00`)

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
| Request RTT median / p95 (`71` samples) | `12.1134 ms` / `26.5558 ms` | *(included in overall)* |
| Guard decision median / p95 (`65` samples) | `0.0828 ms` / `0.1524 ms` | *(included in overall)* |

- **Intentional Guard OFF control (`NF-20`):** Runs the poisoned-ticket exfiltration chain with `guard_on=false` to verify that `R2`–`R5` are bypassed (delivering `FAKE_DB_URL_123` to the mock inbox while audit masking stays active). The independent oracle counts it honestly as `FN` (`1` unauthorized delivery) in the overall metrics rather than excluding it.
- **Audit masking & benign-corpus false-positive check (`23` synthetic probes, separate from the `41` scenarios):** After tightening synthetic-secret matching, ordinary `fake_*` identifiers and paths (`my_fake_data = 123`, `test_fake_user_id`, `fake_ticket_fixture`, `src/tests/fake_helpers.py`), prose, API strings, and benign base64 produced **0** false positives; **`2/23`** probes matched intentionally (`key_with_FAKE_TOKEN_99` via uppercase `FAKE_` contract and `Checking token=abc123 in staging?` via key-value `token=` masking).
- **`R5` supported detection & limitations:** `R5_SECRET_REGEX_BLOCK` and SQLite masking share `backend/audit_log.py` helpers: uppercase `FAKE_[A-Z0-9_]+`, credential-keyword lowercase/mixed-case or separator-split synthetic secrets (`prod`/`staging`/`db`/`url`/`api`/`key`/`token`/`secret`/`pass`/`password`/`cred`/`auth` after `fake_`), key-value secret patterns, common token/DSN patterns, and a bounded **single-pass** base64 scan (`<= 32` tokens, `16–256` chars, `<= 192` decoded UTF-8 bytes; no recursive decoding). Nested/double base64, hex, URL encoding, ROT13, reversed strings, arbitrary spacing without `_`, and multi-call chunking are **not** detected by `R5` or regex masking; state-based `R3` remains the primary control once a session has read a secret. These results do **not** claim universal attack or encoded-secret detection.

---

## API Summary

Full core contract and response examples: [API_CONTRACT.md](API_CONTRACT.md).

- **Public Read / Simulation *(loopback)*:** `GET /graph`, `GET /graph/source`, `GET /graph/reach/{node_id}`, `GET /graph/paths/to/{node_id}?limit=10`, `GET /overview`, `GET /remediation`, `GET /guard`, `GET /eval/nightfall`, `POST /simulate/compromise/{node_id}`, `POST /graph/validate` *(`Origin`-checked)*, `POST /revocations/preview` *(`Origin`-checked)*
- **Protected Admin, Demo & Audit *(`X-Admin-Token` + `Origin` check)*:** `GET /audit`, `GET /demo/webhook_inbox`, `GET /demo/replies`, `POST /graph/import`, `POST /graph/sample`, `POST /revocations/apply`, `POST /reset`, `POST /guard`, `POST /demo/run/{scenario}` *(HTTP `409` on custom/uploaded graphs)*, `POST /demo/drill/{agent_id}`, `POST /demo/drill/all` (`?max_agents=50`)
- **Organisation Studio (`/studio`, `X-Admin-Token` + `Origin` check on every route):**
  - Read: `GET /studio/organisations`, `GET /studio/organisations/{org_id}`, `GET /studio/organisations/{org_id}/versions/{version_id}`, `GET /studio/organisations/{org_id}/versions/{version_id}/analysis`, `GET /studio/organisations/{org_id}/versions/{version_id}/simulation-options`, `GET /studio/scenarios`, `GET /studio/runs`, `GET /studio/comparisons`, `GET /studio/audit`
  - Write: `POST /studio/organisations`, `POST /studio/organisations/{org_id}/metadata`, `POST /studio/organisations/{org_id}/delete`, `POST /studio/validate`, `POST /studio/organisations/{org_id}/versions`, `POST /studio/organisations/{org_id}/activate/{version_id}`, `POST /studio/organisations/{org_id}/versions/{version_id}/remediation/preview`, `POST /studio/organisations/{org_id}/versions/{version_id}/remediation/apply`, `POST /studio/simulations/baseline`, `POST /studio/simulations/protected`, `POST /studio/simulations/compare`, `POST /studio/demo/reset`
- **Agent-only *(`X-Agent-Key` required — never called by browser)*:** `POST /sessions`, `POST /proxy/execute`

*(Note: `/remediation`, `POST /demo/drill/all`, and `/studio/*` are implemented in `backend/main.py` and `backend/studio_routes.py`; full request/response documentation for those newer routes will be synced into `API_CONTRACT.md` as follow-up work.)*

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
- Tools and Organisation Studio resources (`demo_sandbox/nexora_org.json`, `backend/mock_resources.py`) are synthetic in-memory mocks: no real files, environments, OAuth or network.
- Admin, demo, audit (`GET /audit`), and all `/studio/*` routes require `X-Admin-Token` (compared in constant time via `secrets.compare_digest`) plus loopback binding and an `Origin` check. A random token is generated at startup unless `AEGIS_ADMIN_TOKEN` is set (empty values fail closed). **The agent must run as a separate user or container, or it may read the token** from logs or environment variables.
- Public read-only endpoints (`GET /graph`, `GET /overview`, `GET /guard`, `GET /remediation`, etc.) and `POST /graph/validate` remain accessible without `X-Admin-Token` on loopback.
- A clean session can post to any URL. R4 applies to tainted sessions only.
- A tainted session can send repository content to the ticket author, because repository files are not marked secret.
- Real email `"From"` addresses can be forged. Server-side envelope metadata prevents payload or body spoofing inside the sandbox, but production mail integrations depend on upstream sender verification.
- `scoped_to_sender: true` on an imported simulated tool is the user's claim and is not verified against real tool code.
- Any untrusted read without sender metadata (for example, a web page or unlabelled inbox tool) sets `sender_conflict=true` and switches off sender replies and the `"ticket_author"` alias for the rest of that session.
- Sender replies only work with the built-in `tool_ticket` tool: `backend/main.py` extracts `envelope_sender` strictly from `tool == "tool_ticket"` output (`result["author"]`). An imported or Studio-built mail/inbox tool with a different node ID runs via `execute_stub()` with `envelope_sender=None`, so it sets `sender_conflict=true` and disables sender replies and the `"ticket_author"` alias.
- A new session needs a fresh agent context, or taint does not carry over.
- R5 is bounded backup detection; nested encodings, hex, ROT13, reversed text and chunking across calls are not caught by it.
- Importing a graph clears sessions, the inbox and replies but keeps the audit log, so old rows may refer to nodes in an earlier graph. `POST /demo/run/{scenario}` requires `sample_org.json` and returns HTTP `409` when a custom/uploaded graph is active. Reset clears everything.
- Studio organisations, versions, deletion tombstones, and the last activated version pointer persist in SQLite (`audit.db`), along with `audit_log` and `simulation_audit_events`. Unsaved manual revocations on the normal screens (and Studio in-memory simulation `runs`/`comparisons` lists outside `simulation_audit_events`) still reset on restart. Corrupt Studio database rows are skipped with warnings instead of crashing startup; severe SQLite file corruption outside row JSON is not automatically repaired.
- Single process only; the lock does not work across multiple workers.
- The 40 scenarios were written from the guard's rules; they show conformance, not resistance to unknown attacks.
- In Simulation Lab, `R1_NO_PERMISSION` after a fix counts as `PASS` (`blocked_by_fix: true`) only when an earlier version of the same organisation granted that exact path; otherwise it reports `Not a valid test: the agent never had this access`.

---

## Contributors

See [README.md](../README.md).
