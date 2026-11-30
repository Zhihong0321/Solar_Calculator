/**
 * [AI-CONTEXT]
 * Domain: Introducer Hub (sales-agent view of the referral program)
 * Primary Responsibility: Read and write Introducers and their Leads on the EXISTING tables
 *   - Introducer = customer row (customer_id 'ref_…', remark 'REFERRAL_ACCOUNT')
 *   - Lead       = referral row ('reflead_…') + lead profile customer row ('cust_…', created_by = introducer id)
 *   - Deal       = invoice row whose linked_referral = referral.bubble_id
 * Data contract: see REFERRER_IMPLEMENTATION.md. No schema changes. Records are written in the same
 * shape the Referral Portal writes them in prod, so both systems read the same rows.
 * Stability:
 *   - Never set referral.assigned_agent here. The Portal only writes linked_agent, and readers use
 *     COALESCE(assigned_agent, linked_agent), so a stale assigned_agent would hide a Portal reassignment.
 *   - customer.bank_name holds the ACCOUNT HOLDER name (matches the Portal). The bank itself lives in notes.bankName.
 *   - Never read the `agent` table.
 */
const crypto = require('crypto');
const referralRepo = require('../../Referral/services/referralRepo');

const LEAD_STATUSES = ['Pending', 'Contacted', 'Successful', 'Declined'];
const PROJECT_TYPES = ['RESIDENTIAL (2%)', 'SHOP-LOT (2%)', 'FACTORY (1%)', 'OTHERS'];
const COMMISSION_RATE = 0.02;
const INTRODUCER_CHANNEL = 'sales_agent';

// ---------- small helpers (all crash-proof) ----------

function text(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function clip(value, max) {
  const t = text(value);
  return max && t.length > max ? t.slice(0, max) : t;
}

function orNull(value) {
  const t = text(value);
  return t ? t : null;
}

function newId(prefix) {
  return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

function digitsOnly(value) {
  return text(value).replace(/\D/g, '');
}

function last9(value) {
  const d = digitsOnly(value);
  return d.length >= 9 ? d.slice(-9) : '';
}

/** Lead contact no. is the one compulsory Lead field: at least 9 digits. */
function hasLeadPhone(value) {
  return digitsOnly(value).length >= 9;
}

/** Local Malaysian format 0XXXXXXXXX. Unusual input is kept, and flagged. */
function toLocalPhone(value) {
  const raw = text(value);
  let d = digitsOnly(raw);
  if (d.startsWith('60')) d = `0${d.slice(2)}`;
  else if (d && !d.startsWith('0') && (d.length === 9 || d.length === 10)) d = `0${d}`;
  const usual = /^0\d{9,10}$/.test(d);
  return { value: usual ? d : (d || raw), usual };
}

/** WhatsApp/login format 60XXXXXXXXX, as the Portal stores introducer phones. */
function toIntlPhone(value) {
  const local = toLocalPhone(value);
  if (local.usual) return { value: `60${local.value.slice(1)}`, usual: true };
  return local;
}

function parseNotes(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function toNumber(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function normalizeStatus(value) {
  const t = text(value).toLowerCase();
  return LEAD_STATUSES.find((s) => s.toLowerCase() === t) || null;
}

function normalizeProjectType(value) {
  const t = text(value);
  if (!t) return null;
  return PROJECT_TYPES.find((p) => p.toLowerCase() === t.toLowerCase()) || clip(t, 100);
}

/** Field present in the request body (undefined = leave unchanged, '' = clear). */
function has(data, key) {
  return data && Object.prototype.hasOwnProperty.call(data, key) && data[key] !== undefined;
}

// ---------- identity / audit ----------

async function getAgentContext(client, user) {
  const key = text(user?.bubble_id) || text(user?.user_id);
  const identifiers = key ? await referralRepo.resolveAgentIdentifiers(client, key) : [];
  let name = '';
  try {
    const res = await client.query(
      `SELECT name FROM "user" WHERE bubble_id = $1 OR id::text = $2 LIMIT 1`,
      [text(user?.bubble_id) || null, text(user?.user_id) || null]
    );
    name = text(res.rows[0]?.name);
  } catch (err) {
    console.warn('[IntroducerHub] agent name lookup failed:', err.message);
  }
  return {
    bubbleId: text(user?.bubble_id) || key,
    identifiers: identifiers.length ? identifiers : (key ? [key] : []),
    name
  };
}

/** Lets the referral audit trigger and customer name-log trigger name the agent. Never blocks a write. */
async function stampActor(client, agent) {
  try {
    await client.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.user_name', $2, true)`,
      [text(agent?.bubbleId), text(agent?.name)]
    );
  } catch (err) {
    console.warn('[IntroducerHub] could not stamp actor:', err.message);
  }
}

// ---------- shaping ----------

function shapePayout(row) {
  const notes = parseNotes(row?.notes);
  const accountNumber = text(row?.bank_account) || text(notes.bankAccount);
  const accountHolder = text(row?.bank_name) || text(notes.bankerName);
  const bank = text(notes.bankName);
  const icNumber = text(row?.ic_number) || text(notes.icNumber);
  const tin = text(row?.tin) || text(notes.tin);
  const missing = [];
  if (!bank) missing.push('bank');
  if (!accountHolder) missing.push('account holder');
  if (!accountNumber) missing.push('account number');
  return { bank, accountHolder, accountNumber, icNumber, tin, missing };
}

function shapeIntroducer(row, agentBubbleId) {
  const notes = parseNotes(row?.notes);
  const name = text(row?.name);
  return {
    id: text(row?.customer_id),
    name,
    nameIsPlaceholder: !name || name.toLowerCase() === 'referral',
    phone: text(row?.phone),
    email: text(row?.email),
    address: text(row?.address) || text(notes.address),
    signupChannel: text(notes.source) || text(row?.created_by),
    addedByMe: text(notes.agentId) !== '' && text(notes.agentId) === text(agentBubbleId),
    removed: Boolean(text(notes.deletedAt)),
    createdAt: row?.created_at || null,
    payout: shapePayout(row),
    stats: {
      leads: parseInt(row?.my_leads || 0, 10) || 0,
      successful: parseInt(row?.my_successful || 0, 10) || 0,
      commission: toNumber(row?.my_commission),
      deals: parseInt(row?.my_deals || 0, 10) || 0
    }
  };
}

function shapePossibleInvoices(value) {
  let list = value;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (_) { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      invoiceBubbleId: text(item.bubbleId),
      invoiceNumber: text(item.invoiceNumber),
      matchType: text(item.matchType)
    }))
    .filter((item) => item.invoiceBubbleId || item.invoiceNumber);
}

function shapeLead(row) {
  const leadNotes = parseNotes(row?.lead_profile_notes);
  // The customer on the quotation is the most current record of this lead; the Portal lead profile comes next.
  const state = text(row?.quote_customer_state) || text(row?.lead_profile_state) || text(leadNotes.leadState) || text(row?.lead_state);
  const city = text(row?.quote_customer_city) || text(row?.lead_profile_city) || text(leadNotes.leadCity) || text(row?.lead_city);
  const address = text(row?.quote_customer_address) || text(row?.lead_profile_address) || text(leadNotes.leadAddress) || text(row?.lead_address);
  const customerRecords = [];
  if (text(row?.quote_customer_id)) customerRecords.push('quotation');
  if (text(row?.lead_profile_id)) customerRecords.push('lead profile');
  const linkedInvoice = text(row?.linked_invoice);
  const deal = text(row?.deal_invoice_id)
    ? {
        invoiceBubbleId: text(row.deal_invoice_id),
        invoiceNumber: text(row.deal_invoice_number),
        totalAmount: toNumber(row.deal_total_amount),
        status: text(row.deal_status),
        createdAt: row.deal_created_at || null
      }
    : null;
  return {
    id: text(row?.bubble_id),
    name: text(row?.name),
    phone: text(row?.mobile_number),
    relationship: text(row?.relationship) || text(leadNotes.relationship),
    projectType: text(row?.project_type) || text(leadNotes.projectType),
    status: text(row?.status) || 'Pending',
    state,
    city,
    address,
    area: text(leadNotes.area),
    remark: text(leadNotes.remark),
    email: text(row?.quote_customer_email) || text(row?.lead_profile_email),
    postcode: text(row?.quote_customer_postcode) || text(row?.lead_profile_postcode),
    icNumber: text(row?.quote_customer_ic) || text(row?.lead_profile_ic),
    customerRecords,
    quoteCustomerName: text(row?.quote_customer_name),
    introducerId: text(row?.linked_customer_profile),
    introducerName: text(row?.introducer_name),
    introducerPhone: text(row?.introducer_phone),
    leadProfileId: linkedInvoice.startsWith('cust_') ? linkedInvoice : '',
    dealValue: toNumber(row?.deal_value),
    commission: toNumber(row?.commission_earned),
    deal,
    possibleInvoices: deal ? [] : shapePossibleInvoices(row?.possible_linked_invoices),
    createdAt: row?.created_at || null,
    updatedAt: row?.updated_at || null
  };
}

// ---------- reads ----------

const ASSIGNMENT_EXPR = `COALESCE(NULLIF(r.assigned_agent, ''), r.linked_agent)`;

async function listMyLeads(client, agent) {
  const result = await client.query(
    `SELECT r.bubble_id, r.name, r.mobile_number, r.relationship, r.project_type, r.status,
            r.lead_state, r.lead_city, r.lead_address, r.linked_customer_profile, r.linked_invoice,
            r.deal_value, r.commission_earned, r.possible_linked_invoices, r.created_at, r.updated_at,
            intro.name  AS introducer_name,
            intro.phone AS introducer_phone,
            lp.customer_id AS lead_profile_id,
            lp.state    AS lead_profile_state,
            lp.city     AS lead_profile_city,
            lp.address  AS lead_profile_address,
            lp.email    AS lead_profile_email,
            lp.postcode AS lead_profile_postcode,
            lp.ic_number AS lead_profile_ic,
            lp.notes    AS lead_profile_notes,
            deal.bubble_id      AS deal_invoice_id,
            deal.invoice_number AS deal_invoice_number,
            deal.total_amount   AS deal_total_amount,
            deal.status         AS deal_status,
            deal.created_at     AS deal_created_at,
            qc.customer_id AS quote_customer_id,
            qc.name        AS quote_customer_name,
            qc.phone       AS quote_customer_phone,
            qc.email       AS quote_customer_email,
            qc.address     AS quote_customer_address,
            qc.city        AS quote_customer_city,
            qc.state       AS quote_customer_state,
            qc.postcode    AS quote_customer_postcode,
            qc.ic_number   AS quote_customer_ic
     FROM referral r
     LEFT JOIN customer intro ON intro.customer_id = r.linked_customer_profile
     LEFT JOIN customer lp
       ON r.linked_invoice LIKE 'cust\\_%'
      AND lp.customer_id = r.linked_invoice
      AND lp.created_by = r.linked_customer_profile
     LEFT JOIN LATERAL (
       SELECT i.bubble_id, i.invoice_number, i.total_amount, i.status, i.created_at, i.linked_customer
       FROM invoice i
       WHERE (i.linked_referral = r.bubble_id OR i.bubble_id = r.linked_invoice)
         AND COALESCE(i.is_deleted, false) = false
         AND COALESCE(i.status, '') <> 'deleted'
       ORDER BY i.created_at DESC NULLS LAST
       LIMIT 1
     ) deal ON TRUE
     LEFT JOIN customer qc ON qc.customer_id = deal.linked_customer
     WHERE r.deleted_at IS NULL
       AND ${ASSIGNMENT_EXPR} = ANY($1::text[])
     ORDER BY r.created_at DESC NULLS LAST`,
    [agent.identifiers]
  );
  return result.rows.map(shapeLead);
}

function addedByMeMarker(agent) {
  return `"agentId":${JSON.stringify(text(agent?.bubbleId))}`;
}

async function listMyIntroducers(client, agent) {
  const result = await client.query(
    `WITH my_refs AS (
       SELECT r.bubble_id, r.linked_customer_profile, r.status, r.commission_earned, r.linked_invoice
       FROM referral r
       WHERE r.deleted_at IS NULL AND ${ASSIGNMENT_EXPR} = ANY($1::text[])
     ),
     mine AS (
       SELECT DISTINCT linked_customer_profile AS customer_id FROM my_refs
       UNION
       SELECT c.customer_id FROM customer c
       WHERE c.customer_id LIKE 'ref\\_%'
         AND c.created_by = $3
         AND position($2 in COALESCE(c.notes, '')) > 0
         AND position('"deletedAt"' in COALESCE(c.notes, '')) = 0
     )
     SELECT c.customer_id, c.name, c.phone, c.email, c.address, c.ic_number, c.tin,
            c.bank_name, c.bank_account, c.notes, c.created_by, c.created_at,
            (SELECT COUNT(*) FROM my_refs m WHERE m.linked_customer_profile = c.customer_id) AS my_leads,
            (SELECT COUNT(*) FROM my_refs m WHERE m.linked_customer_profile = c.customer_id AND m.status = 'Successful') AS my_successful,
            (SELECT COALESCE(SUM(m.commission_earned), 0) FROM my_refs m WHERE m.linked_customer_profile = c.customer_id AND m.status = 'Successful') AS my_commission,
            (SELECT COUNT(*) FROM my_refs m WHERE m.linked_customer_profile = c.customer_id
                AND EXISTS (SELECT 1 FROM invoice i WHERE (i.linked_referral = m.bubble_id OR i.bubble_id = m.linked_invoice)
                              AND COALESCE(i.is_deleted, false) = false)) AS my_deals
     FROM customer c
     JOIN mine ON mine.customer_id = c.customer_id
     ORDER BY c.created_at DESC NULLS LAST`,
    [agent.identifiers, addedByMeMarker(agent), INTRODUCER_CHANNEL]
  );
  return result.rows.map((row) => shapeIntroducer(row, agent.bubbleId));
}

async function isMyIntroducer(client, agent, introducerId) {
  const result = await client.query(
    `SELECT 1
     FROM customer c
     WHERE c.customer_id = $1
       AND (
         EXISTS (SELECT 1 FROM referral r
                 WHERE r.deleted_at IS NULL
                   AND r.linked_customer_profile = c.customer_id
                   AND ${ASSIGNMENT_EXPR} = ANY($2::text[]))
         OR (c.customer_id LIKE 'ref\\_%' AND c.created_by = $4 AND position($3 in COALESCE(c.notes, '')) > 0)
       )
     LIMIT 1`,
    [introducerId, agent.identifiers, addedByMeMarker(agent), INTRODUCER_CHANNEL]
  );
  return result.rows.length > 0;
}

/** Find existing Introducers by phone before creating a new one (no payout data returned). */
async function lookupIntroducersByPhone(client, agent, phone) {
  const key = last9(phone);
  if (!key) return [];
  const result = await client.query(
    `SELECT c.customer_id, c.name, c.phone, c.created_at
     FROM customer c
     WHERE right(regexp_replace(COALESCE(c.phone, ''), '\\D', '', 'g'), 9) = $1
       AND position('"deletedAt"' in COALESCE(c.notes, '')) = 0
       AND (c.customer_id LIKE 'ref\\_%'
            OR EXISTS (SELECT 1 FROM referral r WHERE r.linked_customer_profile = c.customer_id AND r.deleted_at IS NULL))
     ORDER BY c.created_at DESC NULLS LAST
     LIMIT 10`,
    [key]
  );
  const out = [];
  for (const row of result.rows) {
    let mine = false;
    try {
      mine = await isMyIntroducer(client, agent, row.customer_id);
    } catch (_) { mine = false; }
    out.push({
      id: text(row.customer_id),
      name: text(row.name),
      nameIsPlaceholder: !text(row.name) || text(row.name).toLowerCase() === 'referral',
      phone: text(row.phone),
      isMine: mine
    });
  }
  return out;
}

/** Existing Leads with the same phone. Used to LABEL a possible duplicate, never to refuse a save. */
async function findLeadsByPhone(client, agent, phone, excludeLeadId = null) {
  const key = last9(phone);
  if (!key) return [];
  const result = await client.query(
    `SELECT r.bubble_id, r.name, r.status, r.created_at,
            intro.name AS introducer_name,
            (${ASSIGNMENT_EXPR} = ANY($2::text[])) AS is_mine
     FROM referral r
     LEFT JOIN customer intro ON intro.customer_id = r.linked_customer_profile
     WHERE r.deleted_at IS NULL
       AND right(regexp_replace(COALESCE(r.mobile_number, ''), '\\D', '', 'g'), 9) = $1
       AND ($3::text IS NULL OR r.bubble_id <> $3)
     ORDER BY r.created_at DESC NULLS LAST
     LIMIT 10`,
    [key, agent.identifiers, excludeLeadId]
  );
  return result.rows.map((row) => ({
    id: text(row.bubble_id),
    name: text(row.name),
    status: text(row.status),
    createdAt: row.created_at || null,
    introducerName: row.is_mine ? text(row.introducer_name) : '',
    isMine: Boolean(row.is_mine)
  }));
}

async function getMyLead(client, agent, leadId) {
  const result = await client.query(
    `SELECT r.*
     FROM referral r
     WHERE r.bubble_id = $1 AND r.deleted_at IS NULL
       AND ${ASSIGNMENT_EXPR} = ANY($2::text[])
     LIMIT 1`,
    [leadId, agent.identifiers]
  );
  return result.rows[0] || null;
}

// ---------- writes (caller owns the transaction) ----------

function buildPayoutNotes(notes, data) {
  const next = { ...notes };
  const map = [
    ['bank', 'bankName'],
    ['accountHolder', 'bankerName'],
    ['accountNumber', 'bankAccount'],
    ['icNumber', 'icNumber'],
    ['tin', 'tin'],
    ['address', 'address']
  ];
  map.forEach(([field, key]) => {
    if (has(data, field)) {
      const value = text(data[field]);
      if (value) next[key] = value;
      else delete next[key];
    }
  });
  return next;
}

async function createIntroducer(client, agent, data) {
  const warnings = [];
  const phone = toIntlPhone(data?.phone);
  if (!phone.usual) warnings.push('Introducer phone format looks unusual; saved as typed.');
  const name = text(data?.name) || 'Referral'; // Portal placeholder until a real name is known
  if (!text(data?.name)) warnings.push('Introducer name missing; saved as placeholder.');

  const now = new Date().toISOString();
  const notes = buildPayoutNotes({
    kind: 'referral_account',
    source: INTRODUCER_CHANNEL,
    agentId: text(agent.bubbleId),
    agentName: text(agent.name),
    canonicalPhone: phone.usual ? phone.value : '',
    createdAt: now,
    updatedAt: now
  }, data || {});

  const customerId = newId('ref_');
  const result = await client.query(
    `INSERT INTO customer
       (customer_id, name, phone, email, address, ic_number, tin, bank_name, bank_account,
        created_by, updated_by, lead_source, remark, notes, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'other', 'REFERRAL_ACCOUNT', $12, NOW(), NOW())
     RETURNING customer_id, name, phone, email, address, ic_number, tin, bank_name, bank_account, notes, created_by, created_at`,
    [
      customerId,
      name,
      orNull(phone.value),
      orNull(data?.email),
      orNull(data?.address),
      orNull(data?.icNumber),
      orNull(data?.tin),
      orNull(data?.accountHolder),
      orNull(data?.accountNumber),
      INTRODUCER_CHANNEL,
      orNull(agent.bubbleId),
      JSON.stringify(notes)
    ]
  );
  return { introducer: shapeIntroducer(result.rows[0], agent.bubbleId), warnings };
}

async function updateIntroducer(client, agent, introducerId, data) {
  const warnings = [];
  const current = await client.query(
    `SELECT customer_id, name, phone, notes FROM customer WHERE customer_id = $1 LIMIT 1`,
    [introducerId]
  );
  if (!current.rows.length) return { introducer: null, warnings: ['Introducer not found.'] };

  const sets = [];
  const params = [];
  const push = (column, value) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  if (has(data, 'name')) {
    const name = text(data.name);
    if (name) push('name', clip(name, 500));
    else warnings.push('Name left unchanged (empty).');
  }
  let canonicalPhone = null;
  if (has(data, 'phone')) {
    const phone = toIntlPhone(data.phone);
    if (!phone.usual) warnings.push('Introducer phone format looks unusual; saved as typed.');
    push('phone', orNull(phone.value));
    canonicalPhone = phone.usual ? phone.value : '';
  }
  if (has(data, 'email')) push('email', orNull(data.email));
  if (has(data, 'address')) push('address', orNull(data.address));
  if (has(data, 'icNumber')) push('ic_number', orNull(data.icNumber));
  if (has(data, 'tin')) push('tin', orNull(data.tin));
  if (has(data, 'accountHolder')) push('bank_name', orNull(data.accountHolder));
  if (has(data, 'accountNumber')) push('bank_account', orNull(data.accountNumber));

  const notes = buildPayoutNotes(parseNotes(current.rows[0].notes), data || {});
  if (canonicalPhone !== null) notes.canonicalPhone = canonicalPhone;
  notes.updatedAt = new Date().toISOString();
  notes.lastEditedByAgent = text(agent.bubbleId);
  push('notes', JSON.stringify(notes));
  push('updated_by', orNull(agent.bubbleId));
  sets.push('updated_at = NOW()');

  params.push(introducerId);
  const result = await client.query(
    `UPDATE customer SET ${sets.join(', ')}
     WHERE customer_id = $${params.length}
     RETURNING customer_id, name, phone, email, address, ic_number, tin, bank_name, bank_account, notes, created_by, created_at`,
    params
  );
  return { introducer: result.rows[0] ? shapeIntroducer(result.rows[0], agent.bubbleId) : null, warnings };
}

async function createLead(client, agent, introducerId, data) {
  const warnings = [];
  const phone = toLocalPhone(data?.phone);
  if (!phone.usual) warnings.push('Lead phone format looks unusual; saved as typed.');
  const name = clip(data?.name, 255) || clip(phone.value ? `Lead ${phone.value}` : 'Unnamed lead', 255);
  if (!text(data?.name)) warnings.push('Lead name missing; saved with a placeholder name.');
  const relationship = clip(data?.relationship, 100);
  const projectType = normalizeProjectType(data?.projectType);
  const state = text(data?.state);
  const city = text(data?.city);
  const address = text(data?.address);
  const now = new Date().toISOString();

  const leadProfileId = newId('cust_');
  const leadNotes = {
    relationship,
    projectType: projectType || '',
    leadState: state,
    leadCity: city,
    leadAddress: address,
    area: text(data?.area),
    remark: text(data?.remark),
    linkedReferrer: introducerId,
    preferredAgentId: text(agent.bubbleId),
    syncedFromReferralPortal: false,
    createdAt: now,
    createdBy: INTRODUCER_CHANNEL,
    agentId: text(agent.bubbleId)
  };

  await client.query(
    `INSERT INTO customer
       (customer_id, name, phone, address, city, state, created_by, updated_by,
        lead_source, remark, notes, email, postcode, ic_number, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'referral', $9, $10, $11, $12, $13, NOW(), NOW())`,
    [
      leadProfileId,
      name,
      orNull(phone.value),
      orNull(address),
      orNull(city),
      orNull(state),
      introducerId,
      orNull(agent.bubbleId),
      orNull(relationship),
      JSON.stringify(leadNotes),
      orNull(data?.email),
      orNull(data?.postcode),
      orNull(data?.icNumber)
    ]
  );

  const leadId = newId('reflead_');
  await client.query(
    `INSERT INTO referral
       (bubble_id, linked_customer_profile, name, relationship, mobile_number, status,
        linked_agent, linked_invoice, project_type, lead_state, lead_city, lead_address,
        created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'Pending', $6, $7, $8, $9, $10, $11, NOW(), NOW())`,
    [
      leadId,
      introducerId,
      name,
      orNull(relationship),
      orNull(clip(phone.value, 20)),
      clip(agent.bubbleId, 50) || null,
      leadProfileId,
      projectType,
      orNull(state),
      orNull(city),
      orNull(address)
    ]
  );
  return { leadId, leadProfileId, warnings };
}

async function updateLead(client, agent, lead, data) {
  const warnings = [];
  const sets = [];
  const params = [];
  const push = (column, value) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  let newPhone = null;
  if (has(data, 'name')) {
    const name = clip(data.name, 255);
    if (name) push('name', name);
    else warnings.push('Lead name left unchanged (empty).');
  }
  if (has(data, 'phone')) {
    const phone = toLocalPhone(data.phone);
    if (!phone.usual) warnings.push('Lead phone format looks unusual; saved as typed.');
    newPhone = phone.value;
    push('mobile_number', orNull(clip(phone.value, 20)));
  }
  if (has(data, 'relationship')) push('relationship', orNull(clip(data.relationship, 100)));
  if (has(data, 'projectType')) push('project_type', normalizeProjectType(data.projectType));
  if (has(data, 'state')) push('lead_state', orNull(data.state));
  if (has(data, 'city')) push('lead_city', orNull(data.city));
  if (has(data, 'address')) push('lead_address', orNull(data.address));

  if (sets.length) {
    sets.push('updated_at = NOW()');
    params.push(lead.bubble_id);
    await client.query(
      `UPDATE referral SET ${sets.join(', ')} WHERE bubble_id = $${params.length} AND deleted_at IS NULL`,
      params
    );
  }

  // The lead's customer details live on up to two customer rows: the Portal lead profile, and the
  // customer created for its quotation. Both are kept in step with what the agent edits here.
  const customerSets = (push2) => {
    if (has(data, 'name') && text(data.name)) push2('name', clip(data.name, 500));
    if (newPhone !== null) push2('phone', orNull(newPhone));
    if (has(data, 'email')) push2('email', orNull(data.email));
    if (has(data, 'address')) push2('address', orNull(data.address));
    if (has(data, 'city')) push2('city', orNull(data.city));
    if (has(data, 'state')) push2('state', orNull(data.state));
    if (has(data, 'postcode')) push2('postcode', orNull(data.postcode));
    if (has(data, 'icNumber')) push2('ic_number', orNull(data.icNumber));
  };
  const updated = { leadProfile: false, quotationCustomer: false };

  const profileId = await findLeadProfileId(client, lead);
  if (profileId) {
    const profileRes = await client.query(`SELECT notes FROM customer WHERE customer_id = $1 LIMIT 1`, [profileId]);
    const notes = parseNotes(profileRes.rows[0]?.notes);
    const pSets = [];
    const pParams = [];
    const pPush = (column, value) => {
      pParams.push(value);
      pSets.push(`${column} = $${pParams.length}`);
    };
    customerSets(pPush);
    if (has(data, 'state')) notes.leadState = text(data.state);
    if (has(data, 'city')) notes.leadCity = text(data.city);
    if (has(data, 'address')) notes.leadAddress = text(data.address);
    if (has(data, 'relationship')) { pPush('remark', orNull(data.relationship)); notes.relationship = text(data.relationship); }
    if (has(data, 'projectType')) notes.projectType = normalizeProjectType(data.projectType) || '';
    if (has(data, 'area')) notes.area = text(data.area);
    if (has(data, 'remark')) notes.remark = text(data.remark);
    notes.updatedAt = new Date().toISOString();
    notes.lastEditedByAgent = text(agent.bubbleId);
    pPush('notes', JSON.stringify(notes));
    pPush('updated_by', orNull(agent.bubbleId));
    pSets.push('updated_at = NOW()');
    pParams.push(profileId);
    await client.query(`UPDATE customer SET ${pSets.join(', ')} WHERE customer_id = $${pParams.length}`, pParams);
    updated.leadProfile = true;
  } else if (has(data, 'area') || has(data, 'remark')) {
    warnings.push('No lead profile was found for this lead, so area and remark were not saved.');
  }

  const quoteCustomerId = await findQuotationCustomerId(client, lead);
  if (quoteCustomerId && quoteCustomerId !== profileId) {
    const qSets = [];
    const qParams = [];
    const qPush = (column, value) => {
      qParams.push(value);
      qSets.push(`${column} = $${qParams.length}`);
    };
    customerSets(qPush);
    if (qSets.length) {
      qPush('updated_by', orNull(agent.bubbleId));
      qSets.push('updated_at = NOW()');
      qParams.push(quoteCustomerId);
      await client.query(`UPDATE customer SET ${qSets.join(', ')} WHERE customer_id = $${qParams.length}`, qParams);
      updated.quotationCustomer = true;
    }
  }

  return { warnings, updated };
}

/** Portal lead profile: linked by referral.linked_invoice, or (after a quotation) by introducer + phone. */
async function findLeadProfileId(client, lead) {
  const linked = text(lead?.linked_invoice);
  const introducerId = text(lead?.linked_customer_profile);
  if (linked.startsWith('cust_')) {
    const res = await client.query(
      `SELECT customer_id FROM customer WHERE customer_id = $1 AND created_by = $2 LIMIT 1`,
      [linked, introducerId]
    );
    if (res.rows.length) return text(res.rows[0].customer_id);
  }
  const key = last9(lead?.mobile_number);
  if (!key || !introducerId) return '';
  const res = await client.query(
    `SELECT customer_id FROM customer
     WHERE created_by = $1
       AND right(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = $2
     ORDER BY created_at DESC NULLS LAST
     LIMIT 1`,
    [introducerId, key]
  );
  return text(res.rows[0]?.customer_id);
}

/** Customer on the lead's latest live quotation, if any. */
async function findQuotationCustomerId(client, lead) {
  const res = await client.query(
    `SELECT i.linked_customer
     FROM invoice i
     WHERE (i.linked_referral = $1 OR i.bubble_id = $2)
       AND COALESCE(i.is_deleted, false) = false
       AND COALESCE(i.status, '') <> 'deleted'
       AND NULLIF(i.linked_customer, '') IS NOT NULL
     ORDER BY i.created_at DESC NULLS LAST
     LIMIT 1`,
    [text(lead?.bubble_id), text(lead?.linked_invoice) || null]
  );
  return text(res.rows[0]?.linked_customer);
}

/** Same rule as PUT /api/v1/referrals/:id/status: Successful + deal value -> 2% commission. */
async function updateLeadStatus(client, lead, data) {
  const warnings = [];
  const status = normalizeStatus(data?.status);
  if (!status) warnings.push(`Status "${text(data?.status)}" not recognised; status left unchanged.`);
  const dealValue = toNumber(data?.dealValue);
  let commission = null;
  if (status === 'Successful') {
    if (dealValue > 0) commission = Math.round(dealValue * COMMISSION_RATE * 100) / 100;
    else warnings.push('Deal value missing; commission not calculated.');
  }
  const updated = await referralRepo.updateReferralStatus(client, lead.bubble_id, {
    status,
    linkedInvoice: null,
    dealValue: dealValue > 0 ? dealValue : null,
    commissionEarned: commission
  });
  return { updated, warnings };
}

/**
 * Soft-delete an Introducer (nothing is erased):
 *  - the agent's own active Leads from this Introducer -> referral.deleted_at / deleted_by (same as the manager delete)
 *  - their Portal lead profiles -> notes.deletedAt / deletedBy
 *  - the Introducer customer row -> notes.deletedAt / deletedBy (customer has no deleted_at column)
 * Leads that belong to other agents are left active; their hub shows this Introducer labelled "Removed".
 */
async function removeIntroducer(client, agent, introducerId) {
  const now = new Date().toISOString();
  const by = text(agent?.bubbleId) || null;
  const mark = (rawNotes) => {
    const notes = parseNotes(rawNotes);
    notes.deletedAt = now;
    notes.deletedBy = by || '';
    return JSON.stringify(notes);
  };

  const leadsRes = await client.query(
    `UPDATE referral r
     SET deleted_at = NOW(), deleted_by = $3, updated_at = NOW()
     WHERE r.linked_customer_profile = $1
       AND r.deleted_at IS NULL
       AND ${ASSIGNMENT_EXPR} = ANY($2::text[])
     RETURNING r.bubble_id`,
    [introducerId, agent.identifiers, by]
  );

  const profilesRes = await client.query(
    `SELECT c.customer_id, c.notes
     FROM customer c
     WHERE c.created_by = $1
       AND c.customer_id IN (
         SELECT r.linked_invoice FROM referral r
         WHERE r.linked_customer_profile = $1
           AND r.linked_invoice LIKE 'cust\\_%'
           AND ${ASSIGNMENT_EXPR} = ANY($2::text[])
       )`,
    [introducerId, agent.identifiers]
  );
  for (const row of profilesRes.rows) {
    await client.query(
      `UPDATE customer SET notes = $1, updated_by = $2, updated_at = NOW() WHERE customer_id = $3`,
      [mark(row.notes), by, row.customer_id]
    );
  }

  const introRes = await client.query(`SELECT notes FROM customer WHERE customer_id = $1 LIMIT 1`, [introducerId]);
  if (introRes.rows.length) {
    await client.query(
      `UPDATE customer SET notes = $1, updated_by = $2, updated_at = NOW() WHERE customer_id = $3`,
      [mark(introRes.rows[0].notes), by, introducerId]
    );
  }

  const othersRes = await client.query(
    `SELECT COUNT(*) AS n FROM referral r WHERE r.linked_customer_profile = $1 AND r.deleted_at IS NULL`,
    [introducerId]
  );
  const othersActive = parseInt(othersRes.rows[0]?.n || 0, 10) || 0;
  const warnings = othersActive
    ? [`${othersActive} Lead(s) from this Introducer belong to other agents and stay active; they will see the Introducer labelled "Removed".`]
    : [];

  return {
    introducerFound: introRes.rows.length > 0,
    leadsRemoved: leadsRes.rows.length,
    leadProfilesRemoved: profilesRes.rows.length,
    othersActive,
    warnings
  };
}

module.exports = {
  LEAD_STATUSES,
  PROJECT_TYPES,
  COMMISSION_RATE,
  // helpers (exported for tests)
  hasLeadPhone,
  toLocalPhone,
  toIntlPhone,
  last9,
  parseNotes,
  shapePayout,
  shapeLead,
  shapeIntroducer,
  // context
  getAgentContext,
  stampActor,
  // reads
  listMyLeads,
  listMyIntroducers,
  isMyIntroducer,
  lookupIntroducersByPhone,
  findLeadsByPhone,
  getMyLead,
  findLeadProfileId,
  findQuotationCustomerId,
  // writes
  createIntroducer,
  updateIntroducer,
  removeIntroducer,
  createLead,
  updateLead,
  updateLeadStatus
};
