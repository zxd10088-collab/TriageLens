'use strict';

/**
 * Webtrigger / product-trigger handlers.
 * issueCreated: on `avi:jira:created:issue`, score the new issue with the
 * deterministic engine and log the result. Phase 3: also cache the score
 * in Forge Storage (storage:app) so the glance badge reads it instantly.
 * Scoring only — a trigger never writes to the issue automatically
 * (PHASE1 feature 3: nothing is auto-applied).
 */

const { scoreIssue } = require('../lib/scoring');
const { normalizeJiraIssue } = require('../forge/jiraClient');

async function issueCreated(event) {
  const raw = event && event.issue ? event.issue : event;
  const issue = raw && raw.fields ? normalizeJiraIssue(raw) : raw;
  if (!issue || !issue.key) return { scored: false, reason: 'no-issue-in-event' };
  const scored = scoreIssue(issue, { allIssues: [issue], now: new Date() });
  // eslint-disable-next-line no-console
  console.log(`TriageLens scored new issue ${issue.key}: ${scored.score}/100 (${scored.level}) — ${scored.topReason}`);
  return { scored: true, key: issue.key, score: scored.score, level: scored.level };
}

module.exports = { issueCreated };
