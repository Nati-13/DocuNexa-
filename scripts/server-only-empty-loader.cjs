'use strict';

// This file is preloaded with Node's --require in the isolated test process.
// The production application keeps Next.js's real server-only marker; this
// neutral substitute is limited to the dedicated synthetic-credential runner.
const Module = require('node:module');

const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function resolveFilename(request, parent, isMain, options) {
  if (request === 'server-only') return __filename;
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

module.exports = {};
