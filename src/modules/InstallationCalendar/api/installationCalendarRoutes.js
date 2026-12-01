/**
 * [AI-CONTEXT]
 * Domain: Company installation calendar (read-only) for every signed-in agent.
 * Page: /installation-calendar. Data: GET /api/v1/installation-calendar?from=YYYY-MM-DD&to=YYYY-MM-DD
 * See installationCalendarRepo for the tables and joins.
 */
const express = require('express');
const path = require('path');
const pool = require('../../../core/database/pool');
const { requireAuth } = require('../../../core/middleware/auth');
const repo = require('../services/installationCalendarRepo');

const router = express.Router();

router.get('/installation-calendar', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '../../../../public/templates/installation_calendar.html'));
});

router.get('/api/v1/installation-calendar', requireAuth, async (req, res) => {
  let client = null;
  try {
    client = await pool.connect();
    const data = await repo.getCalendar(client, { from: req.query.from, to: req.query.to });
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, ...data });
  } catch (err) {
    console.error('[InstallationCalendar] request failed:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server error' });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
