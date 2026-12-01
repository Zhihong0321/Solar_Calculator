/**
 * Unit tests for the Installation Calendar data layer (no database needed).
 * Run: node scripts/test_installation_calendar_repo.js
 */
const assert = require('assert/strict');
const repo = require('../src/modules/InstallationCalendar/services/installationCalendarRepo');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok  ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}\n${err.stack}`);
    process.exitCode = 1;
  }
}

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const BUBBLE = '1709028649844x872630699875631100';

function job(id, date, extra = {}) {
  return { id, invoice_number: `INV-${id.slice(0, 4)}`, customer_name: `Customer ${id.slice(0, 4)}`, installation_date: date, ...extra };
}

(async () => {
  await test('resolveRange: defaults to the Malaysia month and swaps reversed dates', () => {
    const now = new Date('2026-11-30T17:30:00Z'); // 1 Dec 01:30 in Malaysia
    assert.deepEqual(repo.resolveRange(undefined, undefined, now), { from: '2026-12-01', to: '2026-12-31', today: '2026-12-01' });
    assert.deepEqual(repo.resolveRange('2026-12-10', '2026-12-01', now).from, '2026-12-01');
    assert.equal(repo.resolveRange('bad', 'also bad', now).from, '2026-12-01');
  });

  await test('main installation gets the team from the group on its installation date', () => {
    const groups = [
      { id: 'g1', installationDate: '2026-12-04', installationEndDate: '2026-12-04', jobIds: [UUID_A], teamLabel: 'Team 2', installationTeam: 'AR17', wiringTeam: 'Eternalgy Team Am', supervisors: ['Xiangjun'], area: 'Skudai' }
    ];
    const out = repo.buildCalendarEntries({ groups, jobs: [job(UUID_A, '2026-12-04')], from: '2026-12-01', to: '2026-12-31' });
    assert.equal(out.length, 1);
    assert.equal(out[0].visitType, 'install');
    assert.equal(out[0].teamLabel, 'Team 2');
    assert.deepEqual(out[0].supervisors, ['Xiangjun']);
    assert.deepEqual(out[0].notes, []);
  });

  await test('a group on another date is an extra visit and the main date is still shown', () => {
    const groups = [
      { id: 'g1', installationDate: '2026-12-02', jobIds: [UUID_A], teamLabel: 'Team 1' },
      { id: 'g2', installationDate: '2026-12-09', jobIds: [UUID_A], teamLabel: 'Team 5' }
    ];
    const out = repo.buildCalendarEntries({ groups, jobs: [job(UUID_A, '2026-12-02')], from: '2026-12-01', to: '2026-12-31' });
    assert.equal(out.length, 2);
    assert.equal(out[0].visitType, 'install');
    assert.equal(out[1].visitType, 'extra');
    assert.match(out[1].notes[0], /Extra visit \(installation date 2026-12-02\)/);
  });

  await test('a dated job with no planner group is kept and labelled', () => {
    const out = repo.buildCalendarEntries({ groups: [], jobs: [job(UUID_B, '2026-12-03')], from: '2026-12-01', to: '2026-12-31' });
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].notes, ['No team in planner']);
  });

  await test('a group job missing from the table is kept and labelled', () => {
    const groups = [{ id: 'g1', name: 'Team 6 · REPLACE', installationDate: '2026-12-04', jobIds: ['job-replace-rter'] }];
    const out = repo.buildCalendarEntries({ groups, jobs: [], from: '2026-12-01', to: '2026-12-31' });
    assert.equal(out.length, 1);
    assert.equal(out[0].customerName, 'Team 6 · REPLACE');
    assert.ok(out[0].notes.includes('Job not found in the schedule table'));
    assert.ok(out[0].notes.includes('Manual entry (not from an invoice)'));
  });

  await test('multi-day groups appear on each day in range', () => {
    const groups = [{ id: 'g1', installationDate: '2026-11-30', installationEndDate: '2026-12-02', jobIds: [BUBBLE] }];
    const out = repo.buildCalendarEntries({ groups, jobs: [job(BUBBLE, '2026-11-30')], from: '2026-12-01', to: '2026-12-31' });
    assert.deepEqual(out.map((e) => e.date), ['2026-12-01', '2026-12-02']);
    assert.ok(out[0].notes.some((n) => n.startsWith('Multi-day')));
  });

  await test('planner approval that differs from the table is noted', () => {
    const groups = [{ id: 'g1', installationDate: '2026-12-04', jobIds: [UUID_A], teamLabel: 'Team 1' }];
    const jobs = [job(UUID_A, '2026-12-04', { installation_approval_status: 'pending_approval_date', planner_update: { installationApprovalStatus: 'date_approved' } })];
    const out = repo.buildCalendarEntries({ groups, jobs, from: '2026-12-01', to: '2026-12-31' });
    assert.ok(out[0].notes.includes('Planner says date approved'));
  });

  await test('junk planner data never crashes', () => {
    const groups = [null, 'x', 42, {}, { installationDate: 'not a date', jobIds: [UUID_A] }, { installationDate: '2026-12-05', jobIds: 'oops' },
      { installationDate: '2026-12-06', installationEndDate: '2026-12-01', jobIds: [null, UUID_A], supervisors: 'Ahzu' }];
    const out = repo.buildCalendarEntries({ groups, jobs: [null, {}, job(UUID_A, null)], from: '2026-12-01', to: '2026-12-31' });
    assert.deepEqual(out.map((e) => e.date), ['2026-12-05', '2026-12-06']);
    assert.equal(repo.buildCalendarEntries({}).length, 0);
  });

  await test('getCalendar still returns planner visits when the job query fails', async () => {
    const client = {
      async query(sql) {
        if (!sql.includes('FROM installation_jobs')) {
          return { rows: [{ groups: [{ id: 'g1', installationDate: '2026-12-04', jobIds: [UUID_A], teamLabel: 'Team 1' }], last_sync: '2026-11-30T12:06', updated_at: null }] };
        }
        throw new Error('boom');
      }
    };
    const out = await repo.getCalendar(client, { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(out.entries.length, 1);
    assert.match(out.warnings[0], /Job details could not be read: boom/);
  });

  console.log(`\n${passed} passed`);
})();
