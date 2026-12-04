'use strict';

/**
 * Thin wrapper over @forge/api requestJira. The Forge module is required
 * lazily so this file (and everything importing it) loads and tests fine
 * on a plain Node VM with no Forge runtime. All calls stay inside Jira
 * via requestJira asApp — no external fetch / egress (PHASE1 §2.2).
 */

function loadForgeApi() {
  try {
    // eslint-disable-next-line global-require
    return require('@forge/api');
  } catch {
    return null;
  }
}

function createJiraClient(forgeApi) {
  const api = forgeApi || loadForgeApi();
  if (!api || typeof api.asApp !== 'function') {
    throw new Error('Forge API unavailable: @forge/api could not be loaded (expected outside the Forge runtime)');
  }
  if (typeof api.route !== 'function') {
    throw new Error('Forge API unavailable: @forge/api route export missing');
  }
  // §13: requestJira requires a `route` object, NOT a plain string — a
  // string throws "You must create your route using the 'route' export
  // from '@forge/api'". That error made every live Jira load fail in
  // production (the queue silently fell back to seed data) and broke
  // every write (comment / label / link). `route` is a template tag:
  // path interpolations are validated, query interpolations are
  // URL-encoded, so callers pass RAW values (no encodeURIComponent).
  const route = api.route;
  const requestJira = (routeObj, init) => api.asApp().requestJira(routeObj, init);
  const json = (body) => ({
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const SEARCH_FIELDS = 'summary,description,status,priority,assignee,reporter,created,updated,duedate,labels,components,comment,issuelinks';

  return {
    /** JQL search -> normalised issues (mapping kept deliberately small;
     *  Phase 3 spike must re-verify the current search endpoint, PHASE1 §3 risk 5). */
    async searchIssues(jql, maxResults = 100) {
      const res = await requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=${maxResults}&fields=${SEARCH_FIELDS}`);
      const data = await res.json();
      return (data.issues || []).map(normalizeJiraIssue);
    },
    async getIssue(issueKey) {
      const res = await requestJira(route`/rest/api/3/issue/${issueKey}`);
      return normalizeJiraIssue(await res.json());
    },
    async addComment(issueKey, bodyText) {
      const res = await requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        ...json({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: bodyText }] }] } }),
      });
      return { status: res.status };
    },
    async addLabel(issueKey, label) {
      const res = await requestJira(route`/rest/api/3/issue/${issueKey}`, {
        method: 'PUT', ...json({ update: { labels: [{ add: label }] } }),
      });
      return { status: res.status };
    },
    async updatePriority(issueKey, priorityName) {
      const res = await requestJira(route`/rest/api/3/issue/${issueKey}`, {
        method: 'PUT', ...json({ fields: { priority: { name: priorityName } } }),
      });
      return { status: res.status };
    },
    async createIssueLink(issueKey, linkedKey, linkType) {
      const res = await requestJira(route`/rest/api/3/issueLink`, {
        method: 'POST',
        ...json({ type: { name: linkType }, inwardIssue: { key: issueKey }, outwardIssue: { key: linkedKey } }),
      });
      return { status: res.status };
    },
  };
}

/** Map a raw Jira REST issue to the scoring engine's normalised shape. */
function normalizeJiraIssue(raw) {
  const f = (raw && raw.fields) || {};
  const links = [];
  // Jira link semantics (Blocks type): the OUTWARD issue is the blocker
  // ("blocks"), the INWARD issue is the blocked one ("is blocked by").
  // So from THIS issue's point of view:
  //   - an inwardIssue entry means THIS issue blocks the linked issue
  //     (the linked issue is the inward/blocked side);
  //   - an outwardIssue entry means THIS issue is blocked BY the linked
  //     issue (the linked issue is the outward/blocker side).
  // §14: the previous mapping had these two backwards — DEMO-1 (which
  // blocks DEMO-2/5/11) was read as blocked-by them, and DEMO-2 as
  // blocking DEMO-1. That flipped the silent-blocker points between
  // them and is half of why the 2026-12-04 re-test scores did not match
  // the Dec 3 expectation (which was itself computed through the
  // inverted mapping: 69/65, not the true 61/73).
  for (const link of f.issuelinks || []) {
    if (link.inwardIssue) {
      links.push({
        type: link.type && link.type.name,
        direction: link.type && link.type.inward === 'is blocked by' ? 'blocks' : 'related',
        linkedKey: link.inwardIssue.key,
        linkedStatusCategory: link.inwardIssue.fields && link.inwardIssue.fields.status
          ? link.inwardIssue.fields.status.statusCategory.key : undefined,
        linkedLastActivityAt: link.inwardIssue.fields && link.inwardIssue.fields.updated,
      });
    }
    if (link.outwardIssue) {
      links.push({
        type: link.type && link.type.name,
        direction: link.type && link.type.outward === 'blocks' ? 'blocked-by' : 'related',
        linkedKey: link.outwardIssue.key,
        linkedStatusCategory: link.outwardIssue.fields && link.outwardIssue.fields.status
          ? link.outwardIssue.fields.status.statusCategory.key : undefined,
        linkedLastActivityAt: link.outwardIssue.fields && link.outwardIssue.fields.updated,
      });
    }
  }
  return {
    key: raw.key,
    summary: f.summary || '',
    description: typeof f.description === 'string' ? f.description : extractAdfText(f.description),
    status: f.status ? f.status.name : 'To Do',
    statusCategory: f.status && f.status.statusCategory ? f.status.statusCategory.key : undefined,
    priority: f.priority ? f.priority.name : 'Medium',
    assignee: f.assignee ? f.assignee.displayName : null,
    reporter: f.reporter ? f.reporter.displayName : null,
    created: f.created, updated: f.updated, lastActivityAt: f.updated,
    statusChangedAt: f.created, // Phase 3: derive from changelog/status history.
    dueDate: f.duedate || null,
    labels: f.labels || [],
    components: (f.components || []).map((c) => c.name),
    commentCount: f.comment ? f.comment.total : 0,
    links,
  };
}

function extractAdfText(adf) {
  if (!adf || !Array.isArray(adf.content)) return '';
  const parts = [];
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'text' && node.text) parts.push(node.text);
    (node.content || []).forEach(walk);
  };
  adf.content.forEach(walk);
  return parts.join(' ');
}

module.exports = { createJiraClient, normalizeJiraIssue };
