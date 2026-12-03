# TriageLens — Stale & Silent Issue Rescue for Jira

Codegeist 2026 entry, **Apps for Software Teams**. Phase 2 local skeleton:
built and tested entirely offline — nothing registered, deployed, or
spent. Spec source: `../PHASE1.md`.

**Pitch:** Every Jira backlog hides silent killers — unassigned criticals,
blockers nobody has touched in weeks, and duplicates quietly splitting
the team's effort. TriageLens scores every open issue for rescue urgency
from real signals, explains *why* in plain language, and lets a human
apply the fix — or ask its Rovo agent to — in one click.

## Architecture

```
manifest.yml                  Forge app definition (see below)
src/
  lib/scoring.js              Deterministic scoring engine. PURE: no I/O,
                              no LLM, no external APIs, no egress.
  lib/triageService.js        Queue / explain / apply logic shared by all
                              surfaces. Writes require confirmed: true.
  lib/mockData.js             14-issue messy seed backlog (DEMO project)
  forge/jiraClient.js         Lazy @forge/api requestJira wrapper +
                              Jira REST -> engine-shape normaliser
  functions/resolvers.js      UI Kit resolvers: getQueue, getIssueRisk, getConfig
  functions/actions.js        The 3 actions (also the MCP tools)
  functions/triggers.js       avi:jira:created:issue -> score-on-create (log only)
  actions.js / triggers.js    Forge handler entry shims (src/<file>.<export>)
  index.js                    handler: index.handler (resolver definitions)
  frontend/index.jsx          UI Kit (project page + issue panel + glance)
  rovo/prompts/               Triage Captain agent prompt (resource file)
  rovo/skills/                Triage Playbook skill (resource file)
scripts/
  demo.mjs                    Offline demo: prints the ranked rescue queue
  seed-backlog.mjs            Dry-run by default; creates the DEMO backlog
                              on a real site only with --apply + env creds
  lint-local.mjs              JS syntax + manifest contract checks (no Forge CLI)
seed/issues.json              Seed dataset as JSON
test/                         node:test suites (scoring, service, manifest)
```

### Scoring engine (deterministic, explainable)

Six components, each capped, each emitting human-readable reasons +
structured evidence; total capped at 100:

| Component | Cap | Signal |
|---|---|---|
| Staleness | 30 | days since activity / in status vs. per-priority threshold (Critical 3d … Low 21d) |
| Unassigned | 20 | no assignee, scaled by priority |
| Silent blockers | 25 | blocked-by a blocker silent ≥7d, or itself blocking others while silent |
| Likely duplicates | 15 | summary token Jaccard (75%) + shared labels/components (25%), project-scoped, ≥0.45 = candidate |
| Missing fields | 15 | no due date / empty description / no acceptance criteria on high priority |
| Comment stagnation | 10 | 0 comments after ≥5 silent days, or ≤2 comments after ≥10 |

Weights and thresholds are configurable per project (`DEFAULT_CONFIG` in
`scoring.js`; per-project storage wiring is Phase 3). Duplicate results
are always presented as *candidates with similarity evidence*, never
auto-merged. Nothing is ever auto-applied: `applyTriageSuggestion`
returns a preview unless `confirmed: true`, and fails closed without a
Jira client.

### Manifest (per PHASE1 §2.2/§3)

Modules: `jira:projectPage`, `jira:issuePanel`, `jira:issueGlance`,
`trigger` (`avi:jira:created:issue`), `rovo:agent` (Triage Captain),
`action` ×3 (`get-triage-queue` GET, `explain-issue-risk` GET,
`apply-triage-suggestion` UPDATE), `rovo:skill` (Triage Playbook),
`rovo:mcp` (exposes the same 3 actions as tools), `function`.
Scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`,
`storage:app`. Runtime `nodejs24.x`. UI Kit only. No `external` egress,
no Forge LLM calls anywhere.

> The manifest was **hand-written** — `forge create` / `forge register`
> require `forge login` (user's Atlassian API token), which is a Phase 3
> user step. The app `id` in `manifest.yml` is a placeholder that
> `forge register` will replace. `rovo:skill` and `rovo:mcp` are Preview
> modules: expect to adjust their exact schema against the pinned CLI
> with `forge lint` in Phase 3.

## Run locally (Node ≥ 24.22.1, verified on v24.22.1)

```bash
npm install   # public-registry deps only (@forge/*, react, js-yaml)
npm test      # 30 tests, node:test — scoring, service, manifest
npm run lint  # node --check on JS + manifest contract assertions
npm run demo  # ranked seed queue: DEMO-1 = 96 (#1 silent blocker),
              # DEMO-2 = 94 (#2 unassigned critical), DEMO-8 = 0 (healthy)
```

Local behaviour without a Forge runtime: resolvers/actions fall back to
the seed dataset (or accept injected `payload.issues`), so the whole
flow — queue, explanation, preview, confirmed apply against a fake
client — is exercised in tests.

## Deploy (Phase 3 — needs the user)

Prerequisites only the user can provide (PHASE1 §4): an Atlassian
account + free developer site, and an **API token** created by the user
and handed over via a secure flow (never in chat/files). Possible
developer-space payment-method prompt and the ~Dec 1–8 Premium trial for
Rovo are explicit user decisions at that time.

```bash
npm install -g @forge/cli        # pin the version verified in the spike
forge login                      # Atlassian email + user's API token
forge register                   # replaces the placeholder app id
forge lint                       # fix Preview-module schema drift here
forge deploy                     # deploy to the development environment
forge install                    # install on the user's dev site
# Rovo hello-world check on the free site BEFORE starting any trial
# (PHASE1 §2.3), then, in the trial window:
node scripts/seed-backlog.mjs --apply --project=DEMO   # env creds set
forge tunnel                     # optional, for live UI debugging only
```

## Phase 3 deployment record (2026-11-20, CLI 15.1.0)

Deployed and installed for real:

- Auth: the Secure Vault cannot feed the Forge CLI (browser-login-only;
  the API-access connector declined the email+token pair). With the
  user's explicit one-time approval, the API token was used transiently
  via `FORGE_EMAIL` / `FORGE_API_TOKEN` env vars (never written to
  files/memory). `forge login` itself fails on this VM — no libsecret /
  keytar — so env-var auth is the working path. The user was advised to
  revoke that token after Phase 3 and issue a fresh one for Phase 4.
- CLI config workaround: this sandbox's setgid/nogroup filesystem makes
  the `conf` package's chown fail as root. Wrapper
  `../tools/forge.sh` sets `XDG_CONFIG_HOME=/tmp/forge-cli-state` and
  `FORGE_DISABLE_ANALYTICS=true`; use it (or the same env prefix) for
  every forge command. /tmp state is ephemeral — re-set env per session.
- Developer Space `zxd10088-dev` was created during `forge register`
  (via a `script` pseudo-TTY to answer the naming prompt). **No payment
  method was requested.** App registered: TriageLens,
  id `ari:cloud:ecosystem::app/60f5c89b-2cf8-43c4-b123-bac4f9647854`.
- Manifest schema fixes forced by the pinned CLI (all verified by a
  final `forge lint` = "No issues found", and local tests 30/30):
  agent `prompt` must be an inline string (the {resource, path} object
  crashes the CLI parser) — inlined verbatim from
  `src/rovo/prompts/triage-captain.txt`; action descriptions ≤255
  chars; action inputs need a `title`; function keys ≤23 chars
  (renamed to `triage-queue-handler` / `explain-risk-handler` /
  `apply-triage-handler`); `jira:issuePanel` needs an `icon` (Atlassian
  docs sample icon URL for now); `jira:issueGlance` needs a `title`;
  `rovo:skill` is `source.dir` pointing at a directory whose SKILL.md
  frontmatter `name` is lowercase-hyphenated and equals the directory
  name (`src/rovo/skills/triage-playbook/SKILL.md`), with action
  dependencies under `dependencies.tools`; `rovo:mcp` exposes actions
  via `tools` and allows no `description`. The rovo resources were
  removed (nothing references them).
- `forge deploy` → development, app version 2.0.0. `forge install`
  (development → zxd10088.atlassian.net, Jira, `--confirm-scopes`, via
  pseudo-TTY for the dev-app warning) succeeded on the second attempt
  after one transient server error; `forge install list` shows
  Up-to-date.
- Seed applied: DEMO-1…DEMO-14 created on the real site (all in the
  default To Do status; priorities/labels/descriptions set). Statuses,
  assignees, links and comments from the mock story are NOT yet applied
  — that enrichment is Phase 4 demo prep, together with the production
  deploy, the Rovo-on-Free-plan check (still unverified; trial window
  ~Dec 1–8), and judge install instructions.

## Known limitations of this skeleton

- `statusChangedAt` is approximated from `created` in the REST
  normaliser; Phase 3 should derive real time-in-status from the issue
  changelog.
- Link direction mapping in `normalizeJiraIssue` keys off the default
  "Blocks" link-type wording; custom link types need mapping review.
- Jira REST cannot back-date timestamps, so a freshly seeded site will
  not instantly show 19-day staleness — seed early or age issues via
  transitions (see `scripts/seed-backlog.mjs` header).
- The UI Kit frontend is a functional stub: the panel's Preview/Apply
  buttons are not yet wired to the apply action, and the glance badge
  renders through the panel resource.
- `npm install` prints a peer-dependency warning from a transitive
  Atlaskit package (`react-scrolllock` wants React 16); the root project
  stays on React 18.3.1 and all tests pass. Re-check when pinning
  `@forge/react` in Phase 3.

## TODO for Phase 3

1. User steps: Devpost Join Hackathon, Atlassian account + free dev
   site, API token via secure flow; stop-and-report if a payment method
   is demanded and declined.
2. `forge register` + `forge lint`; pin `@forge/cli` / `@forge/api`
   versions on Node 24.22.1; spike-verify JQL search, comment, label and
   issue-link calls against the dev site (PHASE1 risk 5).
3. Rovo hello-world on the free site; document what is/isn't available;
   calendar the 30-day Premium trial (~Dec 1–8) and cap Rovo extra usage.
4. Forge Storage (KVS): per-project thresholds + score cache; wire
   `getConfig` resolver and the trigger's cache write.
5. Wire panel Preview/Apply buttons to `apply-triage-suggestion`
   (preview → explicit confirm → apply), including assignee/priority
   suggestions.
6. Seed the dev site, test a fresh install on a second site/environment
   (judges' install experience), write judge installation instructions.
7. Demo video (<5 min, YouTube, screen + captions), Devpost submission
   copy (category: Apps for Software Teams; bonuses: Rovo agents +
   Atlassian MCP), final submission click by the user.
