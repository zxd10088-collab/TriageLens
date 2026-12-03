#!/usr/bin/env node
/**
 * Seed the DEMO backlog into a real Jira Cloud site (Phase 3, dev-only
 * script — it runs OUTSIDE Forge, so the app's no-egress rule is intact).
 *
 * Dry-run by default: prints the issues it would create, re-based so the
 * relative ages in src/lib/mockData.js land on today.
 * To actually create issues, ALL of these must be set by the user:
 *   JIRA_SITE=https://<site>.atlassian.net
 *   JIRA_EMAIL=<user email>
 *   JIRA_API_TOKEN=<user-created API token>   (never commit / log this)
 *   node scripts/seed-backlog.mjs --apply --project DEMO
 * Note: Jira REST cannot back-date created/updated timestamps, so on a
 * real site the staleness signals grow naturally after seeding; for the
 * demo video, seed 2-3 weeks before recording or adjust priorities /
 * status ages via issue transitions. See README "Known limitations".
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buildSeedIssues } = require('../src/lib/mockData.js');

const apply = process.argv.includes('--apply');
const projectArg = process.argv.find((a) => a.startsWith('--project='));
const projectKey = projectArg ? projectArg.split('=')[1] : 'DEMO';
const issues = buildSeedIssues(new Date().toISOString())
  .map((i) => ({ ...i, key: i.key.replace(/^DEMO/, projectKey) }));

if (!apply) {
  console.log(`Dry run: ${issues.length} issues would be created in project ${projectKey}:`);
  for (const i of issues) console.log(` - ${i.key} [${i.priority}/${i.status}] ${i.summary}`);
  console.log('\nRe-run with --apply and JIRA_SITE / JIRA_EMAIL / JIRA_API_TOKEN set to create them.');
  process.exit(0);
}

const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Missing JIRA_SITE / JIRA_EMAIL / JIRA_API_TOKEN — refusing to apply.');
  process.exit(1);
}
const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
for (const i of issues) {
  const res = await fetch(`${JIRA_SITE}/rest/api/3/issue`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        summary: i.summary,
        issuetype: { name: 'Task' },
        priority: { name: i.priority === 'Critical' ? 'Highest' : i.priority },
        labels: i.labels,
        description: i.description
          ? { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: i.description }] }] }
          : undefined,
      },
    }),
  });
  console.log(`${i.key}: HTTP ${res.status}`);
  if (!res.ok) { console.error(await res.text()); process.exit(1); }
}
console.log('Seed complete. Assignees, links, status ages and comment counts must be set in the Jira UI / via follow-up API calls — see README.');
