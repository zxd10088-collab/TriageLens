'use strict';
/** Forge handler entry (manifest `handler: triggers.<fn>` resolves to
 *  src/triggers.js). Implementation lives in src/functions/triggers.js. */
const impl = require('./functions/triggers');

module.exports = { issueCreated: impl.issueCreated };
