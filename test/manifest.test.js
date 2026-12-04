'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..');
const manifest = yaml.load(fs.readFileSync(path.join(root, 'manifest.yml'), 'utf8'));

test('manifest: all PHASE1 modules present, exactly 3 actions, 1 rovo:mcp', () => {
  const m = manifest.modules;
  for (const k of ['jira:projectPage', 'jira:issuePanel', 'jira:issueGlance', 'trigger', 'rovo:agent', 'rovo:skill', 'rovo:mcp', 'function']) {
    assert.ok(m[k], `missing ${k}`);
  }
  assert.equal(m.action.length, 3);
  assert.equal(m['rovo:mcp'].length, 1);
  assert.deepEqual(m.trigger[0].events, ['avi:jira:created:issue']);
});

test('manifest: agent + MCP expose the same three action keys', () => {
  const keys = manifest.modules.action.map((a) => a.key).sort();
  assert.deepEqual(keys, ['apply-triage-suggestion', 'explain-issue-risk', 'get-triage-queue']);
  assert.deepEqual([...manifest.modules['rovo:agent'][0].actions].sort(), keys);
  assert.deepEqual([...manifest.modules['rovo:mcp'][0].tools].sort(), keys);
  assert.ok(manifest.modules['rovo:agent'][0].name.length <= 30);
  const verbs = Object.fromEntries(manifest.modules.action.map((a) => [a.key, a.actionVerb]));
  assert.equal(verbs['get-triage-queue'], 'GET');
  assert.equal(verbs['apply-triage-suggestion'], 'UPDATE');
});

test('manifest: minimal scopes, nodejs24.x, no egress, resources exist', () => {
  assert.deepEqual([...manifest.permissions.scopes].sort(),
    ['read:jira-user', 'read:jira-work', 'storage:app', 'write:jira-work']);
  assert.equal(manifest.permissions.external, undefined);
  assert.equal(manifest.app.runtime.name, 'nodejs24.x');
  for (const r of manifest.resources) {
    assert.ok(fs.existsSync(path.join(root, r.path)), `resource path missing: ${r.path}`);
  }
  assert.ok(fs.existsSync(path.join(root, 'src/rovo/prompts/triage-captain.txt')));
  assert.ok(fs.existsSync(path.join(root, 'src/rovo/skills/triage-playbook.md')));
});

test('manifest: every function handler resolves to a real export', () => {
  const index = require('../src/index');
  const actions = require('../src/actions');
  const triggers = require('../src/triggers');
  const glance = require('../src/glance');
  const byFile = { index, actions, triggers, glance };
  for (const fn of manifest.modules.function) {
    const [file, exported] = fn.handler.split('.');
    assert.equal(typeof byFile[file][exported] !== 'undefined', true,
      `handler ${fn.handler} not exported`);
    if (file !== 'index') assert.equal(typeof byFile[file][exported], 'function', `${fn.handler} must be a function`);
  }
  // index.handler is the UI Kit resolver entry point: it must be a live
  // callable (v2 @forge/resolver dispatch function) or an object of
  // resolver functions — never null. On 2026-12-03 a bad @forge/resolver
  // import left it null, and every production UI Kit invoke failed with
  // "TypeError: i[Q.functionName] is not a function" (project page stuck
  // on "Loading rescue queue…"). The old test skipped index here, which
  // is why the bug shipped.
  assert.notEqual(index.handler, null, 'index.handler must not be null');
  assert.ok(typeof index.handler === 'function' || typeof index.handler === 'object',
    'index.handler must be callable or a resolver map');
});

test('manifest: issue glance shows the numeric score via dynamicProperties (§15)', () => {
  const glance = manifest.modules['jira:issueGlance'][0];
  assert.equal(glance.dynamicProperties.function, 'glance-dynamic-props');
  const fn = manifest.modules.function.find((f) => f.key === 'glance-dynamic-props');
  assert.ok(fn, 'glance dynamicProperties function must exist');
  assert.equal(fn.handler, 'glance.dynamicProperties');
  assert.ok(fn.key.length <= 23, 'function keys are max 23 chars');
});
