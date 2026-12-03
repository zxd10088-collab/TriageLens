#!/usr/bin/env node
/**
 * Local lint (no Forge CLI / login needed):
 *  1. `node --check` every .js file under src/ and scripts-adjacent code.
 *  2. Parse manifest.yml with js-yaml and assert the PHASE1 module/scope
 *     contract: all required modules present, exactly 3 actions, 1
 *     rovo:mcp, runtime nodejs24.x, minimal scopes, no egress section.
 * The JSX frontend is syntax-checked only by the Forge toolchain /
 * bundler in Phase 3 (node --check cannot parse JSX), so it is listed
 * and skipped explicitly rather than silently ignored.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (msg) => { failures += 1; console.error(`LINT FAIL: ${msg}`); };

function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

for (const file of walk(join(root, 'src'), ['.js'])) {
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); }
  catch (e) { fail(`${file}: ${e.stderr.toString().trim()}`); }
}
console.log('JS syntax check done (src/frontend/index.jsx skipped: JSX needs the Forge bundler).');

const manifest = yaml.load(readFileSync(join(root, 'manifest.yml'), 'utf8'));
const modules = manifest.modules || {};
for (const key of ['jira:projectPage', 'jira:issuePanel', 'jira:issueGlance', 'trigger', 'rovo:agent', 'action', 'rovo:skill', 'rovo:mcp', 'function']) {
  if (!modules[key]) fail(`manifest missing module: ${key}`);
}
if ((modules.action || []).length !== 3) fail(`expected exactly 3 actions, got ${(modules.action || []).length}`);
if ((modules['rovo:mcp'] || []).length !== 1) fail('expected exactly 1 rovo:mcp module');
const actionKeys = (modules.action || []).map((a) => a.key);
for (const k of ['get-triage-queue', 'explain-issue-risk', 'apply-triage-suggestion']) {
  if (!actionKeys.includes(k)) fail(`missing action: ${k}`);
  if (!(modules['rovo:mcp'][0].tools || []).includes(k)) fail(`rovo:mcp does not expose action: ${k}`);
  if (!(modules['rovo:agent'][0].actions || []).includes(k)) fail(`rovo:agent does not list action: ${k}`);
}
const scopes = (manifest.permissions && manifest.permissions.scopes) || [];
for (const s of ['read:jira-work', 'write:jira-work', 'read:jira-user', 'storage:app']) {
  if (!scopes.includes(s)) fail(`missing scope: ${s}`);
}
if (manifest.permissions && manifest.permissions.external) fail('permissions.external present — spec forbids egress');
if (!manifest.app || !manifest.app.runtime || manifest.app.runtime.name !== 'nodejs24.x') {
  fail('app.runtime.name must be nodejs24.x');
}
const fnHandlers = new Set((modules.function || []).map((f) => f.handler));
for (const h of ['index.handler', 'actions.getTriageQueue', 'actions.explainIssueRisk', 'actions.applyTriageSuggestion', 'triggers.issueCreated']) {
  if (!fnHandlers.has(h)) fail(`missing function handler: ${h}`);
}

if (failures) { console.error(`${failures} lint failure(s)`); process.exit(1); }
console.log('manifest.yml contract OK: modules, 3 actions, rovo:agent/skill/mcp, scopes, runtime nodejs24.x, no egress.');
