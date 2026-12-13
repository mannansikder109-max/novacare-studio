'use strict';

/**
 * NovaCare Studio server entry point.
 * Mounts the API router from server/routes/ at /api and serves
 * static assets from public/ (Express + vanilla JS frontend).
 */

const path = require('path');
const express = require('express');

const apiRouter = require('./routes');

const app = express();

// Port: PORT env var > npm package config (package.json) > conventional default.
const PORT =
  Number(process.env.PORT) ||
  Number(process.env.npm_package_config_port) ||
  3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// API routes, mounted from server/routes/.
app.use('/api', apiRouter);

// Static frontend assets.
app.use(express.static(PUBLIC_DIR));

// JSON 404 for any remaining unmatched path (uniform JSON error shape).
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.originalUrl });
});

// Final error handler - always JSON, never a stack trace.
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err.status === 400 || err.statusCode === 400)) {
    return res.status(400).json({ error: 'Invalid JSON in request body' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

// Listen only when run directly (node server/index.js), so requiring
// the app in tests does not open a port.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log('NovaCare Studio listening on http://localhost:' + PORT);
  });
}

module.exports = app;

