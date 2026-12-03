'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildSeedIssues, DEMO_NOW } = require('../src/lib/mockData');
const svc = require('../src/lib/triageService');
const actions = require('../src/functions/actions');
const { getQueueResolver, getIssueRiskResolver, applySuggestionResolver } = require('../src/functions/resolvers');
const { issueCreated } = require('../src/functions/triggers');
const { normalizeJiraIssue } = require('../src/forge/jiraClient');

const issues = buildSeedIssues();
const OPTS = { now: DEMO_NOW };

test('seed dataset: 14 issues, 13 open, demo story anchors present', () => {
  assert.equal(issues.length, 14);
  assert.ok(issues.some((i) => i.key === 'DEMO-1' && i.priority === 'Critical'));
  assert.ok(issues.some((i) => i.key === 'DEMO-13' && i.statusCategory === 'done'));
});

test('queue: silent blocker DEMO-1 ranks #1 with a critical score', () => {
  const queue = svc.getTriageQueue(issues, OPTS);
  assert.equal(queue.total, 13); // DEMO-13 is Done and excluded
  assert.equal(queue.issues[0].key, 'DEMO-1');
  assert.ok(queue.issues[0].score >= 75, `top score ${queue.issues[0].score}`);
  assert.equal(queue.issues[1].key, 'DEMO-2'); // unassigned critical is #2, per the PHASE1 demo story
  assert.equal(queue.issues[0].level, 'critical');
  // Ranked descending, deterministic tie-break by key.
  for (let i = 1; i < queue.issues.length; i += 1) {
    assert.ok(queue.issues[i - 1].score >= queue.issues[i].score);
  }
});

test('queue: filters work (unassigned / likely-duplicate / blocked-silent)', () => {
  const unassigned = svc.getTriageQueue(issues, { ...OPTS, filter: 'unassigned' });
  assert.ok(unassigned.issues.every((q) => q.filters.includes('unassigned')));
  assert.ok(unassigned.issues.some((q) => q.key === 'DEMO-2'));
  const dup = svc.getTriageQueue(issues, { ...OPTS, filter: 'likely-duplicate' });
  assert.ok(dup.issues.some((q) => q.key === 'DEMO-3') && dup.issues.some((q) => q.key === 'DEMO-4'));
  const blocked = svc.getTriageQueue(issues, { ...OPTS, filter: 'blocked-silent' });
  assert.ok(blocked.issues.some((q) => q.key === 'DEMO-5'));
});

test('queue: healthy issue DEMO-8 sits at the bottom with score 0', () => {
  const queue = svc.getTriageQueue(issues, OPTS);
  const last = queue.issues[queue.issues.length - 1];
  assert.equal(last.key, 'DEMO-8');
  assert.equal(last.score, 0);
});

test('explain: DEMO-1 breakdown shows blocker + staleness evidence', () => {
  const r = svc.explainIssueRisk(issues, 'DEMO-1', OPTS);
  assert.equal(r.found, true);
  const blockers = r.breakdown.find((c) => c.key === 'blockers');
  assert.ok(blockers.points > 0 && blockers.evidence.blocks.length === 3);
  assert.equal(svc.explainIssueRisk(issues, 'DEMO-999', OPTS).found, false);
});

test('apply: without confirmation it previews and performs NO writes', async () => {
  const calls = [];
  const fakeClient = {
    addComment: async (...a) => { calls.push(['comment', ...a]); return { status: 201 }; },
    addLabel: async (...a) => { calls.push(['label', ...a]); return { status: 204 }; },
    createIssueLink: async (...a) => { calls.push(['link', ...a]); return { status: 201 }; },
  };
  const preview = await svc.applyTriageSuggestion(issues, 'DEMO-2', { ...OPTS, client: fakeClient });
  assert.equal(preview.applied, false);
  assert.equal(preview.preview, true);
  assert.ok(preview.plannedWrites.length >= 2);
  assert.match(preview.comment, /TriageLens rescue score/);
  assert.equal(calls.length, 0);
});

test('apply: with confirmation it writes comment + label via the client', async () => {
  const calls = [];
  const fakeClient = {
    addComment: async (...a) => { calls.push('comment'); return { status: 201 }; },
    addLabel: async (...a) => { calls.push('label'); return { status: 204 }; },
    createIssueLink: async (...a) => { calls.push('link'); return { status: 201 }; },
  };
  const applied = await svc.applyTriageSuggestion(issues, 'DEMO-2', { ...OPTS, confirmed: true, client: fakeClient });
  assert.equal(applied.applied, true);
  assert.deepEqual(calls, ['comment', 'label']);
});

test('apply: confirmed without a client fails closed', async () => {
  await assert.rejects(() => svc.applyTriageSuggestion(issues, 'DEMO-2', { ...OPTS, confirmed: true }), /client is required/);
});

test('actions: the three action handlers run on injected seed data', async () => {
  const queue = await actions.getTriageQueue({ inputs: { issues, now: DEMO_NOW } });
  assert.equal(queue.issues[0].key, 'DEMO-1');
  const explained = await actions.explainIssueRisk({ inputs: { issues, issueKey: 'DEMO-3', now: DEMO_NOW } });
  assert.equal(explained.found, true);
  const preview = await actions.applyTriageSuggestion({ inputs: { issues, issueKey: 'DEMO-3', now: DEMO_NOW } });
  assert.equal(preview.preview, true);
});

test('resolvers: getQueue / getIssueRisk serve injected issues', async () => {
  const queue = await getQueueResolver({ payload: { issues, now: DEMO_NOW } });
  assert.equal(queue.total, 13);
  const risk = await getIssueRiskResolver({ payload: { issues, issueKey: 'DEMO-14', now: DEMO_NOW } });
  assert.equal(risk.found, true);
  assert.ok(risk.score >= 50, `DEMO-14 score ${risk.score}`);
});

test('resolvers: applySuggestion previews without writes, applies with a client', async () => {
  const preview = await applySuggestionResolver({ payload: { issues, issueKey: 'DEMO-3', now: DEMO_NOW } });
  assert.equal(preview.preview, true);
  assert.equal(preview.applied, false);
  assert.ok(Array.isArray(preview.plannedWrites) && preview.plannedWrites.length >= 2);
  assert.ok(preview.comment.includes('TriageLens rescue score'));

  const writes = [];
  const fakeClient = {
    addComment: async (k, b) => { writes.push(['comment', k]); return { status: 201 }; },
    addLabel: async (k, l) => { writes.push(['label', k, l]); return { status: 200 }; },
    createIssueLink: async (k, l, t) => { writes.push(['link', k, l, t]); return { status: 201 }; },
  };
  const applied = await applySuggestionResolver({
    payload: { issues, issueKey: 'DEMO-3', now: DEMO_NOW, confirmed: true, client: fakeClient },
  });
  assert.equal(applied.applied, true);
  assert.deepEqual(writes[0], ['comment', 'DEMO-3']);
  assert.deepEqual(writes[1], ['label', 'DEMO-3', 'triagelens-rescue']);
});

test('trigger: issueCreated scores a raw Jira-shaped event', async () => {
  const event = {
    issue: {
      key: 'DEMO-200',
      fields: {
        summary: 'Brand new unassigned outage', status: { name: 'To Do', statusCategory: { key: 'new' } },
        priority: { name: 'Highest' }, assignee: null, reporter: { displayName: 'Priya Nair' },
        created: new Date().toISOString(), updated: new Date().toISOString(),
        duedate: null, labels: [], components: [], issuelinks: [],
      },
    },
  };
  const r = await issueCreated(event);
  assert.equal(r.scored, true);
  assert.ok(r.score >= 20); // unassigned Highest alone is 20
});

test('normalizeJiraIssue maps REST fields to the engine shape', () => {
  const n = normalizeJiraIssue({
    key: 'X-1',
    fields: {
      summary: 'S', status: { name: 'To Do', statusCategory: { key: 'new' } },
      priority: { name: 'High' }, assignee: { displayName: 'Alex Chen' },
      created: '2026-11-01T00:00:00.000Z', updated: '2026-11-02T00:00:00.000Z',
      duedate: null, labels: ['a'], components: [{ name: 'Core' }],
      comment: { total: 7 }, issuelinks: [],
      description: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello world' }] }] },
    },
  });
  assert.equal(n.assignee, 'Alex Chen');
  assert.equal(n.commentCount, 7);
  assert.equal(n.description, 'hello world');
  assert.deepEqual(n.components, ['Core']);
});
