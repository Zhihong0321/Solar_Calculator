/**
 * Unit tests for the Introducer Hub data layer (no database needed).
 * Run: node scripts/test_introducer_hub_repo.js
 */
const assert = require('assert/strict');
const repo = require('../src/modules/IntroducerHub/services/introducerHubRepo');

const AGENT = { bubbleId: '1700000000000x111', identifiers: ['1700000000000x111', '42'], name: 'Agent A' };

function fakeClient(handler) {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      const out = handler ? handler(sql, values, calls) : null;
      return out || { rows: [] };
    }
  };
}

function insertColumns(sql) {
  const m = sql.match(/INSERT INTO \w+\s*\(([^)]*)\)/);
  return m ? m[1].split(',').map((c) => c.trim()) : [];
}

/** Map an INSERT column to its bound value by following the $n placeholder in VALUES (...). */
function valueFor(call, column) {
  const cols = insertColumns(call.sql);
  const idx = cols.indexOf(column);
  if (idx === -1) return undefined;
  const m = call.sql.match(/VALUES\s*\(([\s\S]*?)\)\s*(RETURNING|$)/);
  if (!m) return undefined;
  const parts = m[1].split(',').map((p) => p.trim());
  const placeholder = parts[idx] || '';
  const n = placeholder.match(/^\$(\d+)$/);
  return n ? call.values[parseInt(n[1], 10) - 1] : placeholder;
}

const tests = {
  phoneNormalisation() {
    assert.deepEqual(repo.toLocalPhone('012-345 6789'), { value: '0123456789', usual: true });
    assert.deepEqual(repo.toLocalPhone('+60 12-345 6789'), { value: '0123456789', usual: true });
    assert.deepEqual(repo.toLocalPhone('60123456789'), { value: '0123456789', usual: true });
    assert.deepEqual(repo.toLocalPhone('123456789'), { value: '0123456789', usual: true });
    assert.deepEqual(repo.toLocalPhone('01112345678'), { value: '01112345678', usual: true });
    assert.equal(repo.toLocalPhone('abc').usual, false);
    assert.equal(repo.toLocalPhone('abc').value, 'abc');
    assert.equal(repo.toLocalPhone(null).value, '');
    assert.deepEqual(repo.toIntlPhone('012 345 6789'), { value: '60123456789', usual: true });
    assert.equal(repo.last9('+60 12-345 6789'), '123456789');
    assert.equal(repo.last9('123'), '');
  },

  leadPhoneIsCompulsory() {
    assert.equal(repo.hasLeadPhone('012-345 6789'), true);
    assert.equal(repo.hasLeadPhone('+60 12 345 6789'), true);
    assert.equal(repo.hasLeadPhone('12345678'), false, '8 digits is not enough');
    assert.equal(repo.hasLeadPhone(''), false);
    assert.equal(repo.hasLeadPhone(undefined), false);
    assert.equal(repo.hasLeadPhone('abc'), false);
  },

  parseNotesNeverThrows() {
    assert.deepEqual(repo.parseNotes('not json'), {});
    assert.deepEqual(repo.parseNotes('[1,2]'), {});
    assert.deepEqual(repo.parseNotes(null), {});
    assert.deepEqual(repo.parseNotes('{"a":1}'), { a: 1 });
  },

  payoutReadsColumnsThenJson() {
    const p = repo.shapePayout({
      bank_name: 'TAN AH KOW',
      bank_account: '',
      notes: JSON.stringify({ bankName: 'Maybank', bankAccount: '1234', bankerName: 'OTHER' })
    });
    assert.equal(p.accountHolder, 'TAN AH KOW', 'customer.bank_name is the account holder');
    assert.equal(p.accountNumber, '1234', 'falls back to notes.bankAccount');
    assert.equal(p.bank, 'Maybank', 'bank only lives in notes.bankName');
    assert.deepEqual(p.missing, []);
    assert.deepEqual(repo.shapePayout({}).missing, ['bank', 'account holder', 'account number']);
  },

  shapeLeadHandlesDealAndPossibleMatches() {
    const withDeal = repo.shapeLead({
      bubble_id: 'reflead_1', name: 'Lead', status: 'Successful', linked_invoice: 'inv-1',
      deal_invoice_id: 'inv-1', deal_invoice_number: 'INV-1', deal_total_amount: '30000',
      possible_linked_invoices: [{ bubbleId: 'x', invoiceNumber: 'INV-9', matchType: 'phone' }]
    });
    assert.equal(withDeal.deal.invoiceNumber, 'INV-1');
    assert.equal(withDeal.deal.totalAmount, 30000);
    assert.deepEqual(withDeal.possibleInvoices, [], 'no suggestions once a deal is linked');
    assert.equal(withDeal.leadProfileId, '');

    const noDeal = repo.shapeLead({
      bubble_id: 'reflead_2', linked_invoice: 'cust_abc',
      possible_linked_invoices: '[{"bubbleId":"x","invoiceNumber":"INV-9","matchType":"phone"}, null, 5]',
      lead_profile_notes: '{"leadState":"Johor","area":"Kluang"}'
    });
    assert.equal(noDeal.deal, null);
    assert.equal(noDeal.possibleInvoices.length, 1);
    assert.equal(noDeal.leadProfileId, 'cust_abc');
    assert.equal(noDeal.state, 'Johor');
    assert.equal(noDeal.area, 'Kluang');
    assert.equal(noDeal.status, 'Pending');

    const broken = repo.shapeLead(null);
    assert.equal(broken.id, '');
  },

  async createIntroducerWritesPortalShape() {
    const client = fakeClient((sql) => (/INSERT INTO customer/.test(sql)
      ? { rows: [{ customer_id: 'ref_x', name: 'Ali', phone: '60123456789', notes: '{}', bank_name: 'ALI BIN ABU' }] }
      : null));
    const res = await repo.createIntroducer(client, AGENT, {
      name: 'Ali', phone: '012-345 6789', bank: 'Maybank', accountHolder: 'ALI BIN ABU', accountNumber: '1122', icNumber: '900101-01-1234', tin: 'IG123'
    });
    const call = client.calls.find((c) => /INSERT INTO customer/.test(c.sql));
    assert.match(valueFor(call, 'customer_id'), /^ref_[0-9a-f]{12}$/);
    assert.equal(valueFor(call, 'phone'), '60123456789', 'introducer phone stored in WhatsApp format');
    assert.equal(valueFor(call, 'bank_name'), 'ALI BIN ABU', 'bank_name column = account holder');
    assert.equal(valueFor(call, 'bank_account'), '1122');
    assert.equal(valueFor(call, 'created_by'), 'sales_agent');
    assert.match(call.sql, /'REFERRAL_ACCOUNT'/);
    assert.match(call.sql, /'other'/);
    const notes = JSON.parse(valueFor(call, 'notes'));
    assert.equal(notes.kind, 'referral_account');
    assert.equal(notes.source, 'sales_agent');
    assert.equal(notes.agentId, AGENT.bubbleId);
    assert.equal(notes.bankName, 'Maybank');
    assert.equal(notes.bankerName, 'ALI BIN ABU');
    assert.equal(notes.bankAccount, '1122');
    assert.equal(notes.canonicalPhone, '60123456789');
    // the "added by me" lookup searches this exact text
    assert.ok(valueFor(call, 'notes').includes(`"agentId":${JSON.stringify(AGENT.bubbleId)}`));
    assert.deepEqual(res.warnings, []);
  },

  async createIntroducerWithoutNameStillSaves() {
    const client = fakeClient((sql) => (/INSERT INTO customer/.test(sql) ? { rows: [{ customer_id: 'ref_y', name: 'Referral' }] } : null));
    const res = await repo.createIntroducer(client, AGENT, { phone: 'not a phone' });
    const call = client.calls.find((c) => /INSERT INTO customer/.test(c.sql));
    assert.equal(valueFor(call, 'name'), 'Referral', 'Portal placeholder name');
    assert.equal(valueFor(call, 'phone'), 'not a phone', 'odd phone kept as typed');
    assert.equal(res.warnings.length, 2);
    assert.equal(res.introducer.nameIsPlaceholder, true);
  },

  async createLeadWritesProfileAndReferral() {
    const client = fakeClient();
    const res = await repo.createLead(client, AGENT, 'ref_abc', {
      name: 'Siti', phone: '+60 13-222 3333', relationship: 'Friend', projectType: 'residential (2%)',
      state: 'Johor', city: 'Kluang', address: 'Jalan 1', area: 'Kluang', remark: 'call after 6pm'
    });
    const profile = client.calls.find((c) => /INSERT INTO customer/.test(c.sql));
    const referral = client.calls.find((c) => /INSERT INTO referral/.test(c.sql));
    assert.ok(profile && referral);
    assert.ok(client.calls.indexOf(profile) < client.calls.indexOf(referral), 'profile first (FK order is irrelevant, but keeps ids ready)');

    assert.match(valueFor(profile, 'customer_id'), /^cust_[0-9a-f]{12}$/);
    assert.equal(valueFor(profile, 'created_by'), 'ref_abc', 'lead profile created_by = introducer id');
    assert.equal(valueFor(profile, 'phone'), '0132223333');
    assert.match(profile.sql, /'referral'/);
    const notes = JSON.parse(valueFor(profile, 'notes'));
    assert.equal(notes.linkedReferrer, 'ref_abc');
    assert.equal(notes.preferredAgentId, AGENT.bubbleId);
    assert.equal(notes.projectType, 'RESIDENTIAL (2%)');
    assert.equal(notes.syncedFromReferralPortal, false);

    assert.match(valueFor(referral, 'bubble_id'), /^reflead_[0-9a-f]{12}$/);
    assert.equal(valueFor(referral, 'linked_customer_profile'), 'ref_abc');
    assert.equal(valueFor(referral, 'linked_agent'), AGENT.bubbleId);
    assert.equal(valueFor(referral, 'linked_invoice'), valueFor(profile, 'customer_id'));
    assert.equal(valueFor(referral, 'mobile_number'), '0132223333');
    assert.equal(valueFor(referral, 'project_type'), 'RESIDENTIAL (2%)');
    assert.ok(!insertColumns(referral.sql).includes('assigned_agent'), 'never write assigned_agent');
    assert.match(referral.sql, /'Pending'/);
    assert.equal(res.leadId, valueFor(referral, 'bubble_id'));
    assert.deepEqual(res.warnings, []);
  },

  async createLeadWithoutNameUsesPlaceholder() {
    const client = fakeClient();
    const res = await repo.createLead(client, AGENT, 'ref_abc', { phone: '0123456789' });
    const referral = client.calls.find((c) => /INSERT INTO referral/.test(c.sql));
    assert.equal(valueFor(referral, 'name'), 'Lead 0123456789');
    assert.equal(res.warnings.length, 1);
  },

  async statusSuccessfulCalculatesTwoPercent() {
    const client = fakeClient((sql) => (/UPDATE referral/.test(sql) ? { rows: [{ status: 'Successful' }] } : (/information_schema/.test(sql) ? { rows: [{ column_name: 'deleted_at' }, { column_name: 'status' }] } : null)));
    const res = await repo.updateLeadStatus(client, { bubble_id: 'reflead_1' }, { status: 'successful', dealValue: '50000' });
    const update = client.calls.find((c) => /UPDATE referral/.test(c.sql));
    assert.deepEqual(update.values, ['Successful', null, 50000, 1000, 'reflead_1']);
    assert.deepEqual(res.warnings, []);
  },

  async statusWithoutDealValueStillSaves() {
    const client = fakeClient((sql) => (/UPDATE referral/.test(sql) ? { rows: [{ status: 'Successful' }] } : null));
    const res = await repo.updateLeadStatus(client, { bubble_id: 'reflead_1' }, { status: 'Successful' });
    const update = client.calls.find((c) => /UPDATE referral/.test(c.sql));
    assert.deepEqual(update.values, ['Successful', null, null, null, 'reflead_1']);
    assert.equal(res.warnings.length, 1);
  },

  async unknownStatusKeepsCurrent() {
    const client = fakeClient((sql) => (/UPDATE referral/.test(sql) ? { rows: [{ status: 'Pending' }] } : null));
    const res = await repo.updateLeadStatus(client, { bubble_id: 'reflead_1' }, { status: 'Maybe' });
    const update = client.calls.find((c) => /UPDATE referral/.test(c.sql));
    assert.equal(update.values[0], null, 'COALESCE keeps current status');
    assert.equal(res.warnings.length, 1);
  },

  async updateIntroducerMergesNotes() {
    const client = fakeClient((sql) => {
      if (/SELECT customer_id, name, phone, notes FROM customer/.test(sql)) {
        return { rows: [{ customer_id: 'ref_a', name: 'Referral', phone: '60111', notes: JSON.stringify({ kind: 'referral_account', source: 'whatsapp_agent', bankName: 'Old Bank', createdAt: 'x' }) }] };
      }
      if (/UPDATE customer/.test(sql)) return { rows: [{ customer_id: 'ref_a', name: 'Mei', notes: '{}' }] };
      return null;
    });
    await repo.updateIntroducer(client, AGENT, 'ref_a', { name: 'Mei', bank: 'CIMB Bank', accountHolder: 'MEI LING', accountNumber: '' });
    const update = client.calls.find((c) => /UPDATE customer/.test(c.sql));
    assert.match(update.sql, /name = \$1/);
    assert.match(update.sql, /bank_name = \$\d+/);
    assert.match(update.sql, /bank_account = \$\d+/);
    assert.ok(!/ phone = /.test(update.sql), 'phone untouched when not sent');
    const notesValue = update.values.find((v) => typeof v === 'string' && v.startsWith('{'));
    const notes = JSON.parse(notesValue);
    assert.equal(notes.source, 'whatsapp_agent', 'Portal keys kept');
    assert.equal(notes.createdAt, 'x');
    assert.equal(notes.bankName, 'CIMB Bank');
    assert.equal(notes.bankerName, 'MEI LING');
    assert.ok(!('bankAccount' in notes), 'cleared value removed');
    assert.equal(notes.lastEditedByAgent, AGENT.bubbleId);
    assert.equal(update.values[update.values.length - 1], 'ref_a');
  },

  async updateLeadKeepsProfileInStep() {
    const client = fakeClient((sql) => {
      if (/SELECT customer_id FROM customer WHERE customer_id = \$1 AND created_by/.test(sql)) return { rows: [{ customer_id: 'cust_p' }] };
      if (/SELECT notes FROM customer/.test(sql)) return { rows: [{ notes: '{"leadState":"Johor","relationship":"Friend"}' }] };
      return null; // no quotation yet
    });
    const res = await repo.updateLead(client, AGENT, { bubble_id: 'reflead_1', linked_invoice: 'cust_p', linked_customer_profile: 'ref_a', mobile_number: '0123456789' }, {
      name: 'New Name', phone: '0198887777', state: 'Melaka', area: 'Ayer Keroh', email: 'a@b.c', icNumber: '900101-01-1111', postcode: '75450'
    });
    const refUpdate = client.calls.find((c) => /UPDATE referral/.test(c.sql));
    const custUpdates = client.calls.filter((c) => /UPDATE customer/.test(c.sql));
    assert.ok(refUpdate);
    assert.equal(custUpdates.length, 1, 'only the lead profile (no quotation yet)');
    const prof = custUpdates[0];
    assert.equal(prof.values[prof.values.length - 1], 'cust_p');
    assert.ok(refUpdate.values.includes('New Name'));
    assert.ok(refUpdate.values.includes('0198887777'));
    assert.ok(refUpdate.values.includes('Melaka'));
    assert.match(prof.sql, /email = /);
    assert.match(prof.sql, /ic_number = /);
    assert.match(prof.sql, /postcode = /);
    const notes = JSON.parse(prof.values.find((v) => typeof v === 'string' && v.startsWith('{')));
    assert.equal(notes.leadState, 'Melaka');
    assert.equal(notes.area, 'Ayer Keroh');
    assert.equal(notes.relationship, 'Friend', 'untouched keys kept');
    assert.deepEqual(res.warnings, []);
    assert.deepEqual(res.updated, { leadProfile: true, quotationCustomer: false });
  },

  async updateLeadAfterQuotationEditsQuotationCustomer() {
    const client = fakeClient((sql) => {
      if (/WHERE created_by = \$1/.test(sql)) return { rows: [{ customer_id: 'cust_portal' }] }; // found by introducer + phone
      if (/SELECT notes FROM customer/.test(sql)) return { rows: [{ notes: '{}' }] };
      if (/SELECT i\.linked_customer/.test(sql)) return { rows: [{ linked_customer: 'cust_quote' }] };
      return null;
    });
    const res = await repo.updateLead(client, AGENT, { bubble_id: 'reflead_1', linked_invoice: 'inv-123', linked_customer_profile: 'ref_a', mobile_number: '0123456789' }, {
      name: 'Siti A', email: 'siti@x.my', address: 'No 2', area: 'Kluang'
    });
    const custUpdates = client.calls.filter((c) => /UPDATE customer/.test(c.sql));
    assert.equal(custUpdates.length, 2, 'lead profile and quotation customer');
    const quote = custUpdates.find((c) => c.values[c.values.length - 1] === 'cust_quote');
    assert.ok(quote, 'quotation customer updated');
    assert.match(quote.sql, /name = /);
    assert.match(quote.sql, /email = /);
    assert.match(quote.sql, /address = /);
    assert.ok(!/notes = /.test(quote.sql), 'quotation customer notes untouched');
    assert.ok(!/remark = /.test(quote.sql), 'quotation customer remark untouched');
    assert.deepEqual(res.updated, { leadProfile: true, quotationCustomer: true });
    assert.deepEqual(res.warnings, []);
  },

  async removeIntroducerIsSoftDelete() {
    const client = fakeClient((sql) => {
      if (/UPDATE referral r\s+SET deleted_at/.test(sql)) return { rows: [{ bubble_id: 'reflead_1' }, { bubble_id: 'reflead_2' }] };
      if (/SELECT c\.customer_id, c\.notes/.test(sql)) return { rows: [{ customer_id: 'cust_p1', notes: '{"relationship":"Friend"}' }] };
      if (/SELECT notes FROM customer WHERE customer_id/.test(sql)) return { rows: [{ notes: '{"kind":"referral_account","source":"whatsapp_agent"}' }] };
      if (/SELECT COUNT\(\*\) AS n FROM referral/.test(sql)) return { rows: [{ n: '0' }] };
      return null;
    });
    const res = await repo.removeIntroducer(client, AGENT, 'ref_a');
    assert.equal(client.calls.filter((c) => /DELETE\s/i.test(c.sql)).length, 0, 'never a hard DELETE');
    const leadUpdate = client.calls.find((c) => /UPDATE referral r\s+SET deleted_at/.test(c.sql));
    assert.deepEqual(leadUpdate.values, ['ref_a', AGENT.identifiers, AGENT.bubbleId]);
    assert.match(leadUpdate.sql, /deleted_at IS NULL/);
    assert.match(leadUpdate.sql, /= ANY\(\$2::text\[\]\)/, 'only my own Leads');
    const custUpdates = client.calls.filter((c) => /UPDATE customer SET notes/.test(c.sql));
    assert.equal(custUpdates.length, 2, 'lead profile + introducer');
    const introNotes = JSON.parse(custUpdates[1].values[0]);
    assert.equal(introNotes.source, 'whatsapp_agent', 'Portal keys kept');
    assert.ok(introNotes.deletedAt);
    assert.equal(introNotes.deletedBy, AGENT.bubbleId);
    assert.equal(custUpdates[1].values[2], 'ref_a');
    assert.deepEqual({ found: res.introducerFound, leads: res.leadsRemoved, profiles: res.leadProfilesRemoved, warnings: res.warnings }, { found: true, leads: 2, profiles: 1, warnings: [] });
  },

  async removeIntroducerLabelsOtherAgentsLeads() {
    const client = fakeClient((sql) => {
      if (/SELECT notes FROM customer WHERE customer_id/.test(sql)) return { rows: [{ notes: '{}' }] };
      if (/SELECT COUNT\(\*\) AS n FROM referral/.test(sql)) return { rows: [{ n: '3' }] };
      return null;
    });
    const res = await repo.removeIntroducer(client, AGENT, 'ref_b');
    assert.equal(res.othersActive, 3);
    assert.equal(res.warnings.length, 1);
  },

  removedIntroducerIsLabelled() {
    assert.equal(repo.shapeIntroducer({ customer_id: 'ref_x', notes: '{"deletedAt":"2026-11-30T00:00:00Z"}' }).removed, true);
    assert.equal(repo.shapeIntroducer({ customer_id: 'ref_y', notes: '{}' }).removed, false);
  },

  async updateLeadWithoutAnyCustomerLabelsSkippedFields() {
    const client = fakeClient();
    const res = await repo.updateLead(client, AGENT, { bubble_id: 'reflead_1', linked_invoice: '', linked_customer_profile: 'ref_a', mobile_number: '' }, { area: 'X' });
    assert.equal(client.calls.filter((c) => /UPDATE customer/.test(c.sql)).length, 0);
    assert.equal(res.warnings.length, 1);
  }
};

(async () => {
  let failed = 0;
  for (const [name, fn] of Object.entries(tests)) {
    try {
      await fn();
      console.log(`PASS ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL ${name}\n  ${err.message}`);
    }
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exitCode = failed ? 1 : 0;
})();
