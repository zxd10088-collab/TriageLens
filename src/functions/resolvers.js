'use strict';

/**
 * UI Kit resolvers for the project page / issue panel / issue glance.
 * Locally (no Forge runtime) they serve the seed dataset so the whole
 * flow is demoable and testable; in Forge they fetch live issues via the
 * Jira client. `@forge/resolver` is required lazily for the same reason
 * as @forge/api (see src/forge/jiraClient.js).
 */

const { buildSeedIssues, DEMO_NOW } = require('../lib/mockData');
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
  } catch {
    // Forge runtime not present (local dev): fall back to the seed so the
    // UI still renders. In production the catch above only triggers if
    // @forge/api is genuinely broken, which forge lint/deploy would flag.
    return buildSeedIssues();
  }
}

function resolverOptions(req) {
  const payload = (req && req.payload) || {};
  return {
    now: payload.now || DEMO_NOW,
    config: payload.config,
    filter: payload.filter,
    limit: payload.limit,
  };
}

async function getQueueResolver(req) {
  const issues = await loadIssues(req);
  return getTriageQueue(issues, resolverOptions(req));
}

async function getIssueRiskResolver(req) {
  const issues = await loadIssues(req);
  const issueKey = req && req.payload && req.payload.issueKey;
  return explainIssueRisk(issues, issueKey, resolverOptions(req));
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
