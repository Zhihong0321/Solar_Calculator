/**
 * [AI-CONTEXT]
 * Domain: Company installation calendar (read-only).
 * Sources (all in the Agent OS database):
 *   - installation_jobs: one row per job, synced from the Installation Schedule app.
 *   - installation_ops_state (id = 'default').state:
 *       groups[]      planner visits: installationDate, installationEndDate, jobIds[], teamLabel,
 *                     installationTeam (contractor), wiringTeam, supervisors[], area (site address), remark
 *       jobUpdates{}  planner's own copy of job statuses, keyed by job id
 *   - installation_seda_approvals: SEDA approval date per source_invoice_id.
 * Joins: groups[].jobIds[] = installation_jobs.id. A job can sit in several groups on different
 * dates (return visits); the group on the job's installation_date is the main installation.
 * Nothing here ever drops an entry: odd or missing data is shown with a note on the entry.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BUBBLE_ID_RE = /^\d+x\d+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function isoDate(value) {
  const s = text(value).slice(0, 10);
  if (!DATE_RE.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : s;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayInMalaysia(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/** from/to as YYYY-MM-DD; bad or missing values fall back to the current Malaysia month. */
function resolveRange(rawFrom, rawTo, now = new Date()) {
  let from = isoDate(rawFrom);
  let to = isoDate(rawTo);
  const today = todayInMalaysia(now);
  if (!from) from = `${today.slice(0, 8)}01`;
  if (!to) {
    const [y, m] = from.split('-').map(Number);
    to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  }
  if (to < from) [from, to] = [to, from];
  return { from, to, today };
}

function stringList(value) {
  if (!Array.isArray(value)) return [];
  return value.map(text).filter(Boolean);
}

/** Planner groups → one visit per (group, job, day) inside the range. */
function expandGroupVisits(groups, from, to) {
  const visits = [];
  if (!Array.isArray(groups)) return visits;
  groups.forEach((g, index) => {
    if (!g || typeof g !== 'object') return;
    const start = isoDate(g.installationDate);
    if (!start) return; // undated planner group: not on any calendar day
    let end = isoDate(g.installationEndDate);
    if (!end || end < start) end = start;
    const first = start > from ? start : from;
    const last = end < to ? end : to;
    if (first > last) return;
    const jobIds = stringList(g.jobIds);
    const team = {
      groupId: text(g.id) || `group-${index}`,
      groupName: text(g.name),
      teamLabel: text(g.teamLabel),
      installationTeam: text(g.installationTeam),
      wiringTeam: text(g.wiringTeam),
      supervisors: stringList(g.supervisors),
      area: text(g.area),
      groupRemark: text(g.remark),
      groupStart: start,
      groupEnd: end
    };
    for (let day = first; day <= last; day = addDays(day, 1)) {
      if (jobIds.length === 0) {
        visits.push({ date: day, jobId: null, team });
      } else {
        jobIds.forEach((jobId) => visits.push({ date: day, jobId, team }));
      }
    }
  });
  return visits;
}

function rowKind(id) {
  const s = text(id);
  if (BUBBLE_ID_RE.test(s) || UUID_RE.test(s)) return 'invoice';
  return 'manual';
}

function jobFields(job) {
  if (!job) return {};
  const upd = job.planner_update && typeof job.planner_update === 'object' ? job.planner_update : {};
  return {
    invoiceNumber: text(job.invoice_number),
    customerName: text(job.customer_name),
    installationDate: text(job.installation_date),
    time: text(job.preferred_installation_time),
    location: text(job.warehouse_location),
    approvalStatus: text(job.installation_approval_status),
    plannerApprovalStatus: text(upd.installationApprovalStatus),
    availabilityStatus: text(job.customer_availability_status),
    scheduleStatus: text(job.schedule_status),
    deliveryStatus: text(job.delivery_status),
    deliveryDate: text(job.delivery_date),
    arrivalDate: text(job.arrival_date),
    arrivalTime: text(job.arrival_time),
    sedaApprovedOn: text(job.seda_approved_on),
    panel: text(job.panel_details),
    inverter: text(job.inverter_battery),
    battery: text(job.battery_details),
    power: text(job.power_output),
    remarks: text(job.remarks),
    installationRemarks: text(job.installation_remarks)
  };
}

/**
 * Pure builder: planner groups + job rows → calendar entries.
 * Every visit and every dated job in range becomes an entry; problems become notes.
 */
function buildCalendarEntries({ groups, jobs, from, to }) {
  const jobById = new Map();
  (Array.isArray(jobs) ? jobs : []).forEach((job) => {
    const id = text(job && job.id);
    if (id) jobById.set(id, job);
  });

  const entries = [];
  const coveredMain = new Set(); // `${jobId}|${date}` that already have a planner visit

  expandGroupVisits(groups, from, to).forEach((visit) => {
    const job = visit.jobId ? jobById.get(visit.jobId) : null;
    const fields = jobFields(job);
    const notes = [];
    let visitType;
    if (!visit.jobId) {
      visitType = 'extra';
      notes.push('Planner group has no job');
    } else if (!job) {
      visitType = 'extra';
      notes.push('Job not found in the schedule table');
    } else if (fields.installationDate === visit.date) {
      visitType = 'install';
      coveredMain.add(`${visit.jobId}|${visit.date}`);
    } else {
      visitType = 'extra';
      notes.push(fields.installationDate
        ? `Extra visit (installation date ${fields.installationDate})`
        : 'Extra visit (job has no installation date)');
    }
    if (visit.team.groupStart !== visit.team.groupEnd) {
      notes.push(`Multi-day: ${visit.team.groupStart} to ${visit.team.groupEnd}`);
    }
    entries.push({
      date: visit.date,
      jobId: visit.jobId,
      visitType,
      rowKind: visit.jobId ? rowKind(visit.jobId) : 'manual',
      ...fields,
      customerName: fields.customerName || visit.team.groupName || 'Unnamed job',
      ...visit.team,
      notes
    });
  });

  jobById.forEach((job, id) => {
    const date = text(job.installation_date);
    if (!date || date < from || date > to) return;
    if (coveredMain.has(`${id}|${date}`)) return;
    const fields = jobFields(job);
    entries.push({
      date,
      jobId: id,
      visitType: 'install',
      rowKind: rowKind(id),
      ...fields,
      customerName: fields.customerName || 'Unnamed job',
      groupId: '', groupName: '', teamLabel: '', installationTeam: '', wiringTeam: '',
      supervisors: [], area: '', groupRemark: '',
      notes: ['No team in planner']
    });
  });

  entries.forEach((e) => {
    if (e.rowKind === 'manual') e.notes.push('Manual entry (not from an invoice)');
    if (e.approvalStatus && e.plannerApprovalStatus && e.approvalStatus !== e.plannerApprovalStatus) {
      e.notes.push(`Planner says ${e.plannerApprovalStatus.replace(/_/g, ' ')}`);
    }
  });

  entries.sort((a, b) =>
    a.date.localeCompare(b.date)
    || (a.teamLabel || 'zz').localeCompare(b.teamLabel || 'zz')
    || (a.time || '99').localeCompare(b.time || '99')
    || a.customerName.localeCompare(b.customerName));
  return entries;
}

async function loadPlannerState(client) {
  try {
    const res = await client.query(`
      SELECT state->'groups' AS groups,
             state->>'lastScheduleSync' AS last_sync,
             updated_at
        FROM installation_ops_state
       WHERE id = 'default'`);
    const row = res.rows[0] || {};
    return {
      groups: Array.isArray(row.groups) ? row.groups : [],
      lastSync: text(row.last_sync),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : '',
      warning: res.rows[0] ? '' : 'Planner state not found: teams are not shown'
    };
  } catch (err) {
    console.error('[InstallationCalendar] planner state read failed:', err.message);
    return { groups: [], lastSync: '', updatedAt: '', warning: `Planner state could not be read: ${err.message}` };
  }
}

async function loadJobs(client, jobIds, from, to) {
  const res = await client.query(`
    SELECT j.id, j.invoice_number, j.customer_name,
           to_char(j.installation_date, 'YYYY-MM-DD') AS installation_date,
           j.preferred_installation_time, j.warehouse_location,
           j.installation_approval_status, j.customer_availability_status, j.schedule_status,
           j.delivery_status,
           to_char(j.delivery_date, 'YYYY-MM-DD') AS delivery_date,
           to_char(j.arrival_date, 'YYYY-MM-DD') AS arrival_date,
           j.arrival_time, j.panel_details, j.inverter_battery, j.battery_details, j.power_output,
           j.remarks, j.installation_remarks,
           to_char(s.approved_on, 'YYYY-MM-DD') AS seda_approved_on,
           (SELECT o.state->'jobUpdates'->j.id FROM installation_ops_state o WHERE o.id = 'default') AS planner_update
      FROM installation_jobs j
      LEFT JOIN installation_seda_approvals s ON s.source_invoice_id = j.source_invoice_id
     WHERE j.id = ANY($1::text[])
        OR j.installation_date BETWEEN $2::date AND $3::date`, [jobIds, from, to]);
  return res.rows;
}

async function getCalendar(client, { from: rawFrom, to: rawTo } = {}) {
  const { from, to, today } = resolveRange(rawFrom, rawTo);
  const planner = await loadPlannerState(client);
  const visitJobIds = [...new Set(expandGroupVisits(planner.groups, from, to)
    .map((v) => v.jobId).filter(Boolean))];
  const warnings = planner.warning ? [planner.warning] : [];
  let jobs = [];
  try {
    jobs = await loadJobs(client, visitJobIds, from, to);
  } catch (err) {
    console.error('[InstallationCalendar] job read failed:', err.message);
    warnings.push(`Job details could not be read: ${err.message}`);
  }
  const entries = buildCalendarEntries({ groups: planner.groups, jobs, from, to });
  return {
    from,
    to,
    today,
    entries,
    plannerUpdatedAt: planner.updatedAt,
    lastScheduleSync: planner.lastSync,
    warnings
  };
}

module.exports = {
  getCalendar,
  buildCalendarEntries,
  expandGroupVisits,
  resolveRange,
  todayInMalaysia
};
