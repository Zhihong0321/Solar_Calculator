/* Introducer Hub — sales agent page.
 * Wording rule: the UI says "Introducer" and "Lead" only.
 * Data comes from /api/v1/introducer-hub/* (existing referral/customer/invoice tables).
 * Saves never get refused for content; the server returns warnings, shown as labels.
 */
(() => {
    const API = '/api/v1/introducer-hub';
    const STATUSES = ['Pending', 'Contacted', 'Successful', 'Declined'];
    const DEFAULT_PROJECT_TYPES = ['RESIDENTIAL (2%)', 'SHOP-LOT (2%)', 'FACTORY (1%)', 'OTHERS'];
    const RELATIONSHIPS = ['Friend', 'Family', 'Neighbor', 'Colleague', 'Business Partner', 'Existing Customer', 'Community Contact', 'Other'];
    const STATES = ['Johor', 'Kedah', 'Kelantan', 'Kuala Lumpur', 'Labuan', 'Melaka', 'Negeri Sembilan', 'Pahang', 'Penang', 'Perak', 'Perlis', 'Putrajaya', 'Sabah', 'Sarawak', 'Selangor', 'Terengganu'];
    const BANKS = ['Maybank', 'CIMB Bank', 'Public Bank', 'RHB Bank', 'Hong Leong Bank', 'AmBank', 'Bank Islam', 'Bank Rakyat', 'BSN', 'Alliance Bank', 'Affin Bank', 'OCBC Bank', 'UOB Bank', 'HSBC Bank', 'Standard Chartered', 'Agrobank', 'Bank Muamalat', 'MBSB Bank'];

    const state = {
        introducers: [],
        leads: [],
        options: { statuses: STATUSES, projectTypes: DEFAULT_PROJECT_TYPES, commissionRate: 0.02 },
        tab: 'leads',
        leadFilter: 'all',
        leadSearch: '',
        introFilter: 'all',
        introSearch: '',
        loaded: false
    };

    // ---------- helpers ----------
    const $ = (id) => document.getElementById(id);
    const s = (v) => (v === null || v === undefined ? '' : String(v));
    const esc = (v) => s(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
    const money = (v) => `RM ${num(v).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const date = (v) => { if (!v) return '–'; const d = new Date(v); return Number.isNaN(d.getTime()) ? '–' : d.toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }); };
    const digits = (v) => s(v).replace(/\D/g, '');
    const waNumber = (v) => { const d = digits(v); if (!d) return ''; if (d.startsWith('60')) return d; if (d.startsWith('0')) return `6${d}`; return d; };
    const statusClass = (st) => (STATUSES.includes(st) ? st.toLowerCase() : '');
    const lower = (v) => s(v).toLowerCase();

    function introducerLabel(intro) {
        if (!intro) return 'Unknown Introducer';
        return intro.nameIsPlaceholder ? `Introducer ${intro.phone || ''}`.trim() : (intro.name || intro.phone || 'Unnamed Introducer');
    }

    function leadIntroducerName(lead) {
        const intro = state.introducers.find((i) => i.id === lead.introducerId);
        if (intro) return introducerLabel(intro);
        const name = s(lead.introducerName);
        if (!name || lower(name) === 'referral') return lead.introducerPhone ? `Introducer ${lead.introducerPhone}` : 'Introducer';
        return name;
    }

    async function api(path, options = {}) {
        const res = await fetch(`${API}${path}`, {
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            ...options
        });
        let body = null;
        try { body = await res.json(); } catch (_) { body = null; }
        if (res.status === 401) {
            const err = new Error('Your session has ended. Please sign in again.');
            err.redirect = body && body.redirect;
            throw err;
        }
        if (!res.ok || !body || body.success === false) {
            throw new Error((body && (body.error || body.message)) || `Request failed (${res.status})`);
        }
        return body;
    }

    let toastTimer = null;
    function toast(message, warnings = [], isError = false) {
        const el = $('toast');
        const list = Array.isArray(warnings) ? warnings.filter(Boolean) : [];
        el.innerHTML = `${esc(message)}${list.length ? `<ul>${list.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`;
        el.classList.toggle('error', Boolean(isError));
        el.classList.remove('ih-hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.add('ih-hidden'), list.length ? 9000 : 3500);
    }

    // ---------- sheet ----------
    const sheet = $('sheet');
    function openSheet(title, bodyHtml, footHtml, onMount) {
        $('sheetTitle').textContent = title;
        $('sheetBody').innerHTML = bodyHtml;
        $('sheetFoot').innerHTML = footHtml || '';
        $('sheetFoot').classList.toggle('ih-hidden', !footHtml);
        if (typeof sheet.showModal === 'function') {
            if (!sheet.open) sheet.showModal();
        } else {
            sheet.setAttribute('open', '');
        }
        $('sheetBody').scrollTop = 0;
        if (typeof onMount === 'function') onMount();
    }
    function closeSheet() {
        if (typeof sheet.close === 'function') sheet.close();
        else sheet.removeAttribute('open');
    }
    sheet.addEventListener('click', (e) => {
        if (e.target === sheet || e.target.closest('[data-close]')) closeSheet();
    });

    // ---------- data ----------
    let loadSeq = 0;
    async function load() {
        const seq = ++loadSeq; // a newer load wins; older results are dropped
        try {
            const body = await api('/overview');
            if (seq !== loadSeq) return;
            const data = body.data || {};
            state.introducers = Array.isArray(data.introducers) ? data.introducers : [];
            state.leads = Array.isArray(data.leads) ? data.leads : [];
            if (data.options) {
                state.options = {
                    statuses: Array.isArray(data.options.statuses) && data.options.statuses.length ? data.options.statuses : STATUSES,
                    projectTypes: Array.isArray(data.options.projectTypes) && data.options.projectTypes.length ? data.options.projectTypes : DEFAULT_PROJECT_TYPES,
                    commissionRate: num(data.options.commissionRate) || 0.02
                };
            }
            state.loaded = true;
            $('loadError').classList.add('ih-hidden');
        } catch (err) {
            if (seq !== loadSeq) return;
            const box = $('loadError');
            box.innerHTML = `Could not load your leads: ${esc(err.message)} ${err.redirect ? `<a href="${esc(err.redirect)}">Sign in</a>` : '<button class="ih-btn small" type="button" id="retryLoad">Retry</button>'}`;
            box.classList.remove('ih-hidden');
            const retry = $('retryLoad');
            if (retry) retry.addEventListener('click', () => { box.classList.add('ih-hidden'); load(); });
        }
        render();
    }

    // ---------- render ----------
    function render() {
        renderSummary();
        renderLeads();
        renderIntroducers();
        renderQuotations();
    }

    function renderSummary() {
        const leads = state.leads;
        const successful = leads.filter((l) => l.status === 'Successful');
        $('statLeads').textContent = state.loaded ? leads.length : '–';
        $('statPending').textContent = state.loaded ? leads.filter((l) => l.status === 'Pending').length : '–';
        $('statSuccessful').textContent = state.loaded ? successful.length : '–';
        $('statCommission').textContent = state.loaded ? money(successful.reduce((sum, l) => sum + num(l.commission), 0)) : '–';
        $('countLeads').textContent = state.loaded ? ` ${leads.length}` : '';
        $('countIntroducers').textContent = state.loaded ? ` ${state.introducers.length}` : '';
        $('countQuotations').textContent = state.loaded ? ` ${leads.filter((l) => l.deal).length}` : '';
    }

    function chipHtml(key, label, count, active) {
        return `<button type="button" class="ih-chip" data-key="${esc(key)}" aria-pressed="${active ? 'true' : 'false'}">${esc(label)}${count === null ? '' : ` · ${count}`}</button>`;
    }

    function leadMatchesSearch(lead, q) {
        if (!q) return true;
        const hay = [lead.name, lead.phone, digits(lead.phone), leadIntroducerName(lead), lead.introducerPhone, lead.city, lead.state].map(lower).join(' ');
        return hay.includes(q) || (digits(q) && hay.includes(digits(q)));
    }

    function renderLeads() {
        const chips = [
            ['all', 'All', state.leads.length],
            ...STATUSES.map((st) => [st, st, state.leads.filter((l) => l.status === st).length]),
            ['noquote', 'No quotation', state.leads.filter((l) => !l.deal).length]
        ];
        $('leadChips').innerHTML = chips.map(([k, label, c]) => chipHtml(k, label, c, state.leadFilter === k)).join('');

        if (!state.loaded) return;
        const q = lower(state.leadSearch).trim();
        const list = state.leads.filter((l) => {
            if (state.leadFilter === 'noquote' && l.deal) return false;
            if (STATUSES.includes(state.leadFilter) && l.status !== state.leadFilter) return false;
            return leadMatchesSearch(l, q);
        });

        if (!state.leads.length) {
            $('leadList').innerHTML = '<div class="ih-empty">No Leads yet. Tap <b>Add Lead</b> to submit one for your Introducer.</div>';
            return;
        }
        if (!list.length) {
            $('leadList').innerHTML = '<div class="ih-empty">No Leads match this filter.</div>';
            return;
        }
        $('leadList').innerHTML = list.map(leadCardHtml).join('');
    }

    function contactButtons(phone) {
        const d = digits(phone);
        if (!d) return '';
        const wa = waNumber(phone);
        return `<div class="ih-contact">
            <a class="ih-icon-btn" href="tel:${esc(d)}" title="Call" aria-label="Call ${esc(phone)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg></a>
            ${wa ? `<a class="ih-icon-btn" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener" title="WhatsApp" aria-label="WhatsApp ${esc(phone)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/></svg></a>` : ''}
        </div>`;
    }

    function dealBlock(lead) {
        if (lead.deal) {
            return `<div class="ih-deal"><span>Quotation <strong>${esc(lead.deal.invoiceNumber || lead.deal.invoiceBubbleId)}</strong> · ${esc(lead.deal.status || '–')}</span><strong>${money(lead.deal.totalAmount)}</strong></div>`;
        }
        const possible = Array.isArray(lead.possibleInvoices) ? lead.possibleInvoices.length : 0;
        return `<div class="ih-deal none"><span>No quotation yet</span>${possible ? `<span class="ih-tag warn">${possible} possible match${possible > 1 ? 'es' : ''}</span>` : ''}</div>`;
    }

    /** The Introducer, shown as a highlighted badge on its own line. */
    function introducerBadge(lead) {
        return `<div class="ih-intro-badge">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>
            <span class="ih-intro-badge__label">Introducer</span>
            <span class="ih-intro-badge__name">${esc(leadIntroducerName(lead))}</span>
        </div>`;
    }

    function leadCardHtml(lead) {
        const location = [lead.city, lead.state].filter(Boolean).join(', ');
        const quoteBtn = lead.deal
            ? `<a class="ih-btn" href="/invoice-office?id=${encodeURIComponent(lead.deal.invoiceBubbleId)}">Open quotation</a>`
            : `<a class="ih-btn" href="/select-package?linked_referral=${encodeURIComponent(lead.id)}">Create quotation</a>`;
        return `<article class="ih-card" data-lead="${esc(lead.id)}">
            <div class="ih-card-top">
                <div style="min-width:0">
                    <h3 class="ih-card-title">${esc(lead.name || 'Unnamed lead')}</h3>
                    <p class="ih-card-sub">${esc(lead.phone || 'No phone')}</p>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
                    <span class="ih-pill ${statusClass(lead.status)}">${esc(lead.status || 'Pending')}</span>
                    ${contactButtons(lead.phone)}
                </div>
            </div>
            ${introducerBadge(lead)}
            <div class="ih-meta">
                ${lead.relationship ? `<span>${esc(lead.relationship)}</span>` : ''}
                ${lead.projectType ? `<span>${esc(lead.projectType)}</span>` : ''}
                ${location ? `<span>${esc(location)}</span>` : ''}
                <span>Added ${esc(date(lead.createdAt))}</span>
                ${lead.status === 'Successful' && num(lead.commission) > 0 ? `<span>Commission <b>${money(lead.commission)}</b></span>` : ''}
            </div>
            ${dealBlock(lead)}
            <div class="ih-actions">
                <button class="ih-btn primary" type="button" data-action="status" data-id="${esc(lead.id)}">Update status</button>
                <button class="ih-btn" type="button" data-action="edit-lead" data-id="${esc(lead.id)}">Edit customer</button>
                ${quoteBtn}
            </div>
        </article>`;
    }

    function payoutTag(intro) {
        const missing = (intro.payout && Array.isArray(intro.payout.missing)) ? intro.payout.missing : [];
        if (!missing.length) return '<span class="ih-tag ok">Payout details complete</span>';
        return `<span class="ih-tag warn">Missing: ${esc(missing.join(', '))}</span>`;
    }

    function renderIntroducers() {
        const incomplete = state.introducers.filter((i) => i.payout && i.payout.missing && i.payout.missing.length);
        const chips = [
            ['all', 'All', state.introducers.length],
            ['payout', 'Payout incomplete', incomplete.length],
            ['mine', 'Added by me', state.introducers.filter((i) => i.addedByMe).length],
            ['noleads', 'No leads yet', state.introducers.filter((i) => !(i.stats && i.stats.leads)).length]
        ];
        $('introChips').innerHTML = chips.map(([k, label, c]) => chipHtml(k, label, c, state.introFilter === k)).join('');
        if (!state.loaded) return;

        const q = lower(state.introSearch).trim();
        const list = state.introducers.filter((i) => {
            if (state.introFilter === 'payout' && !(i.payout && i.payout.missing && i.payout.missing.length)) return false;
            if (state.introFilter === 'mine' && !i.addedByMe) return false;
            if (state.introFilter === 'noleads' && i.stats && i.stats.leads) return false;
            if (!q) return true;
            const hay = [i.name, i.phone, digits(i.phone), i.email].map(lower).join(' ');
            return hay.includes(q) || (digits(q) && hay.includes(digits(q)));
        });

        if (!state.introducers.length) {
            $('introList').innerHTML = '<div class="ih-empty">No Introducers yet. Add one, or add a Lead and create the Introducer at the same time.</div>';
            return;
        }
        if (!list.length) {
            $('introList').innerHTML = '<div class="ih-empty">No Introducers match this filter.</div>';
            return;
        }
        $('introList').innerHTML = list.map((i) => `<article class="ih-card clickable" data-intro="${esc(i.id)}" tabindex="0">
            <div class="ih-card-top">
                <div style="min-width:0">
                    <h3 class="ih-card-title">${esc(introducerLabel(i))}</h3>
                    <p class="ih-card-sub">${esc(i.phone || 'No phone')}${i.nameIsPlaceholder ? ' · <span class="ih-tag muted">Name not given</span>' : ''}</p>
                </div>
                ${contactButtons(i.phone)}
            </div>
            <div class="ih-meta">
                <span><b>${num(i.stats && i.stats.leads)}</b> lead${num(i.stats && i.stats.leads) === 1 ? '' : 's'}</span>
                <span><b>${num(i.stats && i.stats.successful)}</b> successful</span>
                <span><b>${num(i.stats && i.stats.deals)}</b> quotations</span>
                <span>Commission <b>${money(i.stats && i.stats.commission)}</b></span>
            </div>
            <div class="ih-meta">${i.removed ? '<span class="ih-tag warn">Removed</span>' : ''}${payoutTag(i)}${i.addedByMe ? '<span class="ih-tag info">Added by me</span>' : ''}</div>
        </article>`).join('');
    }

    function renderQuotations() {
        if (!state.loaded) return;
        const withDeal = state.leads.filter((l) => l.deal)
            .sort((a, b) => new Date(b.deal.createdAt || 0) - new Date(a.deal.createdAt || 0));
        const possible = state.leads.filter((l) => !l.deal && Array.isArray(l.possibleInvoices) && l.possibleInvoices.length);

        let html = '';
        if (!withDeal.length) {
            html += '<div class="ih-empty">No quotations linked to your Introducers\' Leads yet. Open a Lead and tap <b>Create quotation</b>.</div>';
        } else {
            const total = withDeal.reduce((sum, l) => sum + num(l.deal.totalAmount), 0);
            html += `<div class="ih-note info">${withDeal.length} quotation${withDeal.length > 1 ? 's' : ''} linked to an Introducer · total ${money(total)}</div>`;
            html += withDeal.map((l) => `<article class="ih-card">
                <div class="ih-card-top">
                    <div style="min-width:0">
                        <h3 class="ih-card-title">${esc(l.deal.invoiceNumber || l.deal.invoiceBubbleId)}</h3>
                        <p class="ih-card-sub">Lead: ${esc(l.name || 'Unnamed lead')}</p>
                    </div>
                    <strong style="white-space:nowrap">${money(l.deal.totalAmount)}</strong>
                </div>
                ${introducerBadge(l)}
                <div class="ih-meta">
                    <span>Quotation status <b>${esc(l.deal.status || '–')}</b></span>
                    <span>Lead <span class="ih-pill ${statusClass(l.status)}">${esc(l.status)}</span></span>
                    <span>${esc(date(l.deal.createdAt))}</span>
                    ${l.status === 'Successful' && num(l.commission) > 0 ? `<span>Commission <b>${money(l.commission)}</b></span>` : ''}
                </div>
                <div class="ih-actions"><a class="ih-btn" href="/invoice-office?id=${encodeURIComponent(l.deal.invoiceBubbleId)}">Open quotation</a></div>
            </article>`).join('');
        }

        if (possible.length) {
            html += '<h3 class="ih-section-title">Possible matches · not confirmed</h3>';
            html += '<div class="ih-note">These quotations were matched to a Lead by phone or name only. They are not linked. To link one, edit the quotation and choose the Lead under "Assigned Introducer Lead".</div>';
            html += possible.map((l) => `<article class="ih-card">
                <h3 class="ih-card-title">${esc(l.name || 'Unnamed lead')}</h3>
                <p class="ih-card-sub">${esc(l.phone)}</p>
                ${introducerBadge(l)}
                <div class="ih-meta">${l.possibleInvoices.map((p) => `<a class="ih-tag muted" href="/invoice-office?id=${encodeURIComponent(p.invoiceBubbleId)}">${esc(p.invoiceNumber || p.invoiceBubbleId)} · by ${esc(p.matchType || 'match')}</a>`).join('')}</div>
            </article>`).join('');
        }
        $('quoteList').innerHTML = html;
    }

    // ---------- form helpers ----------
    function opt(value, label, selected) {
        return `<option value="${esc(value)}" ${selected ? 'selected' : ''}>${esc(label === undefined ? value : label)}</option>`;
    }
    function selectHtml(id, values, current, placeholder) {
        const list = values.slice();
        if (current && !list.includes(current)) list.push(current);
        return `<select id="${id}">${placeholder !== undefined ? opt('', placeholder, !current) : ''}${list.map((v) => opt(v, v, v === current)).join('')}</select>`;
    }
    function field(label, inner, hint, required = false) {
        const mark = required ? ' <span class="ih-req" aria-hidden="true">*</span>' : '';
        return `<div class="ih-field"><label>${esc(label)}${mark}</label>${inner}${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
    }
    function input(id, value, attrs = '') {
        return `<input id="${id}" value="${esc(value)}" ${attrs}>`;
    }
    function val(id) {
        const el = $(id);
        return el ? el.value.trim() : '';
    }
    function setBusy(btn, busy) {
        if (!btn) return;
        btn.disabled = busy;
        if (busy) { btn.dataset.label = btn.textContent; btn.textContent = 'Saving…'; }
        else if (btn.dataset.label) btn.textContent = btn.dataset.label;
    }

    function leadFieldsHtml(lead = {}) {
        return `<fieldset class="ih-fieldset"><legend>Lead (customer introduced)</legend>
            <p class="hint" style="margin:0;font-size:12px;color:var(--ih-muted)">Only the contact no. is required. Everything else can be added later.</p>
            <div class="ih-row">
                ${field('Lead contact no.', input('fLeadPhone', lead.phone, 'type="tel" inputmode="tel" autocomplete="off" required aria-required="true" placeholder="012 345 6789"'), '<span class="ih-field-error" id="leadPhoneError" role="alert"></span><span id="leadPhoneNote"></span>', true)}
                ${field('Lead name', input('fLeadName', lead.name, 'autocomplete="off" placeholder="Full name"'))}
            </div>
            <div class="ih-row">
                ${field('Relationship to Introducer', selectHtml('fRelationship', RELATIONSHIPS, lead.relationship, 'Select…'))}
                ${field('Project type', selectHtml('fProjectType', state.options.projectTypes, lead.projectType, 'Select…'))}
            </div>
            <div class="ih-row">
                ${field('State', selectHtml('fState', STATES, lead.state, 'Select…'))}
                ${field('City / town', input('fCity', lead.city, 'autocomplete="off"'))}
            </div>
            ${field('Address', input('fAddress', lead.address, 'autocomplete="off"'))}
            <div class="ih-row">
                ${field('Postcode', input('fPostcode', lead.postcode, 'inputmode="numeric" autocomplete="off"'))}
                ${field('Area', input('fArea', lead.area, 'autocomplete="off" placeholder="e.g. Kluang"'))}
            </div>
            <div class="ih-row">
                ${field('Email', input('fEmail', lead.email, 'type="email" autocomplete="off"'))}
                ${field('IC number', input('fIc', lead.icNumber, 'autocomplete="off"'))}
            </div>
            ${field('Remark', input('fRemark', lead.remark, 'autocomplete="off"'))}
        </fieldset>`;
    }

    function collectLeadFields() {
        return {
            name: val('fLeadName'),
            phone: val('fLeadPhone'),
            relationship: val('fRelationship'),
            projectType: val('fProjectType'),
            state: val('fState'),
            city: val('fCity'),
            address: val('fAddress'),
            postcode: val('fPostcode'),
            area: val('fArea'),
            email: val('fEmail'),
            icNumber: val('fIc'),
            remark: val('fRemark')
        };
    }

    /** Lead contact no. is the one compulsory field: at least 9 digits. */
    function requireLeadPhone() {
        const el = $('fLeadPhone');
        const err = $('leadPhoneError');
        const ok = digits(el ? el.value : '').length >= 9;
        if (el) el.classList.toggle('invalid', !ok);
        if (err) err.textContent = ok ? '' : 'Contact no. is required (at least 9 digits).';
        if (!ok && $('leadPhoneNote')) $('leadPhoneNote').innerHTML = '';
        if (!ok && el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        return ok;
    }

    function wireLeadPhoneCheck(excludeId) {
        const phoneEl = $('fLeadPhone');
        if (!phoneEl) return;
        phoneEl.addEventListener('input', () => {
            if (phoneEl.classList.contains('invalid') && digits(phoneEl.value).length >= 9) requireLeadPhone();
        });
        const check = async () => {
            const note = $('leadPhoneNote');
            if (!note) return;
            const phone = phoneEl.value.trim();
            if (digits(phone).length < 9) { note.innerHTML = ''; return; }
            try {
                const q = `?phone=${encodeURIComponent(phone)}${excludeId ? `&exclude=${encodeURIComponent(excludeId)}` : ''}`;
                const body = await api(`/leads/check-phone${q}`);
                const matches = Array.isArray(body.data) ? body.data : [];
                note.innerHTML = matches.length
                    ? `<span class="ih-tag warn">Already introduced ${matches.length}×: ${esc(matches.map((m) => `${m.name || 'lead'} (${m.status || '–'}${m.isMine ? ', yours' : ''})`).join('; '))}. You can still save.</span>`
                    : '<span class="ih-tag ok">New phone number</span>';
            } catch (_) {
                note.innerHTML = '';
            }
        };
        phoneEl.addEventListener('blur', check);
        if (excludeId && phoneEl.value) check();
    }

    // ---------- add / edit lead ----------
    function openAddLead(presetIntroducerId = '') {
        let mode = state.introducers.length ? 'existing' : 'new';
        let selectedIntroducerId = presetIntroducerId || '';
        if (presetIntroducerId) mode = 'existing';

        const body = `<div class="ih-form">
            <fieldset class="ih-fieldset"><legend>Introducer (who introduced this lead)</legend>
                <div class="ih-seg" id="introModeSeg">
                    <button type="button" data-mode="existing">My Introducer</button>
                    <button type="button" data-mode="new">New Introducer</button>
                </div>
                <div id="introExisting">
                    <div class="ih-search"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="introPickSearch" type="search" placeholder="Search name or phone" autocomplete="off"></div>
                    <div class="ih-picklist" id="introPickList" style="margin-top:8px"></div>
                </div>
                <div id="introNew" class="ih-form">
                    <div class="ih-row">
                        ${field('Introducer name', input('fIntroName', '', 'autocomplete="off" placeholder="Full name"'))}
                        ${field('Introducer phone', input('fIntroPhone', '', 'type="tel" inputmode="tel" autocomplete="off" placeholder="012 345 6789"'), 'The number the Introducer uses on WhatsApp.')}
                    </div>
                    <div id="introLookupNote"></div>
                </div>
            </fieldset>
            ${leadFieldsHtml()}
        </div>`;
        const foot = '<button class="ih-btn ghost" type="button" data-close>Cancel</button><button class="ih-btn primary" type="button" id="saveLeadBtn">Save Lead</button>';

        openSheet('Add Lead', body, foot, () => {
            const seg = $('introModeSeg');
            const applyMode = () => {
                seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode ? 'true' : 'false'));
                $('introExisting').classList.toggle('ih-hidden', mode !== 'existing');
                $('introNew').classList.toggle('ih-hidden', mode !== 'new');
            };
            const renderPick = () => {
                const q = lower(val('introPickSearch'));
                const list = state.introducers.filter((i) => {
                    if (!q) return true;
                    const hay = [i.name, i.phone, digits(i.phone)].map(lower).join(' ');
                    return hay.includes(q) || (digits(q) && hay.includes(digits(q)));
                }).slice(0, 50);
                $('introPickList').innerHTML = list.length
                    ? list.map((i) => `<button type="button" class="ih-pick" data-pick="${esc(i.id)}" aria-pressed="${i.id === selectedIntroducerId ? 'true' : 'false'}"><span>${esc(introducerLabel(i))}<br><small>${esc(i.phone)}</small></span><small>${num(i.stats && i.stats.leads)} lead${num(i.stats && i.stats.leads) === 1 ? '' : 's'}</small></button>`).join('')
                    : '<div class="ih-empty" style="padding:14px">No Introducer found. Switch to <b>New Introducer</b>.</div>';
            };
            seg.addEventListener('click', (e) => {
                const b = e.target.closest('button[data-mode]');
                if (!b) return;
                mode = b.dataset.mode;
                applyMode();
            });
            $('introPickSearch').addEventListener('input', renderPick);
            $('introPickList').addEventListener('click', (e) => {
                const b = e.target.closest('[data-pick]');
                if (!b) return;
                selectedIntroducerId = b.dataset.pick;
                renderPick();
            });

            // Find an existing Introducer by phone before creating a new one
            $('fIntroPhone').addEventListener('blur', async () => {
                const note = $('introLookupNote');
                const phone = val('fIntroPhone');
                if (digits(phone).length < 9) { note.innerHTML = ''; return; }
                try {
                    const res = await api(`/introducers/lookup?phone=${encodeURIComponent(phone)}`);
                    const matches = Array.isArray(res.data) ? res.data : [];
                    note.innerHTML = matches.length
                        ? `<div class="ih-note">This phone already belongs to an Introducer. Use it instead of creating a new one:<div class="ih-picklist" style="margin-top:8px">${matches.map((m) => `<button type="button" class="ih-pick" data-use="${esc(m.id)}"><span>${esc(m.nameIsPlaceholder ? `Introducer ${m.phone}` : m.name)}<br><small>${esc(m.phone)}${m.isMine ? ' · yours' : ''}</small></span><small>Use this</small></button>`).join('')}</div></div>`
                        : '<span class="ih-tag ok">New Introducer</span>';
                    note.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => {
                        const match = matches.find((m) => m.id === b.dataset.use);
                        if (match && !state.introducers.some((i) => i.id === match.id)) {
                            state.introducers.unshift({ id: match.id, name: match.name, nameIsPlaceholder: match.nameIsPlaceholder, phone: match.phone, payout: { missing: [] }, stats: { leads: 0 } });
                        }
                        selectedIntroducerId = b.dataset.use;
                        mode = 'existing';
                        $('introPickSearch').value = '';
                        applyMode();
                        renderPick();
                    }));
                } catch (_) { note.innerHTML = ''; }
            });

            wireLeadPhoneCheck('');
            applyMode();
            renderPick();

            $('saveLeadBtn').addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                if (!requireLeadPhone()) return;
                const payload = collectLeadFields();
                const notes = [];
                if (mode === 'existing' && selectedIntroducerId) {
                    payload.introducerId = selectedIntroducerId;
                } else {
                    // No Introducer picked: save anyway with whatever was typed; the server labels a placeholder.
                    payload.introducer = { name: val('fIntroName'), phone: val('fIntroPhone') };
                    if (mode === 'existing') notes.push('No Introducer was picked, so a placeholder Introducer was created. Open it under Introducers to fill in the details.');
                }
                setBusy(btn, true);
                try {
                    const res = await api('/leads', { method: 'POST', body: JSON.stringify(payload) });
                    closeSheet();
                    toast('Lead saved and assigned to you.', [...notes, ...(res.warnings || [])]);
                    state.tab = 'leads';
                    state.leadFilter = 'all';
                    syncTabs();
                    await load();
                } catch (err) {
                    toast(`Could not save: ${err.message}`, [], true);
                } finally {
                    setBusy(btn, false);
                }
            });
        });
    }

    function openEditLead(leadId) {
        const lead = state.leads.find((l) => l.id === leadId);
        if (!lead) return;
        const syncNote = lead.deal
            ? `Saving also updates the customer on quotation <b>${esc(lead.deal.invoiceNumber || lead.deal.invoiceBubbleId)}</b> (name, phone, email, IC, address).`
            : 'Saving updates this Lead and its customer record.';
        const body = `<div class="ih-form">
            <div class="ih-note info">Introducer: <b>${esc(leadIntroducerName(lead))}</b><br>${syncNote}</div>
            ${leadFieldsHtml(lead)}
        </div>`;
        const foot = '<button class="ih-btn ghost" type="button" data-close>Cancel</button><button class="ih-btn primary" type="button" id="saveEditLeadBtn">Save changes</button>';
        openSheet('Edit Lead & customer', body, foot, () => {
            wireLeadPhoneCheck(lead.id);
            $('saveEditLeadBtn').addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                if (!requireLeadPhone()) return;
                const payload = collectLeadFields();
                setBusy(btn, true);
                try {
                    const res = await api(`/leads/${encodeURIComponent(lead.id)}`, { method: 'PUT', body: JSON.stringify(payload) });
                    closeSheet();
                    const upd = (res.data && res.data.updated) || {};
                    toast(upd.quotationCustomer ? 'Lead and quotation customer updated.' : 'Lead updated.', res.warnings);
                    await load();
                } catch (err) {
                    toast(`Could not save: ${err.message}`, [], true);
                } finally {
                    setBusy(btn, false);
                }
            });
        });
    }

    // ---------- status ----------
    function openStatus(leadId) {
        const lead = state.leads.find((l) => l.id === leadId);
        if (!lead) return;
        let status = STATUSES.includes(lead.status) ? lead.status : 'Pending';
        const rate = state.options.commissionRate || 0.02;
        const body = `<div class="ih-form">
            <div class="ih-note info"><b>${esc(lead.name || 'Unnamed lead')}</b> · Introducer ${esc(leadIntroducerName(lead))}</div>
            ${field('Status', `<div class="ih-seg" id="statusSeg">${STATUSES.map((st) => `<button type="button" data-status="${st}">${st}</button>`).join('')}</div>`)}
            <div id="dealBox">
                ${field('Deal value (RM)', input('fDealValue', num(lead.dealValue) > 0 ? num(lead.dealValue) : (lead.deal ? num(lead.deal.totalAmount) || '' : ''), 'type="number" inputmode="decimal" min="0" step="0.01"'), `<span id="commissionPreview"></span>`)}
            </div>
        </div>`;
        const foot = '<button class="ih-btn ghost" type="button" data-close>Cancel</button><button class="ih-btn primary" type="button" id="saveStatusBtn">Save status</button>';
        openSheet('Update Lead status', body, foot, () => {
            const seg = $('statusSeg');
            const preview = () => {
                const v = num(val('fDealValue'));
                $('commissionPreview').textContent = v > 0
                    ? `Introducer commission ${Math.round(rate * 100)}% = ${money(Math.round(v * rate * 100) / 100)}`
                    : 'Enter the deal value to work out the Introducer commission.';
            };
            const apply = () => {
                seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.status === status ? 'true' : 'false'));
                $('dealBox').classList.toggle('ih-hidden', status !== 'Successful');
                preview();
            };
            seg.addEventListener('click', (e) => {
                const b = e.target.closest('button[data-status]');
                if (!b) return;
                status = b.dataset.status;
                apply();
            });
            $('fDealValue').addEventListener('input', preview);
            apply();

            $('saveStatusBtn').addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                const payload = { status };
                if (status === 'Successful') payload.dealValue = num(val('fDealValue')) || null;
                setBusy(btn, true);
                try {
                    const res = await api(`/leads/${encodeURIComponent(lead.id)}/status`, { method: 'PUT', body: JSON.stringify(payload) });
                    closeSheet();
                    toast(`Status set to ${status}.`, res.warnings);
                    await load();
                } catch (err) {
                    toast(`Could not save: ${err.message}`, [], true);
                } finally {
                    setBusy(btn, false);
                }
            });
        });
    }

    // ---------- introducer ----------
    function introducerFormHtml(intro = {}) {
        const p = intro.payout || {};
        return `<div class="ih-form">
            <fieldset class="ih-fieldset"><legend>Introducer</legend>
                <div class="ih-row">
                    ${field('Name', input('fIName', intro.nameIsPlaceholder ? '' : intro.name, 'autocomplete="off" placeholder="Full name"'))}
                    ${field('Phone', input('fIPhone', intro.phone, 'type="tel" inputmode="tel" autocomplete="off" placeholder="012 345 6789"'), intro.id ? 'The number the Introducer logs in with on WhatsApp. Change it only if it is wrong.' : 'The number the Introducer uses on WhatsApp.')}
                </div>
                <div id="introPhoneNote"></div>
                <div class="ih-row">
                    ${field('Email', input('fIEmail', intro.email, 'type="email" autocomplete="off"'))}
                    ${field('Address', input('fIAddress', intro.address, 'autocomplete="off"'))}
                </div>
            </fieldset>
            <fieldset class="ih-fieldset"><legend>Payout details (for commission)</legend>
                <div class="ih-row">
                    ${field('Bank', `${input('fIBank', p.bank, 'list="bankList" autocomplete="off" placeholder="e.g. Maybank"')}<datalist id="bankList">${BANKS.map((b) => `<option value="${esc(b)}">`).join('')}</datalist>`)}
                    ${field('Account holder name', input('fIHolder', p.accountHolder, 'autocomplete="off"'))}
                </div>
                ${field('Account number', input('fIAccount', p.accountNumber, 'inputmode="numeric" autocomplete="off"'))}
                <div class="ih-row">
                    ${field('IC number', input('fIIc', p.icNumber, 'autocomplete="off"'))}
                    ${field('TIN (tax number)', input('fITin', p.tin, 'autocomplete="off"'))}
                </div>
            </fieldset>
        </div>`;
    }

    function collectIntroducerFields() {
        return {
            name: val('fIName'),
            phone: val('fIPhone'),
            email: val('fIEmail'),
            address: val('fIAddress'),
            bank: val('fIBank'),
            accountHolder: val('fIHolder'),
            accountNumber: val('fIAccount'),
            icNumber: val('fIIc'),
            tin: val('fITin')
        };
    }

    function openIntroducerForm(introId = '') {
        const intro = introId ? state.introducers.find((i) => i.id === introId) : null;
        const foot = `<button class="ih-btn ghost" type="button" data-close>Cancel</button><button class="ih-btn primary" type="button" id="saveIntroBtn">${intro ? 'Save changes' : 'Save Introducer'}</button>`;
        openSheet(intro ? 'Edit Introducer' : 'New Introducer', introducerFormHtml(intro || {}), foot, () => {
            if (!intro) {
                $('fIPhone').addEventListener('blur', async () => {
                    const note = $('introPhoneNote');
                    const phone = val('fIPhone');
                    if (digits(phone).length < 9) { note.innerHTML = ''; return; }
                    try {
                        const res = await api(`/introducers/lookup?phone=${encodeURIComponent(phone)}`);
                        const matches = Array.isArray(res.data) ? res.data : [];
                        note.innerHTML = matches.length
                            ? `<div class="ih-note">An Introducer with this phone already exists: ${esc(matches.map((m) => (m.nameIsPlaceholder ? m.phone : m.name) + (m.isMine ? ' (yours)' : '')).join('; '))}. Saving creates a second record. To use the existing one, add a Lead and pick it there.</div>`
                            : '<span class="ih-tag ok">New Introducer</span>';
                    } catch (_) { note.innerHTML = ''; }
                });
            }
            $('saveIntroBtn').addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                const payload = collectIntroducerFields();
                if (intro && !payload.name) delete payload.name; // keep current name when left blank
                setBusy(btn, true);
                try {
                    const res = intro
                        ? await api(`/introducers/${encodeURIComponent(intro.id)}`, { method: 'PUT', body: JSON.stringify(payload) })
                        : await api('/introducers', { method: 'POST', body: JSON.stringify(payload) });
                    toast(intro ? 'Introducer updated.' : 'Introducer saved.', res.warnings);
                    await load();
                    const id = intro ? intro.id : (res.data && res.data.id);
                    if (id) openIntroducerDetail(id); else closeSheet();
                } catch (err) {
                    toast(`Could not save: ${err.message}`, [], true);
                } finally {
                    setBusy(btn, false);
                }
            });
        });
    }

    /** Soft delete: the Introducer and your Leads from them are marked removed, nothing is erased. */
    function openRemoveIntroducer(introId) {
        const intro = state.introducers.find((i) => i.id === introId);
        if (!intro) return;
        const myLeads = state.leads.filter((l) => l.introducerId === intro.id);
        const withQuote = myLeads.filter((l) => l.deal).length;
        const body = `<div class="ih-form">
            <p style="margin:0">Remove <b>${esc(introducerLabel(intro))}</b>${intro.phone ? ` (${esc(intro.phone)})` : ''}?</p>
            <div class="ih-note">
                This also removes <b>${myLeads.length}</b> of your Lead${myLeads.length === 1 ? '' : 's'} from this Introducer.${withQuote ? ` ${withQuote} of them ${withQuote === 1 ? 'has a quotation; the quotation itself is not touched' : 'have quotations; the quotations themselves are not touched'}.` : ''}
                <ul>
                    <li>It is a soft delete: the records are kept and marked as removed, so they can be restored.</li>
                    <li>Leads that belong to other agents stay active.</li>
                </ul>
            </div>
        </div>`;
        const foot = '<button class="ih-btn ghost" type="button" data-close>Cancel</button><button class="ih-btn danger-solid" type="button" id="confirmRemoveIntroBtn">Remove</button>';
        openSheet('Remove Introducer', body, foot, () => {
            $('confirmRemoveIntroBtn').addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                setBusy(btn, true);
                try {
                    const res = await api(`/introducers/${encodeURIComponent(intro.id)}`, { method: 'DELETE' });
                    closeSheet();
                    const d = res.data || {};
                    toast(`Introducer removed${d.leadsRemoved ? ` with ${d.leadsRemoved} Lead${d.leadsRemoved === 1 ? '' : 's'}` : ''}.`, res.warnings);
                    await load();
                } catch (err) {
                    toast(`Could not remove: ${err.message}`, [], true);
                } finally {
                    setBusy(btn, false);
                }
            });
        });
    }

    function openIntroducerDetail(introId) {
        const intro = state.introducers.find((i) => i.id === introId);
        if (!intro) { closeSheet(); return; }
        const p = intro.payout || {};
        const leads = state.leads.filter((l) => l.introducerId === intro.id);
        const deals = leads.filter((l) => l.deal);
        const dash = (v) => (s(v) ? esc(v) : '<span style="color:var(--ih-faint)">–</span>');
        const body = `<div class="ih-form">
            <div class="ih-card-top">
                <div>
                    <p class="ih-card-sub">${esc(intro.phone || 'No phone')}${intro.email ? ` · ${esc(intro.email)}` : ''}</p>
                    <div class="ih-meta" style="margin-top:6px">${intro.removed ? '<span class="ih-tag warn">Removed</span>' : ''}${payoutTag(intro)}${intro.nameIsPlaceholder ? '<span class="ih-tag muted">Name not given</span>' : ''}</div>
                </div>
                ${contactButtons(intro.phone)}
            </div>
            <div class="ih-summary" style="grid-template-columns:repeat(3,minmax(0,1fr));margin:0">
                <div class="ih-stat"><div class="ih-stat-label">Leads</div><div class="ih-stat-value">${num(intro.stats && intro.stats.leads)}</div></div>
                <div class="ih-stat"><div class="ih-stat-label">Successful</div><div class="ih-stat-value">${num(intro.stats && intro.stats.successful)}</div></div>
                <div class="ih-stat"><div class="ih-stat-label">Commission</div><div class="ih-stat-value money">${money(intro.stats && intro.stats.commission)}</div></div>
            </div>
            <fieldset class="ih-fieldset"><legend>Payout details</legend>
                <dl class="ih-kv">
                    <dt>Bank</dt><dd>${dash(p.bank)}</dd>
                    <dt>Account holder</dt><dd>${dash(p.accountHolder)}</dd>
                    <dt>Account number</dt><dd>${dash(p.accountNumber)}</dd>
                    <dt>IC number</dt><dd>${dash(p.icNumber)}</dd>
                    <dt>TIN</dt><dd>${dash(p.tin)}</dd>
                    <dt>Address</dt><dd>${dash(intro.address)}</dd>
                </dl>
            </fieldset>
            <h3 class="ih-section-title" style="margin-top:4px">Leads from this Introducer</h3>
            ${leads.length ? `<div class="ih-list">${leads.map((l) => `<div class="ih-pick" data-goto-lead="${esc(l.id)}"><span>${esc(l.name || 'Unnamed lead')}<br><small>${esc(l.phone)} · ${esc(date(l.createdAt))}</small></span><span class="ih-pill ${statusClass(l.status)}">${esc(l.status)}</span></div>`).join('')}</div>` : '<div class="ih-empty" style="padding:16px">No Leads yet.</div>'}
            <h3 class="ih-section-title">Quotations</h3>
            ${deals.length ? `<div class="ih-list">${deals.map((l) => `<a class="ih-pick" style="text-decoration:none" href="/invoice-office?id=${encodeURIComponent(l.deal.invoiceBubbleId)}"><span>${esc(l.deal.invoiceNumber || l.deal.invoiceBubbleId)}<br><small>${esc(l.name)} · ${esc(l.deal.status || '–')}</small></span><strong>${money(l.deal.totalAmount)}</strong></a>`).join('')}</div>` : '<div class="ih-empty" style="padding:16px">No quotations yet.</div>'}
        </div>`;
        const foot = '<button class="ih-btn danger" type="button" id="removeIntroBtn">Remove</button><button class="ih-btn" type="button" id="editIntroBtn">Edit details</button><button class="ih-btn primary" type="button" id="addLeadForIntroBtn">+ Add Lead</button>';
        openSheet(introducerLabel(intro), body, foot, () => {
            $('removeIntroBtn').addEventListener('click', () => openRemoveIntroducer(intro.id));
            $('editIntroBtn').addEventListener('click', () => openIntroducerForm(intro.id));
            $('addLeadForIntroBtn').addEventListener('click', () => openAddLead(intro.id));
            $('sheetBody').querySelectorAll('[data-goto-lead]').forEach((el) => el.addEventListener('click', () => {
                closeSheet();
                state.tab = 'leads';
                state.leadFilter = 'all';
                state.leadSearch = '';
                $('leadSearch').value = '';
                syncTabs();
                render();
                const card = document.querySelector(`[data-lead="${CSS.escape(el.dataset.gotoLead)}"]`);
                if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); card.style.outline = '2px solid var(--ih-accent)'; setTimeout(() => { card.style.outline = ''; }, 1800); }
            }));
        });
    }

    // ---------- [?] guide (EN / 中文) ----------
    // Keep it short: 5 steps + 1 tip. Button names stay in English because the buttons are English.
    const GUIDE = {
        en: {
            title: 'How it works',
            steps: [
                '<b>Introducer</b> = the person who brings you customers. <b>Lead</b> = the customer they introduce.',
                'Tap <b>Add Lead</b>, pick the Introducer (or add a new one), and type the lead\'s phone. Only the phone is required.',
                'Call or WhatsApp the lead, then tap <b>Update status</b>.',
                'Ready to quote? Tap <b>Create quotation</b>. It is linked to the Introducer automatically.',
                'Deal closed? Set status to <b>Successful</b> and enter the deal value. The Introducer\'s 2% commission is worked out for you.'
            ],
            tip: 'Tip: fill in the Introducer\'s bank details so the commission can be paid.',
            ok: 'Got it'
        },
        zh: {
            title: '使用说明',
            steps: [
                '<b>介绍人 (Introducer)</b> = 帮你介绍客户的人。<b>Lead</b> = 介绍人带来的客户。',
                '点 <b>Add Lead</b>，选择介绍人（或新增），输入客户电话。只有电话是必填。',
                '打电话或 WhatsApp 客户，然后点 <b>Update status</b> 更新进度。',
                '要报价？点 <b>Create quotation</b>，报价单会自动连接到介绍人。',
                '成交了？把状态改成 <b>Successful</b> 并填写成交金额，系统会自动算出介绍人 2% 佣金。'
            ],
            tip: '小提示：填好介绍人的银行资料，佣金才能发放。',
            ok: '明白了'
        }
    };
    const GUIDE_LANG_KEY = 'ihGuideLang';
    const GUIDE_SEEN_KEY = 'ihGuideSeen';
    const store = {
        get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
        set(k, v) { try { window.localStorage.setItem(k, v); } catch (_) { /* private mode: ignore */ } }
    };

    function openGuide(lang) {
        const saved = store.get(GUIDE_LANG_KEY);
        const browserZh = /^zh/i.test(navigator.language || '');
        const current = GUIDE[lang] ? lang : (GUIDE[saved] ? saved : (browserZh ? 'zh' : 'en'));
        store.set(GUIDE_LANG_KEY, current);
        store.set(GUIDE_SEEN_KEY, '1');
        const g = GUIDE[current];
        const body = `<div class="ih-form">
            <div class="ih-seg" id="guideLang">
                <button type="button" data-lang="en" aria-pressed="${current === 'en'}">English</button>
                <button type="button" data-lang="zh" aria-pressed="${current === 'zh'}">中文</button>
            </div>
            <ol class="ih-guide-steps">${g.steps.map((step) => `<li><span>${step}</span></li>`).join('')}</ol>
            <div class="ih-note info">${esc(g.tip)}</div>
        </div>`;
        const foot = `<button class="ih-btn primary" type="button" data-close>${esc(g.ok)}</button>`;
        openSheet(g.title, body, foot, () => {
            $('guideLang').addEventListener('click', (e) => {
                const b = e.target.closest('button[data-lang]');
                if (b && b.dataset.lang !== current) openGuide(b.dataset.lang);
            });
        });
    }

    // ---------- tabs & events ----------
    function syncTabs() {
        document.querySelectorAll('.ih-tab').forEach((t) => t.setAttribute('aria-selected', t.dataset.tab === state.tab ? 'true' : 'false'));
        ['leads', 'introducers', 'quotations'].forEach((t) => $(`tab-${t}`).classList.toggle('ih-hidden', t !== state.tab));
    }

    document.querySelector('.ih-tabs').addEventListener('click', (e) => {
        const t = e.target.closest('.ih-tab');
        if (!t) return;
        state.tab = t.dataset.tab;
        syncTabs();
    });
    $('leadChips').addEventListener('click', (e) => {
        const c = e.target.closest('.ih-chip');
        if (!c) return;
        state.leadFilter = c.dataset.key;
        renderLeads();
    });
    $('introChips').addEventListener('click', (e) => {
        const c = e.target.closest('.ih-chip');
        if (!c) return;
        state.introFilter = c.dataset.key;
        renderIntroducers();
    });
    $('leadSearch').addEventListener('input', (e) => { state.leadSearch = e.target.value; renderLeads(); });
    $('introSearch').addEventListener('input', (e) => { state.introSearch = e.target.value; renderIntroducers(); });
    $('leadList').addEventListener('click', (e) => {
        const b = e.target.closest('[data-action]');
        if (!b) return;
        if (b.dataset.action === 'status') openStatus(b.dataset.id);
        if (b.dataset.action === 'edit-lead') openEditLead(b.dataset.id);
    });
    $('introList').addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const card = e.target.closest('[data-intro]');
        if (card) openIntroducerDetail(card.dataset.intro);
    });
    $('introList').addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        const card = e.target.closest('[data-intro]');
        if (card) openIntroducerDetail(card.dataset.intro);
    });
    $('addLeadFab').addEventListener('click', () => openAddLead(''));
    $('addIntroducerBtn').addEventListener('click', () => openIntroducerForm(''));
    $('helpBtn').addEventListener('click', () => openGuide());

    window.IntroducerHub = { reload: load, state };
    window.openAddIntroducerLead = () => openAddLead(''); // mobile shell "Add Lead" button
    syncTabs();
    render();
    load();
    // First visit only: show the guide once (afterwards it lives behind the [?] button).
    if (!store.get(GUIDE_SEEN_KEY)) setTimeout(() => { if (!sheet.open) openGuide(); }, 600);
})();
