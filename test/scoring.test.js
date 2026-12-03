'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  scoreIssue, scoreQueue, normalizeTokens, duplicateSimilarity, DEFAULT_CONFIG,
} = require('../src/lib/scoring');
const { buildSeedIssues, DEMO_NOW } = require('../src/lib/mockData');

const NOW = new Date(DEMO_NOW);

function baseIssue(overrides = {}) {
  return {
    key: 'DEMO-100', summary: 'Something is broken in the widget pipeline',
    description: 'Details. Acceptance criteria: given a widget, when it runs, then it works.',
    status: 'To Do', statusCategory: 'new', priority: 'Medium',
    assignee: 'Alex Chen', reporter: 'Priya Nair',
    created: '2026-11-19T09:00:00.000Z', updated: '2026-11-19T09:00:00.000Z',
    lastActivityAt: '2026-11-19T09:00:00.000Z', statusChangedAt: '2026-11-19T09:00:00.000Z',
    dueDate: '2026-12-01', labels: [], components: [], commentCount: 3, links: [],
    ...overrides,
  };
}

test('fresh, assigned, complete issue scores 0', () => {
  const r = scoreIssue(baseIssue(), { now: NOW, allIssues: [baseIssue()] });
  assert.equal(r.score, 0);
  assert.equal(r.level, 'low');
  assert.deepEqual(r.filters, []);
});

test('closed issues are excluded / score 0', () => {
  const closed = baseIssue({ status: 'Done', statusCategory: 'done' });
  assert.equal(scoreIssue(closed, { now: NOW }).score, 0);
  assert.equal(scoreQueue([closed, baseIssue()], { now: NOW }).length, 1);
});

test('staleness: points follow the priority threshold tiers', () => {
  const stale = baseIssue({
    priority: 'High', // threshold 5d
    lastActivityAt: '2026-11-05T09:00:00.000Z', // 15d -> ratio 3
    statusChangedAt: '2026-11-05T09:00:00.000Z',
    commentCount: 9, // keep stagnation out of this assertion
  });
  const c = scoreIssue(stale, { now: NOW }).breakdown.find((x) => x.key === 'staleness');
  assert.equal(c.points, 30);
  assert.equal(c.evidence.thresholdDays, 5);
  assert.match(c.reasons[0], /No activity for 15d/);
});

test('unassigned: critical scores the full 20, low scores 6', () => {
  const crit = scoreIssue(baseIssue({ assignee: null, priority: 'Critical' }), { now: NOW });
  assert.equal(crit.breakdown.find((c) => c.key === 'unassigned').points, 20);
  const low = scoreIssue(baseIssue({ assignee: null, priority: 'Low' }), { now: NOW });
  assert.equal(low.breakdown.find((c) => c.key === 'unassigned').points, 6);
});

test('silent blocker: blocked-by a blocker silent >=14d scores 25', () => {
  const blocked = baseIssue({
    links: [{ type: 'Blocks', direction: 'blocked-by', linkedKey: 'DEMO-1', linkedStatusCategory: 'indeterminate', linkedLastActivityAt: '2026-11-01T09:00:00.000Z' }],
  });
  const c = scoreIssue(blocked, { now: NOW }).breakdown.find((x) => x.key === 'blockers');
  assert.equal(c.points, 25);
  assert.match(c.reasons[0], /silent blocker/);
});

test('blocking others while silent also scores as a blocker risk', () => {
  const blocker = baseIssue({
    lastActivityAt: '2026-11-02T09:00:00.000Z', statusChangedAt: '2026-11-19T09:00:00.000Z',
    commentCount: 9,
    links: [{ type: 'Blocks', direction: 'blocks', linkedKey: 'DEMO-5', linkedStatusCategory: 'new', linkedLastActivityAt: '2026-11-19T09:00:00.000Z' }],
  });
  const c = scoreIssue(blocker, { now: NOW }).breakdown.find((x) => x.key === 'blockers');
  assert.ok(c.points >= 18, `expected >=18, got ${c.points}`);
  assert.match(c.reasons.join(' '), /blocks DEMO-5/);
});

test('duplicates: near-identical summaries are candidates with evidence', () => {
  const a = baseIssue({ key: 'DEMO-3', summary: 'Login page crashes on Safari when session expires', labels: ['auth', 'safari'], components: ['Frontend'] });
  const b = baseIssue({ key: 'DEMO-4', summary: 'Safari login crash after session expiry', labels: ['auth', 'safari'], components: ['Frontend'] });
  const sim = duplicateSimilarity(a, b);
  assert.ok(sim.similarity >= DEFAULT_CONFIG.duplicateSimilarityThreshold, `similarity ${sim.similarity}`);
  assert.ok(sim.sharedTokens.includes('safari') && sim.sharedTokens.includes('session'));
  const r = scoreIssue(a, { now: NOW, allIssues: [a, b] });
  assert.equal(r.duplicateCandidates[0].key, 'DEMO-4');
  assert.ok(r.breakdown.find((c) => c.key === 'duplicates').points > 0);
  assert.ok(r.filters.includes('likely-duplicate'));
});

test('duplicates: unrelated summaries are not candidates; other projects ignored', () => {
  const a = baseIssue({ key: 'DEMO-3', summary: 'Login page crashes on Safari when session expires' });
  const other = baseIssue({ key: 'DEMO-9', summary: 'Nightly invoice sync skips a batch silently' });
  const foreign = baseIssue({ key: 'OTHER-3', summary: 'Login page crashes on Safari when session expires' });
  const r = scoreIssue(a, { now: NOW, allIssues: [a, other, foreign] });
  assert.deepEqual(r.duplicateCandidates, []);
});

test('missing fields: high priority without due date or description scores 15', () => {
  const r = scoreIssue(baseIssue({ priority: 'High', dueDate: null, description: '' }), { now: NOW });
  const c = r.breakdown.find((x) => x.key === 'missingFields');
  assert.equal(c.points, 15);
  assert.deepEqual(c.evidence.missing, ['dueDate', 'description']);
});

test('stagnation: zero comments after >=5 silent days scores 10', () => {
  const r = scoreIssue(baseIssue({
    commentCount: 0, priority: 'Low', // threshold 21d keeps staleness at 0 for 6d
    lastActivityAt: '2026-11-14T09:00:00.000Z', statusChangedAt: '2026-11-14T09:00:00.000Z',
  }), { now: NOW });
  assert.equal(r.breakdown.find((c) => c.key === 'stagnation').points, 10);
});

test('total is capped at 100 and breakdown sums explain it', () => {
  const worst = baseIssue({
    priority: 'Critical', assignee: null, dueDate: null, description: '', commentCount: 0,
    lastActivityAt: '2026-10-01T09:00:00.000Z', statusChangedAt: '2026-10-01T09:00:00.000Z',
    links: [{ type: 'Blocks', direction: 'blocked-by', linkedKey: 'DEMO-1', linkedStatusCategory: 'indeterminate', linkedLastActivityAt: '2026-10-01T09:00:00.000Z' }],
  });
  const r = scoreIssue(worst, { now: NOW, allIssues: [worst] });
  assert.equal(r.score, 100);
  assert.equal(r.level, 'critical');
  const sum = r.breakdown.reduce((s, c) => s + c.points, 0);
  assert.ok(sum >= 100);
  for (const c of r.breakdown) if (c.points > 0) assert.ok(c.reasons.length > 0, `${c.key} must explain itself`);
});

test('custom config: lowering a stale threshold raises staleness deterministically', () => {
  const issue = baseIssue({
    lastActivityAt: '2026-11-17T09:00:00.000Z', statusChangedAt: '2026-11-17T09:00:00.000Z', commentCount: 9,
  });
  const def = scoreIssue(issue, { now: NOW }).breakdown.find((c) => c.key === 'staleness');
  const custom = scoreIssue(issue, { now: NOW, config: { staleDaysByPriority: { Medium: 1 } } })
    .breakdown.find((c) => c.key === 'staleness');
  assert.equal(def.points, 0);
  assert.equal(custom.points, 30); // ratio 3 with a 1-day threshold
});

test('normalizeTokens strips stopwords and punctuation', () => {
  const tokens = normalizeTokens('The login-page crashes, on Safari!');
  assert.ok(tokens.has('login') && tokens.has('safari') && !tokens.has('the'));
});

test('deterministic: same input scores identically twice', () => {
  const issues = buildSeedIssues();
  const a = scoreQueue(issues, { now: NOW });
  const b = scoreQueue(issues, { now: NOW });
  assert.deepEqual(a, b);
});
