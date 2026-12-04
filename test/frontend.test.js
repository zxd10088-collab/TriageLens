'use strict';

/**
 * Regression test for the 2026-12-04 production incident (§13): the queue
 * page went blank in production even though the resolver returned 13
 * issues, because src/frontend/index.jsx imported UI Kit 1 components
 * (`Page`, `Table`, `Head`, `Row`, `Cell`) that @forge/react (UI Kit 2)
 * does NOT export. Each import was `undefined`, and rendering an
 * undefined component unmounts the whole view — the loading text showed,
 * then blank. Nothing in the old tests touched the frontend import list,
 * so the drift shipped silently. This test parses the frontend's
 * @forge/react import list and asserts every imported name is actually
 * defined in the installed package, and that no retired UI Kit 1 table /
 * page tags remain in the file.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const FRONTEND = join(__dirname, '..', 'src', 'frontend', 'index.jsx');

function frontendImports() {
  const src = readFileSync(FRONTEND, 'utf8');
  const m = src.match(/import\s+(\w+)\s*,\s*\{([^}]*)\}\s*from\s*'@forge\/react'/s);
  assert.ok(m, 'frontend must import from @forge/react');
  const named = m[2].split(',').map((s) => s.trim()).filter(Boolean);
  return { defaultImport: m[1], named, src };
}

test('frontend: every @forge/react import used by index.jsx is actually exported', () => {
  // @forge/bridge throws at require time when no bridge is present, so
  // stub it before requiring @forge/react (same stub the reconciler uses).
  globalThis.__bridge = { callBridge: async () => ({}) };
  globalThis.self = globalThis;
  const { named } = frontendImports();
  const ForgeReact = require('@forge/react');
  // The file binds the default export as ForgeReconciler; it must exist.
  assert.notEqual(typeof ForgeReact.default, 'undefined', '@forge/react must have a default export (ForgeReconciler)');
  for (const name of named) {
    assert.notEqual(
      typeof ForgeReact[name],
      'undefined',
      `@forge/react must export ${name} (imported by src/frontend/index.jsx) — UI Kit 1 leftovers are undefined and blank the page`,
    );
  }
});

test('frontend: no retired UI Kit 1 Table/Page tags remain in index.jsx', () => {
  const { src } = frontendImports();
  // Match the tag name with a word boundary so <Heading does not trip <Head.
  for (const tag of ['Page', 'Table', 'Head', 'Row', 'Cell']) {
    const re = new RegExp(`<${tag}[\\s/>]`);
    assert.ok(!re.test(src), `index.jsx must not use retired UI Kit 1 tag <${tag}> — use DynamicTable instead`);
  }
});

test('frontend: IssueRiskPanel surfaces a rejected getIssueRisk instead of hanging (§14)', () => {
  // 2026-12-04 re-test: the panel sat on "Scoring this issue…" for
  // 60s twice — its getIssueRisk invoke had no .catch, so any rejection
  // (dead backend, bridge-delivery anomaly) never resolved the loading
  // state. The panel effect must catch the invoke and render an error.
  const { src } = frontendImports();
  const panelStart = src.indexOf('function IssueRiskPanel');
  assert.ok(panelStart >= 0, 'IssueRiskPanel must exist');
  const panelBody = src.slice(panelStart, src.indexOf('function App', panelStart));
  assert.ok(
    /\.catch\(/.test(panelBody),
    'IssueRiskPanel must .catch() its getIssueRisk invoke — a rejection must surface, not hang on "Scoring this issue…"',
  );
  assert.ok(
    /Could not score this issue/.test(panelBody),
    'IssueRiskPanel must render an error message when scoring fails',
  );
});
