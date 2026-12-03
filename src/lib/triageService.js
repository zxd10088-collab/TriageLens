'use strict';

/**
 * Service layer shared by the UI resolvers, the three Rovo actions and
 * the MCP tools — one implementation, three surfaces (PHASE1 §3).
 * Pure with respect to an injected `client` for writes: nothing is ever
 * written unless the caller passes { confirmed: true } (human-confirmed
 * writes only, PHASE1 feature 3).
 */

const { scoreIssue, scoreQueue } = require('./scoring');

function getTriageQueue(issues, options = {}) {
  const queue = scoreQueue(issues, options);
  const filtered = options.filter
    ? queue.filter((q) => q.filters.includes(options.filter))
    : queue;
  const limit = options.limit > 0 ? options.limit : filtered.length;
  return { total: filtered.length, issues: filtered.slice(0, limit) };
}

function explainIssueRisk(issues, issueKey, options = {}) {
  const issue = (issues || []).find((i) => i.key === issueKey);
  if (!issue) return { found: false, key: issueKey };
  return { found: true, ...scoreIssue(issue, { ...options, allIssues: issues }) };
}

function buildTriageComment(scored) {
  const lines = scored.breakdown
    .filter((c) => c.points > 0)
    .map((c) => `- *${c.label} (+${c.points}):* ${c.reasons.join(' ')}`);
  return [
    `*TriageLens rescue score: ${scored.score}/100 (${scored.level})*`,
    ...lines,
    `Suggested next action: ${scored.suggestedAction.label} — ${scored.suggestedAction.detail}`,
  ].join('\n');
}

/**
 * Preview or apply the suggestion for one issue.
 * - confirmed !== true  -> returns a preview, performs NO writes.
 * - confirmed === true  -> performs writes through the injected client:
 *   post triage comment, add the `triagelens-rescue` label, and (only for
 *   a link-duplicate suggestion) create the duplicate link.
 * The client is the Forge Jira client in production and a recording fake
 * in tests.
 */
async function applyTriageSuggestion(issues, issueKey, options = {}) {
  const explained = explainIssueRisk(issues, issueKey, options);
  if (!explained.found) return { applied: false, reason: 'issue-not-found', key: issueKey };
  const suggestion = explained.suggestedAction;
  const comment = buildTriageComment(explained);
  const plannedWrites = [
    { type: 'comment', issueKey },
    { type: 'label', issueKey, label: 'triagelens-rescue' },
  ];
  if (suggestion.kind === 'link-duplicate' && explained.duplicateCandidates[0]) {
    plannedWrites.push({
      type: 'issue-link', issueKey,
      linkedKey: explained.duplicateCandidates[0].key, linkType: 'Duplicate',
    });
  }
  if (options.confirmed !== true) {
    return { applied: false, preview: true, key: issueKey, suggestion, plannedWrites, comment };
  }
  if (!options.client) throw new Error('applyTriageSuggestion: a Jira client is required when confirmed=true');
  const results = [];
  results.push(await options.client.addComment(issueKey, comment));
  results.push(await options.client.addLabel(issueKey, 'triagelens-rescue'));
  const link = plannedWrites.find((w) => w.type === 'issue-link');
  if (link) results.push(await options.client.createIssueLink(issueKey, link.linkedKey, link.linkType));
  return { applied: true, key: issueKey, suggestion, writes: plannedWrites, results };
}

module.exports = { getTriageQueue, explainIssueRisk, applyTriageSuggestion, buildTriageComment };
