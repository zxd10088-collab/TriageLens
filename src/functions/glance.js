'use strict';

/**
 * dynamicProperties handler for the jira:issueGlance module (§15).
 *
 * The glance's Details row was showing the label text ("TriageLens
 * Risk") as its value instead of the numeric score, because the
 * manifest defined no `status` and no `dynamicProperties` — with no
 * status, Jira has nothing to show next to the label. This handler is
 * called by Jira on the initial render of an issue (and again after the
 * issue panel closes), and returns the issue's rescue score as a badge,
 * so the row reads e.g. "61".
 *
 * Payload shape (Forge docs, jira:issueGlance "Dynamic properties"):
 *   { cloudId, extension: { type: 'jira:issueGlance',
 *     issue: { id, type, key, typeId }, project: { id, type, key } } }
 * The handler reuses the same loadIssues + explainIssueRisk path as the
 * issue panel, so the badge and the panel can never disagree. A `now`
 * override in the payload is test-only (Jira never sends one); without
 * it scores use the real current time, as the resolvers do (§14).
 */

const { explainIssueRisk } = require('../lib/triageService');
const { loadIssues } = require('./resolvers');

async function dynamicProperties(payload) {
  const issueKey = payload && payload.extension && payload.extension.issue
    ? payload.extension.issue.key : undefined;
  const projectKey = payload && payload.extension && payload.extension.project
    ? payload.extension.project.key : undefined;
  console.log(`[triageLens] glance dynamicProperties invoked (issueKey=${issueKey})`);
  if (!issueKey) return {};
  const req = {
    context: { extension: { project: { key: projectKey || 'DEMO' } } },
    payload: {},
  };
  const issues = await loadIssues(req);
  const result = explainIssueRisk(issues, issueKey, {
    now: (payload && payload.now) || new Date().toISOString(),
  });
  if (!result.found) {
    console.log(`[triageLens] glance dynamicProperties: issue ${issueKey} not found`);
    return {};
  }
  console.log(`[triageLens] glance dynamicProperties returning score=${result.score}`);
  return { status: { type: 'badge', value: { label: String(result.score) } } };
}

module.exports = { dynamicProperties };
