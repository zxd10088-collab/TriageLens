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

test('resolver handler: dispatches getQueue and returns the ranked seed queue', async () => {
  const { handler } = require('../src/index');
  assert.notEqual(handler, null, 'index.handler must not be null');
  assert.equal(typeof handler, 'function', 'index.handler must be the v2 dispatch function');
  const result = await handler({
    call: { functionKey: 'getQueue', payload: { useSeedData: true } },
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
    call: { functionKey: 'getIssueRisk', payload: { issueKey: 'DEMO-1', useSeedData: true } },
    context: {},
  });
  assert.equal(result.found, true);
  assert.equal(result.key, 'DEMO-1');
  assert.ok(result.score > 0, 'DEMO-1 must score above zero');
});
