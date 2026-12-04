'use strict';

/**
 * Regression test for the 2026-12-03 production incident: the UI Kit
 * resolver handler (index.handler) was null in production because
 * createHandler() read `require('@forge/resolver').Resolver`, which does
 * not exist in @forge/resolver v2 (exports are `default` + `makeResolver`),
 * and `new Resolver()` threw outside the try. Every invoke then failed
 * with "TypeError: i[Q.functionName] is not a function" and the project
 * page stuck on "Loading rescue queue…". This test dispatches through
 * the handler exactly the way the Forge runtime does (call.functionKey),
 * so a null or mis-wired handler fails here instead of in production.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEMO_NOW } = require('../src/lib/mockData');

test('resolver handler: dispatches getQueue and returns the ranked seed queue', async () => {
  const { handler } = require('../src/index');
  assert.notEqual(handler, null, 'index.handler must not be null');
  assert.equal(typeof handler, 'function', 'index.handler must be the v2 dispatch function');
  const result = await handler({
    call: { functionKey: 'getQueue', payload: { useSeedData: true, now: DEMO_NOW } },
    context: {},
  });
  assert.ok(Array.isArray(result.issues), 'queue must list issues');
  assert.ok(result.issues.length > 0, 'queue must not be empty');
  assert.equal(result.issues[0].key, 'DEMO-1');
  assert.equal(result.issues[1].key, 'DEMO-2');
});

test('resolver handler: dispatches getIssueRisk for DEMO-1', async () => {
  const { handler } = require('../src/index');
  const result = await handler({
    call: { functionKey: 'getIssueRisk', payload: { issueKey: 'DEMO-1', useSeedData: true, now: DEMO_NOW } },
    context: {},
  });
  assert.equal(result.found, true);
  assert.equal(result.key, 'DEMO-1');
  assert.ok(result.score > 0, 'DEMO-1 must score above zero');
});

test('resolver: `now` defaults to real time, not the fixed seed date (§14)', async () => {
  // 2026-12-04 re-test: the resolver defaulted `now` to DEMO_NOW
  // (2026-11-20), so live issues scored as of Nov 20 and DEMO-1 read
  // 39 instead of 69. With no `now` in the payload, scores must be
  // stamped within minutes of the real current time.
  const { handler } = require('../src/index');
  const before = Date.now();
  const result = await handler({
    call: { functionKey: 'getQueue', payload: { useSeedData: true } },
    context: {},
  });
  const stamped = new Date(result.issues[0].scoredAt).getTime();
  assert.ok(stamped >= before - 60 * 1000, 'scoredAt must not be in the past (fixed seed date)');
  assert.ok(stamped <= Date.now() + 60 * 1000, 'scoredAt must not be in the future');
});
