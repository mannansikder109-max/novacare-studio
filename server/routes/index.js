'use strict';

/**
 * API router for NovaCare Studio, mounted at /api by server/index.js.
 */

const express = require('express');

const router = express.Router();

// GET /api/health - liveness/status probe.
router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'novacare-studio',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// Chat endpoints: POST /api/chat, GET /api/faq (must precede the 404 catch-all).
router.use(require('./chat'));

// JSON 404 for any unmatched API path.
router.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.baseUrl + req.path });
});

module.exports = router;

