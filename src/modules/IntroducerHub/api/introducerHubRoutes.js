/**
 * [AI-CONTEXT]
 * Domain: Introducer Hub routes (sales agent).
 * UI wording: "Introducer" and "Lead" only. Storage stays on referral/customer/invoice (see introducerHubRepo).
 * Writes never refuse content, with one exception: a Lead must have a contact no. (at least 9 digits).
 * Odd phone formats, missing names and duplicate phones are saved and returned as warnings.
 */
const express = require('express');
const path = require('path');
const pool = require('../../../core/database/pool');
const { requireAuth } = require('../../../core/middleware/auth');
const { resolveAuthenticatedUserRecord } = require('../../../core/auth/userIdentity');
const repo = require('../services/introducerHubRepo');

const router = express.Router();

// The one compulsory Lead field (requested by the business owner): the Lead's contact no.
const LEAD_PHONE_REQUIRED = 'Lead contact no. is required (at least 9 digits).';

async function withAgent(req, res, handler) {
  let client = null;
  try {
    client = await pool.connect();
    const user = await resolveAuthenticatedUserRecord(client, req);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    const agent = await repo.getAgentContext(client, user);
    return await handler(client, agent);
  } catch (err) {
    console.error('[IntroducerHub] request failed:', err);
    return res.status(500).json({ success: false, error: err.message || 'Server error' });
  } finally {
    if (client) client.release();
  }
}

async function inTransaction(client, agent, work) {
  await client.query('BEGIN');
  try {
    await repo.stampActor(client, agent);
    const result = await work();
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }
}

// ---------- page ----------

router.get('/introducer-hub', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '../../../../public/templates/introducer_hub.html'));
});

// ---------- reads ----------

router.get('/api/v1/introducer-hub/overview', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const [introducers, leads] = await Promise.all([
      repo.listMyIntroducers(client, agent),
      repo.listMyLeads(client, agent)
    ]);
    res.json({
      success: true,
      data: {
        agent: { bubbleId: agent.bubbleId, name: agent.name },
        introducers,
        leads,
        options: { statuses: repo.LEAD_STATUSES, projectTypes: repo.PROJECT_TYPES, commissionRate: repo.COMMISSION_RATE }
      }
    });
  })
);

router.get('/api/v1/introducer-hub/introducers/lookup', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const matches = await repo.lookupIntroducersByPhone(client, agent, req.query.phone);
    res.json({ success: true, data: matches });
  })
);

router.get('/api/v1/introducer-hub/leads/check-phone', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const matches = await repo.findLeadsByPhone(client, agent, req.query.phone, req.query.exclude || null);
    res.json({ success: true, data: matches });
  })
);

// ---------- introducers ----------

router.post('/api/v1/introducer-hub/introducers', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const body = req.body || {};
    const result = await inTransaction(client, agent, () => repo.createIntroducer(client, agent, body));
    res.json({ success: true, data: result.introducer, warnings: result.warnings });
  })
);

router.put('/api/v1/introducer-hub/introducers/:id', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const introducerId = String(req.params.id || '');
    const mine = await repo.isMyIntroducer(client, agent, introducerId);
    if (!mine) {
      return res.status(403).json({ success: false, error: 'This Introducer is not linked to you.' });
    }
    const result = await inTransaction(client, agent, () => repo.updateIntroducer(client, agent, introducerId, req.body || {}));
    if (!result.introducer) {
      return res.status(404).json({ success: false, error: 'Introducer not found.' });
    }
    res.json({ success: true, data: result.introducer, warnings: result.warnings });
  })
);

/** Soft delete: records are kept and marked deleted (see repo.removeIntroducer). */
router.delete('/api/v1/introducer-hub/introducers/:id', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const introducerId = String(req.params.id || '');
    const mine = await repo.isMyIntroducer(client, agent, introducerId);
    if (!mine) {
      return res.status(403).json({ success: false, error: 'This Introducer is not linked to you.' });
    }
    const result = await inTransaction(client, agent, () => repo.removeIntroducer(client, agent, introducerId));
    if (!result.introducerFound) {
      return res.status(404).json({ success: false, error: 'Introducer not found.' });
    }
    res.json({
      success: true,
      data: { introducerId, leadsRemoved: result.leadsRemoved, leadProfilesRemoved: result.leadProfilesRemoved, othersActive: result.othersActive },
      warnings: result.warnings
    });
  })
);

// ---------- leads ----------

/**
 * Body: { introducerId } or { introducer: {name, phone, ...} } plus lead fields
 * { name, phone, relationship, projectType, state, city, address, area, remark }.
 */
router.post('/api/v1/introducer-hub/leads', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const body = req.body || {};
    if (!repo.hasLeadPhone(body.phone)) {
      return res.status(400).json({ success: false, error: LEAD_PHONE_REQUIRED });
    }
    const warnings = [];
    const duplicates = await repo.findLeadsByPhone(client, agent, body.phone);
    if (duplicates.length) {
      warnings.push(`This phone was already introduced ${duplicates.length} time(s). Saved anyway; marked as possible duplicate.`);
    }

    const result = await inTransaction(client, agent, async () => {
      let introducerId = String(body.introducerId || '').trim();
      if (introducerId) {
        const exists = await client.query('SELECT 1 FROM customer WHERE customer_id = $1 LIMIT 1', [introducerId]);
        if (!exists.rows.length) introducerId = '';
        if (!introducerId) warnings.push('Selected Introducer was not found; a new Introducer was created from the details given.');
      }
      if (!introducerId) {
        const created = await repo.createIntroducer(client, agent, body.introducer || {});
        warnings.push(...created.warnings);
        introducerId = created.introducer.id;
      }
      const lead = await repo.createLead(client, agent, introducerId, body);
      warnings.push(...lead.warnings);
      return { ...lead, introducerId };
    });

    res.json({ success: true, data: { leadId: result.leadId, introducerId: result.introducerId, duplicates }, warnings });
  })
);

router.put('/api/v1/introducer-hub/leads/:id', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const lead = await repo.getMyLead(client, agent, String(req.params.id || ''));
    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead not found or not assigned to you.' });
    }
    const body = req.body || {};
    if (body.phone !== undefined && !repo.hasLeadPhone(body.phone)) {
      return res.status(400).json({ success: false, error: LEAD_PHONE_REQUIRED });
    }
    const warnings = [];
    if (body.phone !== undefined) {
      const duplicates = await repo.findLeadsByPhone(client, agent, body.phone, lead.bubble_id);
      if (duplicates.length) warnings.push(`This phone is also on ${duplicates.length} other lead(s). Saved anyway.`);
    }
    const result = await inTransaction(client, agent, () => repo.updateLead(client, agent, lead, body));
    warnings.push(...result.warnings);
    res.json({ success: true, data: { leadId: lead.bubble_id, updated: result.updated }, warnings });
  })
);

router.put('/api/v1/introducer-hub/leads/:id/status', requireAuth, (req, res) =>
  withAgent(req, res, async (client, agent) => {
    const lead = await repo.getMyLead(client, agent, String(req.params.id || ''));
    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead not found or not assigned to you.' });
    }
    const result = await inTransaction(client, agent, () => repo.updateLeadStatus(client, lead, req.body || {}));
    res.json({ success: true, data: { leadId: lead.bubble_id, status: result.updated?.status || lead.status }, warnings: result.warnings });
  })
);

module.exports = router;
