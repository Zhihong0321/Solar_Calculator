/**
 * TNB Bill Subsidy Promo slider for the Create and Edit invoice pages.
 *
 * RM0.7 per panel per day, 0-60 days, capped at RM1,000 per invoice.
 * The server (src/modules/Invoicing/services/tnbBillSubsidy.js) does the real
 * maths and saves it. This script only shows the estimate and sends the chosen
 * days with the save. Nothing here stops a save.
 *
 * Panel quantity comes from window.currentPanelQty (set when a package loads).
 * Discount budget is NOT used: the subsidy is a TNB promo, not a sales discount.
 */
(function () {
    const RATE_PER_PANEL_PER_DAY = 0.7;
    const MAX_DAYS = 60;
    const MAX_AMOUNT = 1000;
    const PROMO_END_DATE = '2026-12-31';

    const state = {
        days: 0,
        touched: false, // user moved the slider
        loaded: false   // existing subsidy loaded from the server (Edit page)
    };

    function $(id) { return document.getElementById(id); }

    function clampDays(value) {
        const n = Math.round(Number(value));
        if (!Number.isFinite(n) || n < 0) return 0;
        return Math.min(n, MAX_DAYS);
    }

    function panelQty() {
        return Math.max(0, parseInt(window.currentPanelQty, 10) || 0);
    }

    function amountFor(panels, days) {
        const raw = Math.round(panels * days * RATE_PER_PANEL_PER_DAY * 100) / 100;
        return Math.min(raw, MAX_AMOUNT);
    }

    function isPromoActive() {
        // Malaysia time (UTC+8), same rule as the server.
        const myDate = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
        return myDate <= PROMO_END_DATE;
    }

    function invoiceTotal() {
        const text = $('totalAmount')?.textContent || '';
        const n = parseFloat(text.replace(/[^0-9.\-]/g, ''));
        return Number.isFinite(n) ? n : 0;
    }

    function setStatus(text) {
        const el = $('tnbSubsidyStatus');
        if (el) el.textContent = text;
    }

    function render() {
        const panels = panelQty();
        const days = state.days;
        const raw = Math.round(panels * days * RATE_PER_PANEL_PER_DAY * 100) / 100;
        const amount = amountFor(panels, days);
        const capped = raw > MAX_AMOUNT + 0.005;

        const label = $('tnbSubsidyDaysLabel');
        if (label) label.textContent = `${days} day${days === 1 ? '' : 's'}`;

        const formula = $('tnbSubsidyFormula');
        if (formula) {
            formula.textContent = `${panels} panels × ${days} days × RM${RATE_PER_PANEL_PER_DAY.toFixed(2)}`
                + (capped ? ` (capped at RM${MAX_AMOUNT.toLocaleString('en-MY')})` : '');
        }

        const amountEl = $('tnbSubsidyAmountText');
        if (amountEl) amountEl.textContent = `- RM ${amount.toFixed(2)}`;

        const totalsRow = $('tnbSubsidyTotalsRow');
        const netEl = $('tnbSubsidyNetTotal');
        if (totalsRow) totalsRow.classList.toggle('hidden', amount <= 0);
        if (netEl) netEl.textContent = `RM ${Math.max(0, invoiceTotal() - amount).toFixed(2)}`;
        const deductEl = $('tnbSubsidyDeduct');
        if (deductEl) deductEl.textContent = `- RM ${amount.toFixed(2)}`;
    }

    function setDays(value) {
        state.days = clampDays(value);
        state.touched = true;
        const input = $('tnbSubsidyDays');
        if (input && Number(input.value) !== state.days) input.value = String(state.days);
        render();
    }

    /**
     * Days to send with the save.
     * - null  = leave any existing subsidy exactly as it is (slider never set,
     *           or the Edit page could not load the current subsidy).
     * - 0..60 = apply this many days.
     */
    function getDaysForSave() {
        if (!state.touched && !state.loaded) return null;
        return state.days;
    }

    /** Edit page: load the invoice's current subsidy days into the slider. */
    async function loadExisting(invoiceBubbleId) {
        if (!invoiceBubbleId) return;
        try {
            const res = await fetch(`/api/v1/invoice-office/${encodeURIComponent(invoiceBubbleId)}/tnb-bill-subsidy`, { credentials: 'same-origin' });
            const json = await res.json();
            if (!res.ok || !json.success) throw new Error(json.error || 'Failed to load');
            state.loaded = true;
            if (!state.touched) {
                state.days = clampDays(json.data?.days);
                const input = $('tnbSubsidyDays');
                if (input) input.value = String(state.days);
            }
            const amountNote = Number(json.data?.amount) > 0
                ? `Current subsidy on this invoice: RM ${Number(json.data.amount).toFixed(2)}. Saving applies the slider value.`
                : 'No subsidy on this invoice yet. Saving applies the slider value.';
            setStatus(amountNote);
        } catch (err) {
            console.error('[TnbBillSubsidySlider] load existing failed:', err);
            setStatus('Could not load the current subsidy. Saving keeps it unchanged unless you move the slider.');
        }
        render();
    }

    function init() {
        const input = $('tnbSubsidyDays');
        if (input) {
            input.addEventListener('input', () => setDays(input.value));
            input.addEventListener('change', () => setDays(input.value));
        }
        if (!isPromoActive()) {
            setStatus(`Promo period ended ${PROMO_END_DATE}. The slider still saves as chosen.`);
        }
        render();
    }

    window.TnbSubsidySlider = {
        init,
        render,
        setDays,
        loadExisting,
        getDaysForSave,
        refresh: render
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
