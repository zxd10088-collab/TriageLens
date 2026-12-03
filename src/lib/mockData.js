'use strict';

/**
 * Seed dataset: a messy 14-issue demo backlog (DEMO project) for the
 * TriageLens demo story in PHASE1.md §3. Dates are pinned to DEMO_NOW so
 * scores are deterministic offline; scripts/seed-backlog.mjs re-bases the
 * same relative ages onto the seeding day when creating real Jira issues.
 */

const DEMO_NOW = '2026-11-20T09:00:00.000Z';

function daysAgo(n, nowIso = DEMO_NOW) {
  const d = new Date(nowIso);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString();
}

function issue(partial) {
  return {
    description: 'Context is in the linked ticket and team chat.',
    status: 'To Do',
    statusCategory: 'new',
    priority: 'Medium',
    assignee: 'Alex Chen',
    reporter: 'Priya Nair',
    labels: [],
    components: [],
    commentCount: 3,
    dueDate: '2026-12-01',
    links: [],
    ...partial,
  };
}

function buildSeedIssues(nowIso = DEMO_NOW) {
  const ago = (n) => daysAgo(n, nowIso);
  return [
    issue({
      key: 'DEMO-1',
      summary: 'Checkout fails: database connection pool exhausted under load',
      description: 'Pool saturates at ~200 concurrent checkouts; requests queue and time out. No agreed fix yet.',
      status: 'In Progress', statusCategory: 'indeterminate', priority: 'Critical',
      assignee: null, created: ago(26), updated: ago(19), lastActivityAt: ago(19),
      statusChangedAt: ago(19), dueDate: null, labels: ['checkout', 'backend'],
      components: ['Payments'], commentCount: 0,
      links: [
        { type: 'Blocks', direction: 'blocks', linkedKey: 'DEMO-2', linkedStatusCategory: 'new', linkedLastActivityAt: ago(2) },
        { type: 'Blocks', direction: 'blocks', linkedKey: 'DEMO-5', linkedStatusCategory: 'indeterminate', linkedLastActivityAt: ago(6) },
        { type: 'Blocks', direction: 'blocks', linkedKey: 'DEMO-11', linkedStatusCategory: 'new', linkedLastActivityAt: ago(4) },
      ],
    }),
    issue({
      key: 'DEMO-2',
      summary: 'Payment outage: gateway returns 502 for all checkouts',
      description: '',
      status: 'To Do', statusCategory: 'new', priority: 'Critical',
      assignee: null, created: ago(6), updated: ago(6), lastActivityAt: ago(6),
      statusChangedAt: ago(6), dueDate: null, labels: ['checkout', 'payments'],
      components: ['Payments'], commentCount: 0,
      links: [
        { type: 'Blocks', direction: 'blocked-by', linkedKey: 'DEMO-1', linkedStatusCategory: 'indeterminate', linkedLastActivityAt: ago(19) },
      ],
    }),
    issue({
      key: 'DEMO-3',
      summary: 'Login page crashes on Safari when session expires',
      description: 'White screen after idle timeout in Safari 18. Acceptance criteria: given an expired session, when the user reloads, then they see the login form.',
      status: 'In Progress', statusCategory: 'indeterminate', priority: 'High',
      assignee: 'Maria Lopez', created: ago(9), updated: ago(7), lastActivityAt: ago(7),
      statusChangedAt: ago(7), labels: ['auth', 'safari'], components: ['Frontend'], commentCount: 4,
    }),
    issue({
      key: 'DEMO-4',
      summary: 'Safari login crash after session expiry',
      description: 'Users report a blank page on Safari when their session has expired and they try to sign in again.',
      status: 'To Do', statusCategory: 'new', priority: 'Medium',
      assignee: 'Tom Becker', created: ago(6), updated: ago(6), lastActivityAt: ago(6),
      statusChangedAt: ago(6), dueDate: null, labels: ['auth', 'safari'],
      components: ['Frontend'], commentCount: 1,
    }),
    issue({
      key: 'DEMO-5',
      summary: 'Orders stuck in pending state after successful checkout',
      description: 'Order state never transitions after payment capture. Acceptance criteria: given a captured payment, when the webhook arrives, then the order moves to confirmed.',
      status: 'In Progress', statusCategory: 'indeterminate', priority: 'High',
      assignee: 'Alex Chen', created: ago(12), updated: ago(6), lastActivityAt: ago(6),
      statusChangedAt: ago(11), labels: ['orders'], components: ['Payments'], commentCount: 6,
      links: [
        { type: 'Blocks', direction: 'blocked-by', linkedKey: 'DEMO-1', linkedStatusCategory: 'indeterminate', linkedLastActivityAt: ago(19) },
      ],
    }),
    issue({
      key: 'DEMO-6',
      summary: 'Add CSV export to the monthly billing report',
      description: 'Finance wants the billing report as CSV. Acceptance criteria: given a report, when export is clicked, then a CSV downloads.',
      status: 'To Do', statusCategory: 'new', priority: 'Medium',
      assignee: 'Priya Nair', created: ago(31), updated: ago(24), lastActivityAt: ago(24),
      statusChangedAt: ago(31), labels: ['billing', 'export'], components: ['Reporting'], commentCount: 1,
      links: [
        { type: 'Blocks', direction: 'blocked-by', linkedKey: 'DEMO-14', linkedStatusCategory: 'indeterminate', linkedLastActivityAt: ago(16) },
      ],
    }),
    issue({
      key: 'DEMO-7',
      summary: 'Upgrade payment SDK before provider deadline',
      description: '',
      status: 'To Do', statusCategory: 'new', priority: 'High',
      assignee: 'Maria Lopez', created: ago(4), updated: ago(4), lastActivityAt: ago(4),
      statusChangedAt: ago(4), dueDate: null, labels: ['payments'], components: ['Payments'], commentCount: 2,
    }),
    issue({
      key: 'DEMO-8',
      summary: 'Fix typo on pricing page headline',
      description: 'Headline says "Unlimted". Acceptance criteria: given the pricing page, when it loads, then the headline reads "Unlimited".',
      status: 'In Progress', statusCategory: 'indeterminate', priority: 'Low',
      assignee: 'Tom Becker', created: ago(1), updated: ago(0), lastActivityAt: ago(0),
      statusChangedAt: ago(1), labels: ['website'], components: ['Frontend'], commentCount: 5,
    }),
    issue({
      key: 'DEMO-9',
      summary: 'Intermittent failure in nightly invoice sync job',
      description: 'Roughly one night in five the sync skips a batch with no error logged.',
      status: 'To Do', statusCategory: 'new', priority: 'Medium',
      assignee: null, created: ago(15), updated: ago(12), lastActivityAt: ago(12),
      statusChangedAt: ago(15), dueDate: null, labels: ['billing', 'sync'], components: ['Backend'], commentCount: 1,
    }),
    issue({
      key: 'DEMO-10',
      summary: 'Customers cannot complete payment: gateway timeout at checkout',
      description: 'Several enterprise customers report payment timeouts during checkout this week.',
      status: 'To Do', statusCategory: 'new', priority: 'High',
      assignee: 'Alex Chen', created: ago(3), updated: ago(3), lastActivityAt: ago(3),
      statusChangedAt: ago(3), dueDate: null, labels: ['checkout', 'payments'],
      components: ['Payments'], commentCount: 2,
    }),
    issue({
      key: 'DEMO-11',
      summary: 'Refund flow returns success but no money is sent',
      description: 'Refund API returns 200 while the provider shows no payout. Acceptance criteria: given an approved refund, when it is submitted, then the provider records a payout.',
      status: 'To Do', statusCategory: 'new', priority: 'High',
      assignee: 'Priya Nair', created: ago(8), updated: ago(4), lastActivityAt: ago(4),
      statusChangedAt: ago(8), dueDate: null, labels: ['refunds'], components: ['Payments'], commentCount: 3,
      links: [
        { type: 'Blocks', direction: 'blocked-by', linkedKey: 'DEMO-1', linkedStatusCategory: 'indeterminate', linkedLastActivityAt: ago(19) },
      ],
    }),
    issue({
      key: 'DEMO-12',
      summary: 'Update onboarding email copy for new signup flow',
      description: 'Copy deck is in the shared drive. Acceptance criteria: given the new flow, when a user signs up, then they receive the updated email.',
      status: 'To Do', statusCategory: 'new', priority: 'Low',
      assignee: 'Maria Lopez', created: ago(45), updated: ago(40), lastActivityAt: ago(40),
      statusChangedAt: ago(45), labels: ['onboarding', 'email'], components: ['Growth'], commentCount: 4,
    }),
    issue({
      key: 'DEMO-13',
      summary: 'Migrate legacy reporting database to managed instance',
      description: 'Completed in October; kept in the seed to show closed issues are excluded from the queue.',
      status: 'Done', statusCategory: 'done', priority: 'High',
      assignee: 'Alex Chen', created: ago(60), updated: ago(30), lastActivityAt: ago(30),
      statusChangedAt: ago(30), labels: ['reporting'], components: ['Backend'], commentCount: 12,
    }),
    issue({
      key: 'DEMO-14',
      summary: 'Search indexing job silently stopped producing updates',
      description: 'Index freshness alert fired once and was auto-closed; job has not run since.',
      status: 'In Progress', statusCategory: 'indeterminate', priority: 'High',
      assignee: 'Tom Becker', created: ago(20), updated: ago(16), lastActivityAt: ago(16),
      statusChangedAt: ago(18), dueDate: null, labels: ['search', 'backend'],
      components: ['Search'], commentCount: 0,
      links: [
        { type: 'Blocks', direction: 'blocks', linkedKey: 'DEMO-6', linkedStatusCategory: 'new', linkedLastActivityAt: ago(24) },
      ],
    }),
  ];
}

module.exports = { DEMO_NOW, daysAgo, buildSeedIssues };
