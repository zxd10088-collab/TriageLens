'use strict';

/**
 * Forge function entry points. manifest.yml `function` handlers point at
 * the exports below (<file>.<export>):
 *   index.handler                 -> UI Kit resolver definitions
 *   actions.getTriageQueue        -> action / MCP tool
 *   actions.explainIssueRisk      -> action / MCP tool
 *   actions.applyTriageSuggestion -> action / MCP tool
 *   triggers.issueCreated         -> avi:jira:created:issue trigger
 * This file re-exports the resolver handler so `index.handler` exists
 * when the Forge runtime loads it; locally it is a plain object.
 */

const { createHandler } = require('./functions/resolvers');
const actions = require('./functions/actions');
const triggers = require('./functions/triggers');

let handler;
try {
  handler = createHandler();
} catch {
  handler = null;
}

module.exports = { handler, actions, triggers };
