'use strict';

/**
 * UI Kit resolvers for the project page / issue panel / issue glance.
 * Locally (no Forge runtime) they serve the seed dataset so the whole
 * flow is demoable and testable; in Forge they fetch live issues via the
 * Jira client. `@forge/resolver` is required lazily for the same reason
 * as @forge/api (see src/forge/jiraClient.js).
 */

const { buildSeedIssues } = require('../lib/mockData');
const { getTriageQueue, explainIssueRisk } = require('../lib/triageService');

async function loadIssues(req) {
  // Tests / local demo can inject issues or request the seed explicitly.
  if (req && req.payload && Array.isArray(req.payload.issues)) return req.payload.issues;
  if (req && req.payload && req.payload.useSeedData) return buildSeedIssues();
  try {
    const { createJiraClient } = require('../forge/jiraClient');
    const client = createJiraClient();
    const projectKey = req && req.context && req.context.extension
      ? req.context.extension.project.key : 'DEMO';
    return await client.searchIssues(`project = ${projectKey} AND statusCategory != Done ORDER BY updated ASC`);
  } catch (e) {
    // Forge runtime not present (local dev): fall back to the seed so the
    // UI still renders. In production the catch above only triggers if
    // @forge/api is genuinely broken, which forge lint/deploy would flag.
    // Logged (§12): a live-load failure here used to be silent, so a
    // production Jira-call failure was invisible in forge logs.
    console.log(`[triageLens] live Jira load failed (${e && e.message ? e.message : e}); falling back to seed data`);
    return buildSeedIssues();
  }
}

function resolverOptions(req) {
  const payload = (req && req.payload) || {};
  return {
    // §14: `now` must default to the REAL current time. It used to
    // default to DEMO_NOW (2026-11-20, the fixed seed date), so every
    // date-based component (staleness, stagnation, silent blockers) was
    // scored as of Nov 20: live issues updated Dec 3 read as "0d since
    // activity" AND "0d in status", collapsing DEMO-1 from 69 to 39 in
    // the 2026-12-04 browser re-test. Callers that need determinism
    // (tests) pass an explicit `now`; production never does.
    now: payload.now || new Date().toISOString(),
    config: payload.config,
    filter: payload.filter,
    limit: payload.limit,
  };
}

async function getQueueResolver(req) {
  // Diagnostic logging (2026-12-03 §12): production showed zero log
  // entries during the browser re-test while the page hung, so every
  // invocation path is logged to prove whether calls reach the backend.
  const seed = !!(req && req.payload && req.payload.useSeedData);
  console.log(`[triageLens] getQueue invoked (seed=${seed})`);
  const issues = await loadIssues(req);
  const result = getTriageQueue(issues, resolverOptions(req));
  console.log(`[triageLens] getQueue returning ${result.issues.length} issues`);
  return result;
}

async function getIssueRiskResolver(req) {
  const issueKey = req && req.payload && req.payload.issueKey;
  console.log(`[triageLens] getIssueRisk invoked (issueKey=${issueKey})`);
  const issues = await loadIssues(req);
  const result = explainIssueRisk(issues, issueKey, resolverOptions(req));
  console.log(`[triageLens] getIssueRisk returning found=${result.found} score=${result.score}`);
  return result;
}

async function getConfigResolver() {
  // Phase 3: read per-project thresholds from Forge Storage (storage:app).
  const { DEFAULT_CONFIG } = require('../lib/scoring');
  return { config: DEFAULT_CONFIG, source: 'defaults (Forge Storage wiring is Phase 3)' };
}

/**
 * UI Kit resolver for the issue panel's Preview / Apply buttons.
 * It is a thin wrapper over the apply-triage-suggestion ACTION handler
 * (src/functions/actions.js) — one implementation, three surfaces
 * (panel, Rovo agent, MCP). The resolver request (payload + context) is
 * forwarded so the handler loads live issues for the right project;
 * without confirmation it returns a preview and writes nothing.
 */
async function applySuggestionResolver(req) {
  const { applyTriageSuggestion } = require('./actions');
  return applyTriageSuggestion({ payload: req && req.payload, context: req && req.context });
}

function createHandler() {
  // @forge/resolver v2 exports the class as `default` (and `makeResolver`);
  // there is NO named `Resolver` export, so `require('@forge/resolver')
  // .Resolver` is undefined. v2's getDefinitions() returns a dispatch
  // FUNCTION (it reads call.functionKey and calls the matching resolver);
  // the whole construction must stay inside the try, so a bad import can
  // never leave index.handler null — a null handler made the Forge
  // runtime fail every UI Kit invoke with
  // "TypeError: i[Q.functionName] is not a function" (2026-12-03, the
  // project page stuck on "Loading rescue queue…"). The catch fallback
  // (plain-object definitions) only runs where @forge/resolver is absent
  // (local dev / tests); in the Forge runtime the primary path is used.
  try {
    const mod = require('@forge/resolver');
    const Resolver = (mod && (mod.default || mod.Resolver)) || mod;
    const resolver = new Resolver();
    resolver.define('getQueue', getQueueResolver);
    resolver.define('getIssueRisk', getIssueRiskResolver);
    resolver.define('getConfig', getConfigResolver);
    resolver.define('applySuggestion', applySuggestionResolver);
    return resolver.getDefinitions();
  } catch {
    return { getQueue: getQueueResolver, getIssueRisk: getIssueRiskResolver, getConfig: getConfigResolver, applySuggestion: applySuggestionResolver };
  }
}

module.exports = { createHandler, getQueueResolver, getIssueRiskResolver, getConfigResolver, applySuggestionResolver, loadIssues };
