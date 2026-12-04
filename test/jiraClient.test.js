'use strict';

/**
 * Regression test for the 2026-12-04 production incident (§13): every live
 * Jira load failed in production with "You must create your route using
 * the 'route' export from '@forge/api'", because jiraClient.js passed
 * plain strings to requestJira. Reads silently fell back to seed data
 * (so the queue showed the fake DEMO backlog instead of live issues) and
 * every write (comment / label / link) threw. requestJira requires a
 * `route` object; `route` is a template tag that URL-encodes query
 * interpolations, so callers pass RAW values (no encodeURIComponent).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { route } = require('@forge/api');
const { createJiraClient, normalizeJiraIssue } = require('../src/forge/jiraClient');

function fakeApi(calls) {
  return {
    route,
    asApp: () => ({
      requestJira: async (routeObj, init) => {
        calls.push({ routeObj, init });
        return { status: 200, json: async () => ({ issues: [] }) };
      },
    }),
  };
}

test('jiraClient: searchIssues passes a route object (not a plain string)', async () => {
  const calls = [];
  const client = createJiraClient(fakeApi(calls));
  await client.searchIssues('project = DEMO AND statusCategory != Done');
  assert.equal(calls.length, 1);
  const { routeObj } = calls[0];
  assert.equal(typeof routeObj, 'object', 'requestJira must receive a route object, not a string');
  assert.ok(routeObj.value.includes('/rest/api/3/search/jql'), 'route must target the search endpoint');
  assert.ok(
    routeObj.value.includes('jql=project%20%3D%20DEMO'),
    `route must URL-encode the JQL (got ${routeObj.value})`,
  );
});

test('jiraClient: issue reads/writes pass route objects with the right paths', async () => {
  const calls = [];
  const client = createJiraClient(fakeApi(calls));
  await client.getIssue('DEMO-1');
  await client.addComment('DEMO-1', 'hello');
  await client.addLabel('DEMO-1', 'triagelens-rescue');
  await client.createIssueLink('DEMO-1', 'DEMO-2', 'Duplicate');
  assert.equal(calls.length, 4);
  for (const { routeObj } of calls) {
    assert.equal(typeof routeObj, 'object', 'every requestJira call must receive a route object');
  }
  assert.ok(calls[0].routeObj.value.endsWith('/rest/api/3/issue/DEMO-1'));
  assert.ok(calls[1].routeObj.value.endsWith('/rest/api/3/issue/DEMO-1/comment'));
  assert.equal(calls[1].init.method, 'POST');
  assert.ok(calls[2].routeObj.value.endsWith('/rest/api/3/issue/DEMO-1'));
  assert.equal(calls[2].init.method, 'PUT');
  assert.ok(calls[3].routeObj.value.endsWith('/rest/api/3/issueLink'));
  assert.equal(calls[3].init.method, 'POST');
});

test('normalizeJiraIssue: Blocks link directions follow Jira semantics (§14)', () => {
  // Raw REST shape for the DEMO-1 / DEMO-2 link (verified live
  // 2026-12-04): DEMO-1 blocks DEMO-2. On DEMO-1 the linked issue shows
  // as inwardIssue; on DEMO-2 it shows as outwardIssue. The old
  // mapping had these backwards, so DEMO-1 read as blocked-by DEMO-2
  // and the silent-blocker points landed on the wrong issues.
  const blocksType = { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' };
  const blockerSide = normalizeJiraIssue({
    key: 'DEMO-1',
    fields: {
      summary: 'x', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      issuelinks: [{ type: blocksType, inwardIssue: { key: 'DEMO-2', fields: { status: { statusCategory: { key: 'new' } }, updated: '2026-12-03T10:00:00.000Z' } } }],
    },
  });
  assert.equal(blockerSide.links.length, 1);
  assert.equal(blockerSide.links[0].direction, 'blocks', 'DEMO-1 blocks DEMO-2');
  assert.equal(blockerSide.links[0].linkedKey, 'DEMO-2');

  const blockedSide = normalizeJiraIssue({
    key: 'DEMO-2',
    fields: {
      summary: 'y', status: { name: 'To Do', statusCategory: { key: 'new' } },
      issuelinks: [{ type: blocksType, outwardIssue: { key: 'DEMO-1', fields: { status: { statusCategory: { key: 'indeterminate' } }, updated: '2026-12-03T10:00:00.000Z' } } }],
    },
  });
  assert.equal(blockedSide.links.length, 1);
  assert.equal(blockedSide.links[0].direction, 'blocked-by', 'DEMO-2 is blocked by DEMO-1');
  assert.equal(blockedSide.links[0].linkedKey, 'DEMO-1');

  // A non-Blocks link type stays 'related' on either side.
  const related = normalizeJiraIssue({
    key: 'DEMO-3',
    fields: {
      summary: 'z', status: { name: 'To Do', statusCategory: { key: 'new' } },
      issuelinks: [{ type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, inwardIssue: { key: 'DEMO-4', fields: {} } }],
    },
  });
  assert.equal(related.links[0].direction, 'related');
});
