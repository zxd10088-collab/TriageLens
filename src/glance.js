'use strict';
/** Forge handler entry (manifest `handler: glance.<fn>` resolves to
 *  src/glance.js). Implementation lives in src/functions/glance.js. */
const impl = require('./functions/glance');

module.exports = { dynamicProperties: impl.dynamicProperties };
