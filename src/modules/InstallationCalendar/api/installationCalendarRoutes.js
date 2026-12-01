/**
 * [AI-CONTEXT]
 * Domain: Company installation calendar (read-only) for every signed-in agent.
 * Page: /installation-calendar. Data: GET /api/v1/installation-calendar?from=YYYY-MM-DD&to=YYYY-MM-DD
 * See installationCalendarRepo for the tables and joins.
 * Database: NUrul_DB via the NURUL_DB connection string (see core/database/nurulPool).
 */
const express = require('express');
const path = require('path');
const mainPool = require('../../../core/database/pool');
const nurulPool = require('../../../core/database/nurulPool');
const { requireAuth } = require('../../../core/middleware/auth');
const repo = require('../services/installationCalendarRepo');

const router = express.Router();

router.get('/installation-calendar', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '../../../../public/templates/installation_calendar.html'));
});

router.get('/api/v1/installation-calendar', requireAuth, async (req, res) => {
  let client = null;
  try {
    // The schedule lives in NUrul_DB (NURUL_DB). Without it, read the main database and say so.
    client = await (nurulPool || mainPool).connect();
    const data = await repo.getCalendar(client, { from: req.query.from, to: req.query.to });
    if (!nurulPool) {
      data.warnings = ['NURUL_DB is not set in Railway, so the schedule database is not connected', ...(data.warnings || [])];
    }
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
