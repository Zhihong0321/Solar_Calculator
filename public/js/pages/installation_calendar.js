/* Installation Calendar page — read-only company installation schedule. */
(() => {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const CHIPS_PER_CELL = 3;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  const STATUS_LABELS = {
    date_approved: ['Date approved', 'good'],
    pending_approval_date: ['Waiting date approval', 'wait'],
    pending_seda_approval: ['Waiting SEDA approval', 'wait'],
    delivered: ['Delivered', 'good'],
    pending: ['Delivery pending', 'wait'],
    not_planned: ['Delivery not planned', 'bad']
  };

  const $ = (id) => document.getElementById(id);
  const state = {
    today: malaysiaToday(),
    month: '',          // YYYY-MM shown
    selected: '',       // YYYY-MM-DD
    entries: [],
    search: '',
    team: '',
    requestId: 0
  };

  function malaysiaToday() {
    return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function addDays(iso, days) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function gridRange(month) {
    const first = `${month}-01`;
    const dow = new Date(`${first}T00:00:00Z`).getUTCDay(); // 0 = Sunday
    const start = addDays(first, -((dow + 6) % 7));          // back to Monday
    return { start, end: addDays(start, 41) };
  }

  function shiftMonth(month, delta) {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return d.toISOString().slice(0, 7);
  }

  function longDate(iso) {
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return iso;
    return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }

  function shortDate(iso) {
    if (!DATE_RE.test(String(iso || ''))) return iso || '';
    const d = new Date(`${iso}T00:00:00Z`);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`;
  }

  function kindOf(e) {
    if (e.rowKind === 'manual') return 'manual';
    if (!e.teamLabel && !e.installationTeam && !e.wiringTeam) return 'noteam';
    return e.visitType === 'extra' ? 'extra' : 'install';
  }

  function teamsOf(e) {
    return [e.teamLabel, e.installationTeam, e.wiringTeam].filter(Boolean);
  }

  function matches(e) {
    if (state.team && !teamsOf(e).includes(state.team)) return false;
    if (!state.search) return true;
    const hay = [e.customerName, e.invoiceNumber, e.area, e.location, e.teamLabel, e.installationTeam,
      e.wiringTeam, (e.supervisors || []).join(' '), e.groupName].join(' ').toLowerCase();
    return hay.includes(state.search);
  }

  function visibleEntries() {
    return state.entries.filter(matches);
  }

  function byDay(list) {
    const map = new Map();
    list.forEach((e) => {
      if (!map.has(e.date)) map.set(e.date, []);
      map.get(e.date).push(e);
    });
    return map;
  }

  // ---------- rendering ----------

  function renderMonthLabel() {
    const [y, m] = state.month.split('-').map(Number);
    $('monthLabel').textContent = `${MONTHS[m - 1]} ${y}`;
  }

  function renderTeamFilter() {
    const select = $('teamFilter');
    const values = new Set();
    state.entries.forEach((e) => teamsOf(e).forEach((t) => values.add(t)));
    const sorted = [...values].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (state.team && !values.has(state.team)) sorted.unshift(state.team);
    select.innerHTML = '<option value="">All teams</option>'
      + sorted.map((t) => `<option value="${esc(t)}"${t === state.team ? ' selected' : ''}>${esc(t)}</option>`).join('');
  }

  function renderSummary(list) {
    const inMonth = list.filter((e) => e.date.slice(0, 7) === state.month);
    const installs = inMonth.filter((e) => e.visitType === 'install');
    $('statInstall').textContent = installs.length;
    $('statExtra').textContent = inMonth.filter((e) => e.visitType === 'extra').length;
    $('statNoTeam').textContent = inMonth.filter((e) => kindOf(e) === 'noteam').length;
    $('statNotDelivered').textContent = installs.filter((e) => e.deliveryStatus && e.deliveryStatus !== 'delivered').length;
  }

  function chipHtml(e) {
    const kind = kindOf(e);
    const lead = e.teamLabel ? `<b>${esc(e.teamLabel.replace(/^Team\s*/i, 'T'))}</b> ` : '';
    const title = `${e.time ? `${e.time} · ` : ''}${e.customerName}${e.teamLabel ? ` · ${e.teamLabel}` : ''}`;
    return `<span class="ic-chip ${kind}" title="${esc(title)}">${lead}${esc(e.customerName)}</span>`;
  }

  function renderGrid(list) {
    const { start } = gridRange(state.month);
    const days = byDay(list);
    let html = '';
    for (let i = 0; i < 42; i += 1) {
      const date = addDays(start, i);
      const items = days.get(date) || [];
      const classes = ['ic-cell'];
      if (date.slice(0, 7) !== state.month) classes.push('other-month');
      if (date === state.today) classes.push('today');
      if (date === state.selected) classes.push('selected');
      const chips = items.slice(0, CHIPS_PER_CELL).map(chipHtml).join('');
      const more = items.length > CHIPS_PER_CELL ? `<span class="ic-more">+${items.length - CHIPS_PER_CELL} more</span>` : '';
      const kinds = [...new Set(items.map(kindOf))];
      const dots = items.length
        ? `<span class="ic-dots">${kinds.map((k) => `<i class="ic-dot ${k}"></i>`).join('')}<span class="ic-dot-n">${items.length}</span></span>`
        : '';
      const label = `${longDate(date)}: ${items.length} ${items.length === 1 ? 'entry' : 'entries'}`;
      html += `<button type="button" class="${classes.join(' ')}" data-date="${date}" aria-label="${esc(label)}">
        <span class="ic-cell-top"><span class="ic-cell-day">${Number(date.slice(8))}</span>${items.length ? `<span class="ic-cell-count">${items.length}</span>` : ''}</span>
        ${chips}${more}${dots}
      </button>`;
    }
    $('grid').innerHTML = html;
  }

  function statusTag(value) {
    if (!value) return '';
    const [label, tone] = STATUS_LABELS[value] || [value.replace(/_/g, ' '), ''];
    return `<span class="ic-tag ${tone}">${esc(label)}</span>`;
  }

  function row(label, value) {
    return value ? `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>` : '';
  }

  function cardHtml(e) {
    const kind = kindOf(e);
    const team = teamsOf(e).map((t) => `<span class="ic-tag">${esc(t)}</span>`).join('');
    const sup = (e.supervisors || []).length ? `<span class="ic-tag">Supervisor: ${esc(e.supervisors.join(', '))}</span>` : '';
    const delivery = e.deliveryStatus === 'delivered' && e.deliveryDate
      ? `Delivered ${shortDate(e.deliveryDate)}`
      : '';
    const arrival = e.arrivalDate ? `${shortDate(e.arrivalDate)}${e.arrivalTime ? ` ${e.arrivalTime}` : ''}` : '';
    const equipment = [e.panel, e.inverter, e.battery].filter(Boolean)
      .filter((v, i, a) => a.indexOf(v) === i).join('\n');
    const remarks = [e.installationRemarks, e.groupRemark !== e.installationRemarks ? e.groupRemark : '', e.remarks]
      .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n');
    const notes = (e.notes || []).map((n) => `<div class="ic-note">${esc(n)}</div>`).join('');
    return `<article class="ic-card ${kind}">
      <div class="ic-card-top">
        <div>
          <div class="ic-card-name">${esc(e.customerName)}</div>
          <div class="ic-card-sub">${esc([e.invoiceNumber, e.visitType === 'extra' ? 'Extra visit' : 'Installation'].filter(Boolean).join(' · '))}</div>
        </div>
        ${e.time ? `<span class="ic-card-time">${esc(e.time)}</span>` : ''}
      </div>
      <div class="ic-card-team">${team || '<span class="ic-tag wait">No team yet</span>'}${sup}</div>
      <div class="ic-card-team">${statusTag(e.approvalStatus)}${statusTag(e.deliveryStatus)}</div>
      <dl>
        ${row('Site', e.area || e.location)}
        ${e.area && e.location && e.area !== e.location ? row('Stock from', e.location) : ''}
        ${row('Equipment', equipment)}
        ${row('Delivery', delivery)}
        ${row('Arrival', arrival)}
        ${row('SEDA approved', e.sedaApprovedOn ? shortDate(e.sedaApprovedOn) : '')}
        ${row('Remarks', remarks)}
      </dl>
      ${notes ? `<div class="ic-notes">${notes}</div>` : ''}
    </article>`;
  }

  function renderDay(list) {
    const items = list.filter((e) => e.date === state.selected);
    $('dayTitle').textContent = state.selected ? longDate(state.selected) : '–';
    $('dayCount').textContent = items.length ? `${items.length} ${items.length === 1 ? 'entry' : 'entries'}` : '';
    $('dayList').innerHTML = items.length
      ? items.map(cardHtml).join('')
      : `<div class="ic-empty">${state.search || state.team ? 'Nothing matches the filter on this day.' : 'No installations on this day.'}</div>`;
  }

  function render() {
    const list = visibleEntries();
    renderMonthLabel();
    renderSummary(list);
    renderGrid(list);
    renderDay(list);
  }

  // ---------- data ----------

  async function load() {
    const requestId = ++state.requestId;
    const { start, end } = gridRange(state.month);
    renderMonthLabel();
    $('loadError').classList.add('ic-hidden');
    try {
      const res = await fetch(`/api/v1/installation-calendar?from=${start}&to=${end}`, { credentials: 'same-origin' });
      if (res.status === 401) { window.location.href = '/'; return; }
      const data = await res.json().catch(() => ({}));
      if (requestId !== state.requestId) return;
      if (!res.ok || !data.success) throw new Error(data.error || `Request failed (${res.status})`);
      state.entries = Array.isArray(data.entries) ? data.entries.filter((e) => e && DATE_RE.test(String(e.date))) : [];
      state.entries.forEach((e) => { e.customerName = String(e.customerName || 'Unnamed job'); });
      const warnings = Array.isArray(data.warnings) ? data.warnings : [];
      $('warnings').textContent = warnings.join(' · ');
      $('warnings').classList.toggle('ic-hidden', warnings.length === 0);
      const sync = data.lastScheduleSync || data.plannerUpdatedAt;
      $('syncNote').textContent = sync
        ? `Read-only view of the Installation Schedule. Last schedule sync: ${String(sync).replace('T', ' ').slice(0, 16)}.`
        : 'Read-only view of the Installation Schedule.';
      renderTeamFilter();
      render();
    } catch (err) {
      if (requestId !== state.requestId) return;
      state.entries = [];
      $('loadError').textContent = `Could not load the schedule: ${err.message}`;
      $('loadError').classList.remove('ic-hidden');
      render();
    }
  }

  function goToMonth(month, selected) {
    state.month = month;
    state.selected = selected || (state.today.slice(0, 7) === month ? state.today : `${month}-01`);
    $('grid').innerHTML = '<div class="ic-loading">Loading schedule…</div>';
    load();
  }

  // ---------- events ----------

  function init() {
    goToMonth(state.today.slice(0, 7), state.today);

    $('prevMonth').addEventListener('click', () => goToMonth(shiftMonth(state.month, -1)));
    $('nextMonth').addEventListener('click', () => goToMonth(shiftMonth(state.month, 1)));
    $('todayBtn').addEventListener('click', () => goToMonth(state.today.slice(0, 7), state.today));

    $('grid').addEventListener('click', (ev) => {
      const cell = ev.target.closest('.ic-cell');
      if (!cell) return;
      const date = cell.dataset.date;
      if (date.slice(0, 7) !== state.month) { goToMonth(date.slice(0, 7), date); return; }
      state.selected = date;
      render();
      if (window.matchMedia('(max-width: 1024px)').matches) {
        document.querySelector('.ic-day').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    let searchTimer = null;
    $('searchInput').addEventListener('input', (ev) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { state.search = ev.target.value.trim().toLowerCase(); render(); }, 150);
    });
    $('teamFilter').addEventListener('change', (ev) => { state.team = ev.target.value; render(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
