'use strict';

/**
 * Regression tests for the §15 glance fix: the Details rows showed the
 * label text ("TriageLens Risk") as the value instead of the numeric
 * score, because the jira:issueGlance module defined no status and no
 * dynamicProperties. The dynamicProperties handler must return the
 * issue's score as a badge, and the badge must agree with the issue
 * panel's getIssueRisk for the same issue.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { dynamicProperties } = require('../src/functions/glance');
const { explainIssueRisk } = require('../src/lib/triageService');
const { buildSeedIssues, DEMO_NOW } = require('../src/lib/mockData');

function payloadFor(issueKey, now) {
  return {
    cloudId: 'test-cloud',
    extension: {
      type: 'jira:issueGlance',
      issue: { id: '10000', type: 'issue', key: issueKey, typeId: '10001' },
      project: { id: '10000', type: 'project', key: 'DEMO' },
    },
    now,
  };
}

test('glance dynamicProperties: returns the issue score as a badge', async () => {
  const issues = buildSeedIssues();
  const expected = explainIssueRisk(issues, 'DEMO-1', { now: DEMO_NOW });
  assert.equal(expected.found, true);
  const result = await dynamicProperties(payloadFor('DEMO-1', DEMO_NOW));
  assert.deepEqual(result, {
    status: { type: 'badge', value: { label: String(expected.score) } },
  });
});

test('glance dynamicProperties: badge agrees with the panel score for every seed issue', async () => {
  const issues = buildSeedIssues();
  for (const issue of issues) {
    const expected = explainIssueRisk(issues, issue.key, { now: DEMO_NOW });
    const result = await dynamicProperties(payloadFor(issue.key, DEMO_NOW));
    assert.equal(result.status.value.label, String(expected.score), issue.key);
    assert.equal(result.status.type, 'badge', issue.key);
  }
});

test('glance dynamicProperties: unknown issue and missing key return no status', async () => {
  assert.deepEqual(await dynamicProperties(payloadFor('DEMO-99', DEMO_NOW)), {});
  assert.deepEqual(await dynamicProperties({ extension: {} }), {});
  assert.deepEqual(await dynamicProperties({}), {});
});
