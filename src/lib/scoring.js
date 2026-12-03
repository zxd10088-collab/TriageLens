'use strict';

/**
 * TriageLens deterministic rescue-urgency scoring engine.
 *
 * Pure module: no I/O, no LLM calls, no external APIs, no Date.now()
 * unless the caller omits `now` (tests always pass an explicit `now`).
 * Every point in the total maps to a named component with human-readable
 * evidence, so the UI / panel / agent can always explain *why*.
 *
 * Issue shape (normalised Jira issue, see src/lib/mockData.js):
 * {
 *   key, summary, description, status, statusCategory, priority,
 *   assignee (string|null), reporter, created, updated, lastActivityAt,
 *   statusChangedAt, dueDate (string|null), labels[], components[],
 *   commentCount, links: [{ type, direction, linkedKey, linkedStatus,
 *                           linkedLastActivityAt }]
 * }
 * Dates are ISO strings. `links[].direction` is 'blocked-by' | 'blocks' |
 * 'duplicate' from this issue's point of view.
 */

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'in', 'on', 'of', 'to',
  'for', 'with', 'when', 'after', 'before', 'and', 'or', 'not', 'no',
  'it', 'its', 'this', 'that', 'from', 'into', 'upon', 'error', 'issue',
]);

const DEFAULT_CONFIG = Object.freeze({
  // Days of inactivity / time-in-status after which an issue counts as
  // stale, per priority. Keys cover both Jira priority vocabularies.
  staleDaysByPriority: Object.freeze({
    Critical: 3, Highest: 3, High: 5, Medium: 10, Low: 21, Lowest: 30,
  }),
  defaultStaleDays: 10,
  // A linked blocker that has not moved in this many days is "silent".
  silentBlockerDays: 7,
  // Minimum token-similarity for an issue to be a duplicate *candidate*.
  duplicateSimilarityThreshold: 0.45,
  // Component caps (points). Total is capped at 100 after summing.
  caps: Object.freeze({
    staleness: 30,
    unassigned: 20,
    blockers: 25,
    duplicates: 15,
    missingFields: 15,
    stagnation: 10,
  }),
  // Per-project multipliers (stored config in Phase 3). 1.0 = defaults.
  weights: Object.freeze({
    staleness: 1, unassigned: 1, blockers: 1,
    duplicates: 1, missingFields: 1, stagnation: 1,
  }),
});

function mergeConfig(config) {
  if (!config) return DEFAULT_CONFIG;
  return {
    ...DEFAULT_CONFIG,
    ...config,
    staleDaysByPriority: { ...DEFAULT_CONFIG.staleDaysByPriority, ...(config.staleDaysByPriority || {}) },
    caps: { ...DEFAULT_CONFIG.caps, ...(config.caps || {}) },
    weights: { ...DEFAULT_CONFIG.weights, ...(config.weights || {}) },
  };
}

function daysBetween(fromIso, toDate) {
  if (!fromIso) return null;
  const from = new Date(fromIso).getTime();
  if (Number.isNaN(from)) return null;
  return Math.max(0, Math.floor((toDate.getTime() - from) / 86400000));
}

function isOpen(issue) {
  const cat = (issue.statusCategory || '').toLowerCase();
  if (cat) return cat !== 'done';
  const s = (issue.status || '').toLowerCase();
  return !['done', 'closed', 'resolved', 'cancelled'].includes(s);
}

function priorityRank(priority) {
  const p = String(priority || 'Medium');
  if (p === 'Critical' || p === 'Highest') return 5;
  if (p === 'High') return 4;
  if (p === 'Medium') return 3;
  if (p === 'Low') return 2;
  if (p === 'Lowest') return 1;
  return 3;
}

function normalizeTokens(text) {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
  return new Set(tokens);
}

function jaccard(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter += 1;
  return inter / (setA.size + setB.size - inter);
}

function overlapRatio(listA, listB) {
  const a = new Set((listA || []).map((x) => String(x).toLowerCase()));
  const b = new Set((listB || []).map((x) => String(x).toLowerCase()));
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / Math.min(a.size, b.size);
}

/** Similarity between two issues: summary tokens dominate, shared
 *  labels/components corroborate. Returns { similarity, sharedTokens }. */
function duplicateSimilarity(issue, other) {
  const tokensA = normalizeTokens(issue.summary);
  const tokensB = normalizeTokens(other.summary);
  const tokenScore = jaccard(tokensA, tokensB);
  const labelScore = overlapRatio(
    [...(issue.labels || []), ...(issue.components || [])],
    [...(other.labels || []), ...(other.components || [])],
  );
  const similarity = Math.round((0.75 * tokenScore + 0.25 * labelScore) * 1000) / 1000;
  const sharedTokens = [...tokensA].filter((t) => tokensB.has(t)).sort();
  return { similarity, sharedTokens };
}

function findDuplicateCandidates(issue, allIssues, config) {
  const project = String(issue.key || '').split('-')[0];
  return (allIssues || [])
    .filter((o) => o.key !== issue.key && isOpen(o)
      && String(o.key || '').split('-')[0] === project)
    .map((o) => ({ key: o.key, summary: o.summary, ...duplicateSimilarity(issue, o) }))
    .filter((c) => c.similarity >= config.duplicateSimilarityThreshold)
    .sort((a, b) => b.similarity - a.similarity || a.key.localeCompare(b.key))
    .slice(0, 3);
}

function component(key, label, points, reasons, evidence) {
  return { key, label, points, reasons, evidence };
}

function scoreStaleness(issue, now, config) {
  const threshold = config.staleDaysByPriority[issue.priority] ?? config.defaultStaleDays;
  const daysSinceActivity = daysBetween(issue.lastActivityAt || issue.updated, now);
  const daysInStatus = daysBetween(issue.statusChangedAt || issue.created, now);
  const worst = Math.max(daysSinceActivity ?? 0, daysInStatus ?? 0);
  const ratio = threshold > 0 ? worst / threshold : 0;
  let raw = 0;
  if (ratio >= 3) raw = 30; else if (ratio >= 2) raw = 24;
  else if (ratio >= 1.5) raw = 18; else if (ratio >= 1) raw = 12;
  else if (ratio >= 0.75) raw = 5;
  const points = Math.min(config.caps.staleness, Math.round(raw * config.weights.staleness));
  const reasons = points > 0
    ? [`No activity for ${daysSinceActivity}d and ${daysInStatus}d in status "${issue.status}" (stale threshold for ${issue.priority} priority is ${threshold}d)`]
    : [];
  return component('staleness', 'Staleness', points, reasons, {
    daysSinceActivity, daysInStatus, thresholdDays: threshold,
  });
}

function scoreUnassigned(issue, config) {
  if (issue.assignee) {
    return component('unassigned', 'Unassigned', 0, [], { assignee: issue.assignee });
  }
  const rank = priorityRank(issue.priority);
  const raw = rank >= 5 ? 20 : rank === 4 ? 18 : rank === 3 ? 12 : 6;
  const points = Math.min(config.caps.unassigned, Math.round(raw * config.weights.unassigned));
  return component('unassigned', 'Unassigned', points,
    [`No assignee on a ${issue.priority} priority issue — nobody owns the next step`],
    { assignee: null });
}

function scoreBlockers(issue, now, config) {
  const reasons = [];
  const evidence = { blockedBy: [], blocks: [] };
  let raw = 0;
  for (const link of issue.links || []) {
    const silentDays = daysBetween(link.linkedLastActivityAt, now);
    if (link.direction === 'blocked-by' && link.linkedStatusCategory !== 'done') {
      evidence.blockedBy.push({ key: link.linkedKey, silentDays });
      if (silentDays !== null && silentDays >= config.silentBlockerDays) {
        raw = Math.max(raw, silentDays >= 14 ? 25 : 18);
        reasons.push(`Blocked by ${link.linkedKey}, which has had no activity for ${silentDays}d — a silent blocker`);
      } else {
        raw = Math.max(raw, 8);
        reasons.push(`Blocked by ${link.linkedKey} (still open)`);
      }
    }
    if (link.direction === 'blocks' && link.linkedStatusCategory !== 'done') {
      evidence.blocks.push({ key: link.linkedKey });
    }
  }
  // This issue itself blocks others and has gone quiet: its silence is
  // multiplied across every issue waiting on it.
  const ownSilentDays = daysBetween(issue.lastActivityAt || issue.updated, now);
  if (evidence.blocks.length > 0 && ownSilentDays !== null
      && ownSilentDays >= config.silentBlockerDays) {
    raw = Math.max(raw, ownSilentDays >= 14 ? 25 : 18);
    reasons.push(`This issue blocks ${evidence.blocks.map((b) => b.key).join(', ')} and has had no activity for ${ownSilentDays}d — its silence stalls ${evidence.blocks.length} other issue(s)`);
  }
  const points = Math.min(config.caps.blockers, Math.round(raw * config.weights.blockers));
  return component('blockers', 'Silent blockers', points, reasons, evidence);
}

function scoreDuplicates(issue, candidates, config) {
  if (candidates.length === 0) {
    return component('duplicates', 'Likely duplicates', 0, [], { candidates: [] });
  }
  const top = candidates[0];
  const raw = top.similarity >= 0.75 ? 15 : top.similarity >= 0.6 ? 12 : 8;
  const points = Math.min(config.caps.duplicates, Math.round(raw * config.weights.duplicates));
  return component('duplicates', 'Likely duplicates', points,
    [`Likely duplicate of ${top.key} (similarity ${top.similarity.toFixed(2)}, shared terms: ${top.sharedTokens.slice(0, 6).join(', ') || 'shared labels/components'}) — effort may be split across both reports`],
    { candidates });
}

function hasAcceptanceCriteria(issue) {
  const text = String(issue.description || '').toLowerCase();
  return text.includes('acceptance criteria') || text.includes('given ') || text.includes('done when');
}

function scoreMissingFields(issue, config) {
  const reasons = [];
  const evidence = { missing: [] };
  let raw = 0;
  const highPriority = priorityRank(issue.priority) >= 4;
  if (!issue.dueDate && highPriority) {
    raw += 7; evidence.missing.push('dueDate');
    reasons.push(`No due date on a ${issue.priority} priority issue`);
  }
  if (!String(issue.description || '').trim()) {
    raw += highPriority ? 8 : 3; evidence.missing.push('description');
    reasons.push('Description is empty — no context or acceptance criteria for whoever picks this up');
  } else if (highPriority && !hasAcceptanceCriteria(issue)) {
    raw += 4; evidence.missing.push('acceptanceCriteria');
    reasons.push('No acceptance criteria in the description of a high-priority issue');
  }
  const points = Math.min(config.caps.missingFields, Math.round(raw * config.weights.missingFields));
  return component('missingFields', 'Missing fields', points, reasons, evidence);
}

function scoreStagnation(issue, now, config) {
  const daysSinceActivity = daysBetween(issue.lastActivityAt || issue.updated, now) ?? 0;
  const comments = issue.commentCount || 0;
  let raw = 0;
  const reasons = [];
  if (comments === 0 && daysSinceActivity >= 5) {
    raw = 10;
    reasons.push(`Zero comments after ${daysSinceActivity}d — no discussion, no recorded next step`);
  } else if (comments <= 2 && daysSinceActivity >= 10) {
    raw = 5;
    reasons.push(`Only ${comments} comment(s) and no activity for ${daysSinceActivity}d — discussion has stalled`);
  }
  const points = Math.min(config.caps.stagnation, Math.round(raw * config.weights.stagnation));
  return component('stagnation', 'Comment stagnation', points, reasons, { commentCount: comments, daysSinceActivity });
}

const FILTER_BY_COMPONENT = Object.freeze({
  staleness: 'stale',
  unassigned: 'unassigned',
  blockers: 'blocked-silent',
  duplicates: 'likely-duplicate',
  missingFields: 'incomplete',
  stagnation: 'stale',
});

/** Suggested next action for the highest-scoring component. */
function suggestAction(scored) {
  const top = [...scored.breakdown].filter((c) => c.points > 0)
    .sort((a, b) => b.points - a.points)[0];
  if (!top) return { kind: 'none', label: 'No action needed', detail: 'Score is low; keep monitoring.' };
  switch (top.key) {
    case 'blockers':
      return { kind: 'nudge-blocker', label: 'Escalate the silent blocker', detail: 'Post a triage comment naming the blocker and asking its owner for a status update today.' };
    case 'unassigned':
      return { kind: 'assign-owner', label: 'Assign an owner', detail: 'Assign a suggested owner and post a triage comment so the next step is owned.' };
    case 'duplicates': {
      const cand = scored.breakdown.find((c) => c.key === 'duplicates').evidence.candidates[0];
      return { kind: 'link-duplicate', label: `Review duplicate candidate ${cand ? cand.key : ''}`.trim(), detail: 'If confirmed, link as duplicate and consolidate discussion on one issue.' };
    }
    case 'missingFields':
      return { kind: 'complete-fields', label: 'Complete the missing fields', detail: 'Add a due date and acceptance criteria, and post a triage comment asking the reporter to confirm.' };
    case 'staleness':
    case 'stagnation':
    default:
      return { kind: 'triage-comment', label: 'Post a triage nudge', detail: 'Post a triage comment asking for a status update and the next step.' };
  }
}

/**
 * Score one issue. `context`: { allIssues, now (Date|ISO), config }.
 * Returns a plain, JSON-serialisable explanation object.
 */
function scoreIssue(issue, context = {}) {
  const config = mergeConfig(context.config);
  const now = context.now ? new Date(context.now) : new Date();
  if (!isOpen(issue)) {
    return {
      key: issue.key, score: 0, level: 'closed', topReason: 'Issue is closed',
      filters: [], breakdown: [], duplicateCandidates: [],
      suggestedAction: { kind: 'none', label: 'No action needed', detail: 'Issue is closed.' },
      scoredAt: now.toISOString(),
    };
  }
  const candidates = findDuplicateCandidates(issue, context.allIssues || [issue], config);
  const breakdown = [
    scoreStaleness(issue, now, config),
    scoreUnassigned(issue, config),
    scoreBlockers(issue, now, config),
    scoreDuplicates(issue, candidates, config),
    scoreMissingFields(issue, config),
    scoreStagnation(issue, now, config),
  ];
  const score = Math.min(100, breakdown.reduce((sum, c) => sum + c.points, 0));
  const level = score >= 75 ? 'critical' : score >= 50 ? 'high' : score >= 25 ? 'medium' : 'low';
  const filters = [...new Set(breakdown.filter((c) => c.points > 0).map((c) => FILTER_BY_COMPONENT[c.key]))];
  const topComponent = [...breakdown].filter((c) => c.points > 0).sort((a, b) => b.points - a.points)[0];
  const result = {
    key: issue.key,
    summary: issue.summary,
    score,
    level,
    topReason: topComponent ? topComponent.reasons[0] : 'No risk signals',
    filters,
    breakdown,
    duplicateCandidates: candidates,
    scoredAt: now.toISOString(),
  };
  result.suggestedAction = suggestAction(result);
  return result;
}

/** Score and rank a whole backlog, highest rescue urgency first.
 *  Ties break by key so the ranking is fully deterministic. */
function scoreQueue(issues, context = {}) {
  const open = (issues || []).filter(isOpen);
  return open
    .map((issue) => scoreIssue(issue, { ...context, allIssues: issues }))
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

module.exports = {
  DEFAULT_CONFIG,
  mergeConfig,
  normalizeTokens,
  duplicateSimilarity,
  findDuplicateCandidates,
  scoreIssue,
  scoreQueue,
  isOpen,
  priorityRank,
};
