#!/usr/bin/env node
/** Offline demo: score the seed backlog and print the rescue queue.
 *  Run: npm run demo */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buildSeedIssues, DEMO_NOW } = require('../src/lib/mockData.js');
const { getTriageQueue, explainIssueRisk } = require('../src/lib/triageService.js');

const issues = buildSeedIssues();
const queue = getTriageQueue(issues, { now: DEMO_NOW });
console.log(`TriageLens rescue queue @ ${DEMO_NOW} (${queue.total} open issues)\n`);
for (const q of queue.issues) {
  console.log(`${String(q.score).padStart(3)}  ${q.key.padEnd(8)} [${q.filters.join(', ')}] ${q.summary}`);
  console.log(`     -> ${q.topReason}`);
}
const top = explainIssueRisk(issues, queue.issues[0].key, { now: DEMO_NOW });
console.log(`\nTop issue breakdown (${top.key}):`);
for (const c of top.breakdown) console.log(`  ${c.label.padEnd(18)} +${c.points}`);
console.log(`  Suggested: ${top.suggestedAction.label}`);
