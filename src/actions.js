'use strict';
/** Forge handler entry (manifest `handler: actions.<fn>` resolves to
 *  src/actions.js). Implementation lives in src/functions/actions.js. */
const impl = require('./functions/actions');

module.exports = {
  getTriageQueue: impl.getTriageQueue,
  explainIssueRisk: impl.explainIssueRisk,
  applyTriageSuggestion: impl.applyTriageSuggestion,
};
