'use strict';

/**
 * The three reusable actions shared by the Rovo agent (rovo:agent) and
 * the MCP tools (rovo:mcp) — PHASE1 §3, features 4-5:
 *   get-triage-queue        (GET)
 *   explain-issue-risk      (GET)
 *   apply-triage-suggestion (UPDATE, human-confirmed writes only)
 * Each handler accepts the action invocation payload; locally it runs on
 * the seed dataset, in Forge it loads live issues via the resolver loader.
 */

const { loadIssues } = require('./resolvers');
const svc = require('../lib/triageService');

// §14: `now` defaults to the REAL current time (see resolvers.js).
// It used to default to DEMO_NOW (2026-11-20), so the Rovo agent and
// MCP tools scored everything as of Nov 20 too.
function defaultNow(inputs) {
  return (inputs && inputs.now) || new Date().toISOString();
}

function inputsOf(event) {
  return (event && (event.inputs || event.payload || event)) || {};
}

async function issuesFor(event, inputs) {
  if (Array.isArray(inputs.issues)) return inputs.issues;
  // Forward the caller's context so loadIssues can resolve the project
  // (UI Kit resolvers carry context.extension.project; Rovo action calls
  // have no extension context and keep the DEMO default).
  return loadIssues({ payload: { issues: inputs.issues, useSeedData: inputs.useSeedData }, context: event && event.context });
}

async function getTriageQueue(event) {
  const inputs = inputsOf(event);
  const issues = await issuesFor(event, inputs);
  return svc.getTriageQueue(issues, {
    now: defaultNow(inputs), filter: inputs.filter, limit: inputs.limit,
  });
}

async function explainIssueRisk(event) {
  const inputs = inputsOf(event);
  const issues = await issuesFor(event, inputs);
  return svc.explainIssueRisk(issues, inputs.issueKey, { now: defaultNow(inputs) });
}

async function applyTriageSuggestion(event) {
  const inputs = inputsOf(event);
  const issues = await issuesFor(event, inputs);
  let client = inputs.client;
  if (inputs.confirmed === true && !client) {
    // Production path: build the real Forge Jira client. If @forge/api is
    // unavailable this throws and no write is attempted — fail closed.
    const { createJiraClient } = require('../forge/jiraClient');
    client = createJiraClient();
  }
  return svc.applyTriageSuggestion(issues, inputs.issueKey, {
    now: defaultNow(inputs), confirmed: inputs.confirmed === true, client,
  });
}

module.exports = { getTriageQueue, explainIssueRisk, applyTriageSuggestion };
