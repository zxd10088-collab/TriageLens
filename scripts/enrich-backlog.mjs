#!/usr/bin/env node
/**
 * Enrich the live DEMO backlog (Phase 4 demo prep — dev-only script, runs
 * OUTSIDE Forge, so the app's no-egress rule is intact).
 *
 * Applies the mock story (src/lib/mockData.js) to the real DEMO-1…DEMO-14
 * on the dev site: statuses, assignees, Blocks links, and one story
 * comment per issue that has comments in the mock. Idempotent: skips
 * anything already in the target state, so re-runs are safe.
 *
 * The mock assignees (Alex Chen, Maria Lopez, Tom Becker, Priya Nair)
 * are fictional — this dev site has exactly one human user (the owner).
 * Issues with an assignee in the story are assigned to the site owner;
 * issues with assignee: null in the story (DEMO-1, DEMO-2, DEMO-9)
 * stay unassigned, which is what makes them score as rescue risks.
 *
 * Jira REST cannot back-date timestamps: transitions/comments posted now
 * set `updated` to today, but the scoring engine derives time-in-status
 * from `created`, so staleness signals survive enrichment.
 *
 * Required env:
 *   JIRA_SITE=https://<site>.atlassian.net
 *   JIRA_EMAIL=<user email>
 *   JIRA_API_TOKEN=<user-created API token>   (never commit / log this)
 *   node scripts/enrich-backlog.mjs --apply --project DEMO
 * Without --apply it prints the plan only (dry run).
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buildSeedIssues } = require('../src/lib/mockData.js');

const apply = process.argv.includes('--apply');
const projectArg = process.argv.find((a) => a.startsWith('--project='));
const projectKey = projectArg ? projectArg.split('=')[1] : 'DEMO';

const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Missing JIRA_SITE / JIRA_EMAIL / JIRA_API_TOKEN — refusing to run.');
  process.exit(1);
}
const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
const jsonHeaders = {
  Authorization: `Basic ${auth}`,
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

async function api(path, init = {}) {
  const res = await fetch(`${JIRA_SITE}${path}`, { headers: jsonHeaders, ...init });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${init.method || 'GET'} ${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null; // some endpoints (e.g. issueLink) return 201 with an empty body
}

// One representative story comment per issue that has comments in the mock.
// DEMO-1, DEMO-2, DEMO-14 have commentCount 0 in the story — no comment.
const COMMENTS = {
  'DEMO-3': 'Reproduced on Safari 18 after idle timeout — blank page on reload. Looks like the session check runs before the router mounts.',
  'DEMO-4': 'Same blank-page symptom as DEMO-3 on Safari. Keeping this open until we confirm whether it is the same root cause.',
  'DEMO-5': 'Webhook payload looks fine in the logs; the order state machine never leaves pending. Suspect the transition guard.',
  'DEMO-6': 'Finance confirmed CSV is fine; blocked on the search indexing job (DEMO-14) for the underlying report data.',
  'DEMO-7': 'Provider deadline is end of month. SDK upgrade is a minor bump — needs a staging pass before prod.',
  'DEMO-8': 'Typo confirmed on the pricing page. One-line fix, will bundle with the next frontend deploy.',
  'DEMO-9': 'Sync skipped a batch again last night with no error. Adding alerting before we chase the root cause.',
  'DEMO-10': 'Two more enterprise customers hit gateway timeouts at checkout this week. Likely the same pool exhaustion as DEMO-1.',
  'DEMO-11': 'Refund API returns 200 but the provider shows no payout. Escalated to the provider support queue.',
  'DEMO-12': 'Copy deck is in the shared drive. Low priority — pick up after the checkout work lands.',
  'DEMO-13': 'Migration finished in October and the managed instance has been stable since. Closing this out.',
};

// Story status targets by statusCategory (site locale is zh-CN, so match
// on statusCategory key, not the localised status name).
const STATUS_TARGET = { 'DEMO-1': 'indeterminate', 'DEMO-3': 'indeterminate', 'DEMO-5': 'indeterminate', 'DEMO-8': 'indeterminate', 'DEMO-13': 'done', 'DEMO-14': 'indeterminate' };

// Blocks links: [blocker, blocked]
const BLOCKS_LINKS = [
  ['DEMO-1', 'DEMO-2'],
  ['DEMO-1', 'DEMO-5'],
  ['DEMO-1', 'DEMO-11'],
  ['DEMO-14', 'DEMO-6'],
];

const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

const me = await api('/rest/api/3/myself');
console.log(`Owner: ${me.displayName} (${me.accountId})`);

const data = await api(`/rest/api/3/search/jql?jql=${encodeURIComponent(`project = ${projectKey} ORDER BY key ASC`)}&maxResults=50&fields=status,assignee,comment,issuelinks`);
const live = new Map((data.issues || []).map((i) => [i.key, i.fields]));
console.log(`Live issues in ${projectKey}: ${live.size}`);

const story = new Map(buildSeedIssues().map((i) => [i.key, i]));

let planned = 0;
const plan = [];
for (const [key, s] of story) {
  const f = live.get(key);
  if (!f) { plan.push(`${key}: NOT FOUND on site — skipped`); continue; }
  const steps = [];
  const targetCat = STATUS_TARGET[key];
  const currentCat = f.status && f.status.statusCategory ? f.status.statusCategory.key : '?';
  if (targetCat && currentCat !== targetCat) {
    steps.push(`status ${f.status.name} -> ${targetCat === 'done' ? 'Done' : 'In Progress'}`);
  }
  if (s.assignee && !f.assignee) steps.push(`assignee -> ${me.displayName}`);
  if (!s.assignee && f.assignee) steps.push('assignee -> UNASSIGN (unexpected)');
  const commentText = COMMENTS[key];
  if (commentText && (f.comment ? f.comment.total : 0) === 0) steps.push('comment (1 story comment)');
  plan.push(`${key}: ${steps.length ? steps.join(' | ') : 'already enriched'}`);
  planned += steps.length;
}
console.log(plan.join('\n'));
console.log(`\nPlanned actions: ${planned}`);
if (!apply) {
  console.log('Dry run — re-run with --apply to execute.');
  process.exit(0);
}

for (const [key, s] of story) {
  const f = live.get(key);
  if (!f) continue;
  const targetCat = STATUS_TARGET[key];
  const currentCat = f.status && f.status.statusCategory ? f.status.statusCategory.key : '?';
  if (targetCat && currentCat !== targetCat) {
    const t = await api(`/rest/api/3/issue/${key}/transitions`);
    const match = (t.transitions || []).find((tr) => tr.to && tr.to.statusCategory && tr.to.statusCategory.key === targetCat);
    if (!match) throw new Error(`${key}: no transition to statusCategory ${targetCat} (have: ${(t.transitions || []).map((tr) => tr.to.name).join(', ')})`);
    await api(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: match.id } }) });
    console.log(`${key}: status -> ${match.to.name}`);
  }
  if (s.assignee && !f.assignee) {
    await api(`/rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ fields: { assignee: { accountId: me.accountId } } }) });
    console.log(`${key}: assignee -> ${me.displayName}`);
  }
  const commentText = COMMENTS[key];
  if (commentText && (f.comment ? f.comment.total : 0) === 0) {
    await api(`/rest/api/3/issue/${key}/comment`, { method: 'POST', body: JSON.stringify({ body: adf(commentText) }) });
    console.log(`${key}: comment posted`);
  }
}

for (const [blocker, blocked] of BLOCKS_LINKS) {
  const f = live.get(blocked);
  // From the blocked issue's side, the blocker appears as outwardIssue.
  const already = (f && f.issuelinks || []).some((l) => l.type && l.type.name === 'Blocks' && l.outwardIssue && l.outwardIssue.key === blocker);
  if (already) { console.log(`${blocker} blocks ${blocked}: already linked`); continue; }
  await api('/rest/api/3/issueLink', {
    method: 'POST',
    body: JSON.stringify({ type: { name: 'Blocks' }, inwardIssue: { key: blocked }, outwardIssue: { key: blocker } }),
  });
  console.log(`${blocker} blocks ${blocked}: link created`);
}

console.log('Enrichment complete.');
