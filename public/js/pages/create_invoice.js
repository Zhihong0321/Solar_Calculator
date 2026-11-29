// EPP Rate Configuration
/**
 * @ai_context
 * SOURCE OF TRUTH WARNING:
 * This EPP_RATES object is currently the MASTER definition for bank rates.
 * It is NOT synced with the backend. Any changes to rates must be updated here manually.
 * Future Refactor: Move to database/system_parameters.
 */
const EPP_RATES = {
    "Maybank": { 6: 2.50, 12: 3.50, 24: 5.50, 36: 6.00, 48: 8.00, 60: 10.00 },
    "Public Bank": { 6: 2.50, 12: 3.50, 18: 4.00, 24: 5.50, 36: 6.00, 48: 8.00, 60: 10.00 },
    "Hong Leong Bank": { 12: 3.50, 24: 5.50, 36: 6.00, 48: 8.00, 60: 10.00 },
    "CIMB": { 6: 2.50, 12: 3.50 },
    "AM Bank": { 24: 7.00, 36: 9.00 },
    "UOB": { 6: 2.50, 12: 3.50, 24: 5.50, 48: 8.50, 68: 11.50 },
    "OCBC": { 6: 4.00, 12: 5.00, 18: 6.00, 24: 7.00, 36: 8.00, 48: 9.00 }
};

// ============================================
// CUSTOMER MANAGER INTEGRATION
// ============================================
// CustomerManager is loaded from /js/components/customerManager.js
// Initialize it in DOMContentLoaded for inline mode

const MICRO_INVERTER_MODELS = [
    { id: 'mi_s2', name: 'SAJ M2-1.0K S2 Micro Inverter', price: 700, originalPrice: 1000, productId: '1712027911264x544501973692448800' },
    { id: 'mi_s4', name: 'SAJ M2-1.8K S4 Micro Inverter', price: 1300, originalPrice: 1500, productId: '1712027846244x376551508591509500' }
];
const BATTERY_PRODUCT_REF = '1776182988047x800815659516747800';
const BATTERY_PRODUCT_NAME = 'B3-16.0-LV Battery';
const BATTERY_MODULE_SIZE_KWH = 16;
const BATTERY_UNIT_PRICE = 8000;
const BALLAST_UNIT_PRICE = 160;
let ATS_ADDON_PRICE = 1200;
const ATS_ADDON_DESCRIPTION = 'ADD ON ATS';
const ATS_DEFAULT_QTY = 1;
const SURIA_REBATE_AMOUNT = 3000;

function formatAtsPrice(price) {
    const numeric = Number(price);
    if (Number.isInteger(numeric)) return numeric.toLocaleString();
    return numeric.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function applyAtsAddonPrice(price) {
    const numeric = Number(price);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    ATS_ADDON_PRICE = numeric;
    const formatted = formatAtsPrice(numeric);
    const card = document.getElementById('atsCardPriceText');
    if (card) card.textContent = `Add RM ${formatted} per ATS unit.`;
    const bannerTitle = document.getElementById('atsBannerTitle');
    if (bannerTitle) bannerTitle.textContent = `ADD ON ATS — RM ${formatted}`;
    const bannerDetail = document.getElementById('atsBannerDetail');
    if (bannerDetail) bannerDetail.textContent = `Hybrid Inverter package. Tick to include ADD ON ATS (RM ${formatted}) as an invoice item.`;
    updateAtsHelpText();
}

async function loadAtsAddonPrice() {
    try {
        const res = await fetch('/api/v1/settings/ats-addon-price');
        const json = await res.json();
        if (json && json.success && json.data) applyAtsAddonPrice(json.data.price);
    } catch (err) {
        console.warn('[ATS] Unable to load add-on price:', err);
    }
}

function showSuriaTncPopup() {
    const p = document.createElement('div');
    p.className = 'fixed inset-0 z-[10001] flex items-center justify-center p-4';
    p.style.background = 'rgba(0,0,0,0.4)';
    p.style.backdropFilter = 'blur(4px)';
    p.onclick = function(e) { if (e.target === p) p.remove(); };
    p.innerHTML = `
        <div class="w-full max-w-xl bg-white border border-slate-200 rounded-2xl p-6 shadow-2xl">
            <div class="flex justify-between items-center mb-4">
                <h3 class="text-sm font-bold uppercase tracking-wide">SuRIA — Terms & Conditions</h3>
                <button onclick="this.closest('.fixed').remove()" class="text-2xl leading-none">&times;</button>
            </div>
            <div class="border-t pt-4 text-sm text-slate-700 space-y-2 max-h-[60vh] overflow-y-auto">
                <p><b>Target Audience:</b> Individual domestic low voltage (LV) consumers only.</p>
                <p><b>Nationality:</b> Must be a Malaysian citizen.</p>
                <p><b>Prerequisite:</b> Must be registered under Solar ATAP programme.</p>
                <p><b>Operational Approval:</b> Must have commenced operations with TNB.</p>
                <p><b>Rebate Quantum:</b> RM600 per 1kWac, capped at RM3,000 (5kWac max).</p>
                <p><b>Claim Limit:</b> One (1) rebate per eligible individual.</p>
                <p><b>Timeline:</b> Begins June 1, 2026. Systems must commence by Dec 31, 2026.</p>
                <p><b>Quota:</b> 250MW cumulative capacity or RM150 million total. First-come, first-served.</p>
                <p><b>Penalty:</b> Abuse of the system will result in blacklisting from future incentive programmes.</p>
            </div>
            <button onclick="this.closest('.fixed').remove()" class="mt-4 w-full bg-slate-900 text-white py-3 rounded-xl text-xs font-bold uppercase tracking-wide">Close</button>
        </div>
    `;
    document.body.appendChild(p);
}
let loadedPromotionSelections = {
    earnNowApplied: false,
    earthMonthApplied: false,
    parentsDayApplied: false,
    suriaRebateApplied: false
};

// Read micro inverter qty inputs and return items with qty > 0
function getMicroInverterItems() {
    const items = [];
    MICRO_INVERTER_MODELS.forEach(model => {
        const qtyInput = document.getElementById(`${model.id}_qty`);
        const qty = parseInt(qtyInput?.value) || 0;
        if (qty > 0) {
            items.push({
                description: `${model.name} (RM${model.originalPrice.toLocaleString()} → RM${model.price.toLocaleString()})`,
                qty: qty,
                unit_price: model.price,
                total_price: qty * model.price,
                item_kind: 'micro_inverter',
                linked_product: model.productId
            });
        }
    });
    return items;
}

function getCurrentPanelQty() {
    return Math.max(0, parseInt(window.currentPanelQty, 10) || 0);
}

function updateBallastLimitText() {
    const limitText = document.getElementById('ballastLimitText');
    const ballastInput = document.getElementById('ballastQty');
    const maxBallast = getCurrentPanelQty();

    if (ballastInput) {
        ballastInput.max = String(maxBallast);
    }

    if (limitText) {
        limitText.textContent = `Default: 0 ballast. Max: ${maxBallast} ballast.`;
    }
}

function setBallastQty(value) {
    const ballastInput = document.getElementById('ballastQty');
    if (!ballastInput) return 0;

    const normalizedQty = Math.max(0, Math.min(parseInt(value, 10) || 0, getCurrentPanelQty()));
    ballastInput.value = String(normalizedQty);
    updateBallastLimitText();
    return normalizedQty;
}

function getBallastQty() {
    const ballastInput = document.getElementById('ballastQty');
    if (!ballastInput) return 0;

    return setBallastQty(ballastInput.value);
}

function getBallastItem() {
    const qty = getBallastQty();
    if (qty <= 0) return null;

    return {
        description: `Upgrade ${qty} panel with Ballast System.`,
        qty: qty,
        unit_price: BALLAST_UNIT_PRICE,
        total_price: qty * BALLAST_UNIT_PRICE,
        item_kind: 'ballast'
    };
}

function updateAtsHelpText() {
    const helpText = document.getElementById('atsHelpText');
    const atsToggle = document.getElementById('atsEnabled');
    const qty = Math.max(0, parseInt(document.getElementById('atsQty')?.value, 10) || 0);

    if (atsToggle) {
        atsToggle.checked = qty > 0;
    }

    if (helpText) {
        helpText.textContent = qty > 0
            ? `${qty} unit${qty === 1 ? '' : 's'} × RM ${ATS_ADDON_PRICE} = RM ${(qty * ATS_ADDON_PRICE).toLocaleString()}.`
            : `Not added. Tick to add ${ATS_DEFAULT_QTY} unit.`;
    }
}

function setAtsQty(value) {
    const atsInput = document.getElementById('atsQty');
    if (!atsInput) return 0;

    const normalizedQty = Math.max(0, parseInt(value, 10) || 0);
    atsInput.value = String(normalizedQty);
    updateAtsHelpText();
    return normalizedQty;
}

function getAtsQty() {
    const atsInput = document.getElementById('atsQty');
    if (!atsInput) return 0;

    return setAtsQty(atsInput.value);
}

function getAtsItem() {
    const qty = getAtsQty();
    if (qty <= 0) return null;

    return {
        description: ATS_ADDON_DESCRIPTION,
        qty: qty,
        unit_price: ATS_ADDON_PRICE,
        total_price: qty * ATS_ADDON_PRICE,
        item_kind: 'ats'
    };
}

function wireAtsSection() {
    const atsToggle = document.getElementById('atsEnabled');
    const atsInput = document.getElementById('atsQty');

    const afterAtsChange = () => {
        // The ATS card and the hybrid ATS banner must never both emit an ATS line.
        if (getAtsQty() > 0 && hasATSInManualItems()) {
            manualItems = manualItems.filter(item => !isATSItem(item));
            renderManualItems();
        }
        syncATSAddonBanner();
        updateInvoicePreview();
    };

    if (atsToggle) {
        atsToggle.addEventListener('change', () => {
            setAtsQty(atsToggle.checked ? ATS_DEFAULT_QTY : 0);
            afterAtsChange();
        });
    }

    if (atsInput) {
        atsInput.addEventListener('input', afterAtsChange);
        atsInput.addEventListener('change', afterAtsChange);
    }

    updateAtsHelpText();
}

function isBallastItem(item) {
    if (!item) return false;

    const description = String(item.description || '').trim();
    const qty = parseInt(item.qty, 10) || 0;
    const unitPrice = parseFloat(item.unit_price) || 0;
    const totalPrice = parseFloat(item.total_price) || parseFloat(item.amount) || 0;

    return /Upgrade\s+\d+\s+panel\s+with\s+Ballast\s+System\.?/i.test(description)
        && qty > 0
        && (Math.abs(unitPrice - BALLAST_UNIT_PRICE) < 0.01 || Math.abs(totalPrice - (qty * BALLAST_UNIT_PRICE)) < 0.01);
}

function isATSItem(item) {
    if (!item) return false;
    return String(item.description || '').trim().toUpperCase().includes('ADD ON ATS')
        || String(item.description || '').trim().toUpperCase() === 'ATS';
}

function isHybridPackage(packageName) {
    const name = String(packageName || '').toUpperCase();
    return name.includes('HYBRID') || name.includes('HYBIRD');
}

function hasATSInManualItems() {
    return manualItems.some(item => isATSItem(item));
}

function syncATSAddonBanner() {
    const banner = document.getElementById('atsAddonBanner');
    const checkbox = document.getElementById('atsAddonCheckbox');
    if (!banner || !checkbox) return;

    const packageName = document.getElementById('packageName')?.value || '';
    const isHybrid = isHybridPackage(packageName);
    const alreadyHasATS = hasATSInManualItems() || getAtsQty() > 0;

    if (isHybrid && !alreadyHasATS) {
        banner.classList.remove('hidden');
        checkbox.checked = false;
    } else {
        banner.classList.add('hidden');
        checkbox.checked = false;
    }
}

function onATSAddonToggle(checked) {
    // Remove any existing ATS item first
    manualItems = manualItems.filter(item => !isATSItem(item));

    if (checked) {
        setAtsQty(0);
        manualItems.push({
            id: 'item_ats_addon',
            description: ATS_ADDON_DESCRIPTION,
            qty: 1,
            unit_price: ATS_ADDON_PRICE,
            linked_product: null
        });
    }

    renderManualItems();
    updateInvoicePreview();
}

function getAdditionalInvoiceItems() {
    const items = manualItems
        .filter(item => (parseFloat(item.qty) || 0) > 0)
        .map(item => {
            const qty = parseFloat(item.qty) || 0;
            const unitPrice = parseFloat(item.unit_price) || 0;
            return {
                description: item.description,
                qty: qty,
                unit_price: unitPrice,
                total_price: qty * unitPrice,
                linked_product: item.linked_product || null,
                item_kind: 'manual'
            };
        });

    const ballastItem = getBallastItem();
    if (ballastItem) {
        items.push(ballastItem);
    }

    const atsItem = getAtsItem();
    if (atsItem) {
        items.push(atsItem);
    }

    getMicroInverterItems().forEach(item => items.push(item));

    return items;
}

function normalizeBatteryQuotationSize(value) {
    const numeric = parseInt(value, 10) || 0;
    return [0, 16, 32, 48].includes(numeric) ? numeric : 0;
}

function syncBatteryItemFromSelection(batterySizeKwh) {
    const normalizedSize = normalizeBatteryQuotationSize(batterySizeKwh);
    const batteryQty = normalizedSize > 0 ? Math.floor(normalizedSize / BATTERY_MODULE_SIZE_KWH) : 0;

    manualItems = manualItems.filter(item => item.linked_product !== BATTERY_PRODUCT_REF);

    if (batteryQty > 0) {
        manualItems.push({
            id: 'item_battery_auto',
            description: BATTERY_PRODUCT_NAME,
            qty: batteryQty,
            unit_price: BATTERY_UNIT_PRICE,
            linked_product: BATTERY_PRODUCT_REF
        });
    }

    renderManualItems();
    updateInvoicePreview();

    syncBatteryHybridUpgradeItem(batteryQty);
}

// A battery needs a hybrid inverter. When the package has a string inverter, add an
// upgrade line priced from hybrid_inverter_upgrade_rule; when no price exists, add an
// RM0 line labelled "price to be confirmed" so the quotation never shows a battery
// on a string inverter without saying so.
const BATTERY_HYBRID_UPGRADE_ITEM_ID = 'item_battery_hybrid_upgrade';
let batteryHybridUpgradeRequestSeq = 0;

async function syncBatteryHybridUpgradeItem(batteryQty) {
    const requestSeq = ++batteryHybridUpgradeRequestSeq;
    manualItems = manualItems.filter(item => item.id !== BATTERY_HYBRID_UPGRADE_ITEM_ID);
    showPackageDescriptionWithInverter(null);
    if (!(batteryQty > 0)) {
        renderManualItems();
        updateInvoicePreview();
        return;
    }

    const packageId = document.getElementById('packageIdHidden')?.value || '';
    const packageName = String(document.getElementById('packageName')?.value || '');

    let upgradeData = null;
    if (packageId) {
        try {
            const res = await fetch(`/api/package/${encodeURIComponent(packageId)}/hybrid-upgrades`);
            const json = res.ok ? await res.json() : null;
            upgradeData = json?.data || null;
        } catch (err) {
            console.warn('[Battery] Could not load hybrid upgrade options:', err);
        }
    }
    if (requestSeq !== batteryHybridUpgradeRequestSeq) return;

    const alreadyHybrid = upgradeData
        ? Boolean(upgradeData.packageAlreadyHybrid)
        : /hybrid|hybird/i.test(packageName);
    if (alreadyHybrid) {
        renderManualItems();
        updateInvoicePreview();
        return;
    }

    const currentInverterName = String(upgradeData?.currentInverter?.name || '');
    const phaseTag = /\[1P\]/i.test(currentInverterName) ? '[1P] ' : (/\[3P\]/i.test(currentInverterName) ? '[3P] ' : '');
    const rules = Array.isArray(upgradeData?.rules) ? upgradeData.rules : [];
    const rule = rules.find(r => (parseFloat(r?.price_amount) || 0) > 0) || null;
    // Same naming as the server (invoiceRepo hybridInverterNameForBattery).
    const hybridName = rule?.to_product_name_snapshot
        || (rule?.to_model_code ? `${phaseTag}SAJ ${rule.to_model_code} Hybrid Inverter` : `${phaseTag}Hybrid Inverter (model to be confirmed)`);

    // The package itself now shows the hybrid inverter (saved the same way by the server).
    showPackageDescriptionWithInverter(hybridName);

    manualItems.push({
        id: BATTERY_HYBRID_UPGRADE_ITEM_ID,
        description: rule
            ? `Hybrid Inverter Upgrade (for battery): ${hybridName}`
            : 'Hybrid Inverter Upgrade (for battery) - price to be confirmed',
        qty: 1,
        unit_price: rule ? (parseFloat(rule.price_amount) || 0) : 0,
        linked_product: rule?.to_product_bubble_id || null
    });

    renderManualItems();
    updateInvoicePreview();
}

// Show the package description, with its inverter line swapped when hybridName is given.
function showPackageDescriptionWithInverter(hybridName) {
    const display = document.getElementById('packageDescDisplay');
    const base = String(window.currentBasePackageDescription || '');
    if (!display || !base) return;
    if (!hybridName) {
        display.textContent = base;
        return;
    }
    let swapped = false;
    const lines = base.split(/\r?\n/).map(line => {
        if (!swapped && /inverter/i.test(line)) {
            swapped = true;
            const qtyPrefix = (line.trim().match(/^(\d+\s*X)\s/i) || [null, '1X'])[1];
            return `${qtyPrefix} ${hybridName}`;
        }
        return line;
    });
    if (!swapped) lines.push(`1X ${hybridName}`);
    display.textContent = lines.join('\n');
}

function hideRetiredHybridUpgradeControls() {
    const section = document.getElementById('hybrid-upgrade-section');
    const select = document.getElementById('hybridUpgradeSelect');
    const helper = document.getElementById('hybridUpgradeHelper');
    const currentLabel = document.getElementById('hybridUpgradeCurrentLabel');
    const targetLabel = document.getElementById('hybridUpgradeTargetLabel');
    const amountLabel = document.getElementById('hybridUpgradeAmountLabel');
    const hiddenRuleInput = document.getElementById('hybridUpgradeRuleId');
    const warning = document.getElementById('hybridStockWarning');

    window.currentPackageHybridUpgradeData = null;

    if (hiddenRuleInput) hiddenRuleInput.value = '';
    if (select) {
        select.innerHTML = '<option value="">Hybrid upgrade retired</option>';
        select.value = '';
        select.disabled = true;
        select.onchange = null;
    }
    if (helper) helper.textContent = 'Hybrid upgrade has been retired. Change package directly instead.';
    if (currentLabel) currentLabel.textContent = 'Retired';
    if (targetLabel) targetLabel.textContent = 'Retired';
    if (amountLabel) amountLabel.textContent = 'RM 0.00';
    if (warning) warning.classList.add('hidden');
    if (section) section.classList.add('hidden');
}

async function loadHybridUpgradeOptions() {
    hideRetiredHybridUpgradeControls();
}

const EXTRA_ITEMS_MAX_DISCOUNT_PERCENT = 5; // Max negative extra items = 5% of package price

// ── Discount Manager (2026-06-03 redesign) ──────────────────────────────────────
// Guardrail: invoice total cannot go below nett_price.
//   - If nett_price is set: cap = price - nett_price (max allowable discount)
//   - If not set: cap = price * 0.07 (7% of package price)
// Everything that reduces the invoice counts toward the cap:
//   custom discounts + promotions + visible voucher discount
//   + hidden commission deductions + abs(negative extra items).
// CEO discount bypasses the cap entirely.

// Structured custom discounts: [{ id, type:'fixed'|'percent', value, description, amount }]
let customDiscounts = [];

// ── Discount Cap (2026-06-03 redesign) ──────────────────────────────────────
// Guardrail: invoice total cannot go below nett_price.
//   - If nett_price is set: cap = price - nett_price (max allowable discount)
//   - If not set: cap = price * 0.07 (7% of package price)
// Everything that reduces the invoice counts toward the cap:
//   custom discounts + promotions + visible voucher discount
//   + hidden commission deductions + abs(negative extra items).
// CEO discount bypasses the cap entirely.

/**
 * Returns the maximum allowable discount (cap) for the current package.
 * Uses nett_price if set, otherwise falls back to 7% of package price.
 */
function getDiscountCap() {
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    const nettPrice = parseFloat(window.packageNettPrice) || 0;
    if (packagePrice <= 0) return 0;
    if (nettPrice > 0) {
        return Math.max(0, packagePrice - nettPrice);
    }
    return packagePrice * 0.07;
}

function getVoucherHiddenDiscount() {
    return selectedDraftVouchers.reduce((sum, v) => {
        return sum + (parseFloat(v?.deductableFromCommission ?? v?.deductable_from_commission) || 0);
    }, 0);
}

function getCustomDiscountTotal() {
    return customDiscounts.reduce((sum, d) => sum + (parseFloat(d.amount) || 0), 0);
}

// Sum of the visible discount amount on each selected voucher (mirrors the
// per-row logic in buildVoucherInfoFromRows on the backend).
function getSelectedDraftVoucherVisibleTotal(packagePrice) {
    if (!Array.isArray(selectedDraftVouchers) || !selectedDraftVouchers.length) return 0;
    return selectedDraftVouchers.reduce((sum, v) => {
        if (v?.discountAmount) return sum + (parseFloat(v.discountAmount) || 0);
        if (v?.discountPercent) return sum + (packagePrice * (parseFloat(v.discountPercent) || 0)) / 100;
        return sum;
    }, 0);
}

// Vouchers that have `bypassMaxDiscount = true` have their visible discount
// AND their hidden commission cost excluded from the package discount cap.
// The voucher amount is still applied to the invoice total, it just does not
// consume the budget. See voucher.bypass_max_discount column in DB.
function getBypassingVoucherDiscount() {
    if (!Array.isArray(selectedDraftVouchers) || !selectedDraftVouchers.length) return 0;
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    return selectedDraftVouchers.reduce((sum, v) => {
        if (!v?.bypassMaxDiscount) return sum;
        let amount = 0;
        if (v?.discountAmount) amount = parseFloat(v.discountAmount) || 0;
        else if (v?.discountPercent) amount = (packagePrice * (parseFloat(v.discountPercent) || 0)) / 100;
        const hidden = parseFloat(v?.deductableFromCommission ?? v?.deductable_from_commission) || 0;
        return sum + amount + hidden;
    }, 0);
}

// All non-manual discount load (promotions + visible vouchers + hidden + negative items)
function getNonManualDiscountTotal() {
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    return getAppliedPromotionAmounts().totalAppliedAmount
        + getSelectedDraftVoucherTotal(packagePrice)
        + getVoucherHiddenDiscount()
        + Math.abs(getExtraItemsNegativeTotal());
}

// Total that actually counts against the cap. Vouchers with bypassMaxDiscount
// have their amounts removed so they can be applied even when the bound
// portion would otherwise exceed the budget. Manual discount / promo /
// negative extra items are never reduced by a bypass voucher.
function getTotalTowardMax() {
    return getCustomDiscountTotal() + getNonManualDiscountTotal() - getBypassingVoucherDiscount();
}

function getAvailableDiscount() {
    const cap = getDiscountCap();
    if (cap <= 0) return 0; // no cap configured
    return Math.max(0, cap - getTotalTowardMax());
}

// Validate — sets window._maxDiscountExceeded. CEO discount bypasses. No floor set = no cap.
function validateDiscountLimit() {
    const ceoDiscountActive = (document.getElementById('ceoDiscount')?.value?.trim() || '').length > 0;
    if (ceoDiscountActive) {
        window._maxDiscountExceeded = false;
        return true;
    }
    const cap = getDiscountCap();
    if (cap <= 0) {
        window._maxDiscountExceeded = false;
        return true;
    }
    if (getTotalTowardMax() > cap + 0.01) {
        window._maxDiscountExceeded = true;
        return false;
    }
    window._maxDiscountExceeded = false;
    return true;
}

function addCustomDiscount(type, value, description) {
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    const cap = getDiscountCap();
    let amount = 0;

    if (type === 'fixed') {
        amount = parseFloat(value) || 0;
    } else if (type === 'percent') {
        amount = packagePrice * ((parseFloat(value) || 0) / 100);
    } else if (type === 'max_minus_percent') {
        // "Keep X% Quota" — X is percentage points of package price to reserve.
        // Formula: cap - already_applied - (packagePrice × X / 100)
        // E.g. cap=25% of pkg, enter 25 → keep full quota, discount=0.
        //      cap=25% of pkg, enter 5 → reserve 5% of pkg, apply the rest.
        if (cap <= 0) return { ok: false, reason: 'No discount budget is configured for this package.' };
        const pct = parseFloat(value) || 0;
        if (pct < 0) return { ok: false, reason: 'Enter a percentage of 0 or above.' };
        const alreadyApplied = getTotalTowardMax() - getReplacedAmount(type);
        const reserve = packagePrice * (pct / 100);
        amount = cap - alreadyApplied - reserve;
        if (amount <= 0) return { ok: false, reason: `No room left after keeping ${pct}% quota (reserve RM ${reserve.toFixed(2)}, already used RM ${alreadyApplied.toFixed(2)}, budget RM ${cap.toFixed(2)}).` };
    } else if (type === 'max_minus_fixed') {
        // "Keep RM X Quota" — reserve a fixed RM amount from the discount budget.
        // Formula: cap - already_applied - fixedReserveAmount
        if (cap <= 0) return { ok: false, reason: 'No discount budget is configured for this package.' };
        const fixedReserve = parseFloat(value) || 0;
        if (fixedReserve < 0) return { ok: false, reason: 'Enter an amount of 0 or above.' };
        const alreadyApplied = getTotalTowardMax() - getReplacedAmount(type);
        amount = cap - alreadyApplied - fixedReserve;
        if (amount <= 0) return { ok: false, reason: `No room left after keeping RM ${fixedReserve.toFixed(2)} quota (already used RM ${alreadyApplied.toFixed(2)}, budget RM ${cap.toFixed(2)}).` };
    }

    amount = Math.max(0, amount);
    if (amount <= 0) return { ok: false, reason: 'Enter a discount amount greater than zero.' };

    if (cap > 0) {
        // For the budget check, simulate replacing existing same-type entry.
        const replacedAmount = getReplacedAmount(type);
        const budgetAfterReplace = getAvailableDiscount() + replacedAmount;
        if (amount > budgetAfterReplace + 0.01) {
            return { ok: false, reason: `Only RM ${Math.max(0, budgetAfterReplace).toFixed(2)} of discount budget remains.` };
        }
    }

    // Replace rule: only one fixed, one percent allowed.
    // max_minus_percent and max_minus_fixed both replace fixed-type entries.
    const effectiveType = (type === 'max_minus_percent' || type === 'max_minus_fixed') ? 'fixed' : type;
    customDiscounts = customDiscounts.filter(d => {
        const dEffective = (d.type === 'max_minus_percent' || d.type === 'max_minus_fixed') ? 'fixed' : d.type;
        return dEffective !== effectiveType;
    });

    customDiscounts.push({ id: Date.now(), type, value, description: description || '', amount });
    syncDiscountGivenBridge();
    updateInvoicePreview();
    return { ok: true };
}

// How much budget would be freed by replacing the existing entry of the same effective type.
function getReplacedAmount(type) {
    const effectiveType = (type === 'max_minus_percent' || type === 'max_minus_fixed') ? 'fixed' : type;
    return customDiscounts
        .filter(d => ((d.type === 'max_minus_percent' || d.type === 'max_minus_fixed') ? 'fixed' : d.type) === effectiveType)
        .reduce((sum, d) => sum + (parseFloat(d.amount) || 0), 0);
}

function removeCustomDiscount(id) {
    customDiscounts = customDiscounts.filter(d => String(d.id) !== String(id));
    syncDiscountGivenBridge();
    updateInvoicePreview();
}

// Bridge structured custom discounts back into the legacy discount_given hidden
// input so the existing backend request contract keeps working.
function syncDiscountGivenBridge() {
    const field = document.getElementById('discountGiven');
    if (!field) return;
    // CEO discount, when active, owns discount_given (handled by shared code).
    const ceoDiscountActive = (document.getElementById('ceoDiscount')?.value?.trim() || '').length > 0;
    if (ceoDiscountActive) return;

    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    let fixedTotal = 0;
    customDiscounts.forEach(d => {
        if (d.type === 'fixed' || d.type === 'max_minus_percent' || d.type === 'max_minus_fixed') fixedTotal += parseFloat(d.amount) || 0;
        else if (d.type === 'percent') fixedTotal += packagePrice * ((parseFloat(d.value) || 0) / 100);
    });
    field.value = fixedTotal > 0 ? String(Number(fixedTotal.toFixed(2))) : '';
}

function renderAppliedDiscounts() {
    const list = document.getElementById('appliedDiscountsList');
    if (!list) return;
    list.innerHTML = '';
    customDiscounts.forEach(d => {
        const label = d.type === 'percent' ? `${d.value}%` : d.type === 'max_minus_percent' ? `Keep ${d.value}% Quota` : d.type === 'max_minus_fixed' ? `Keep RM ${(parseFloat(d.value) || 0).toFixed(2)} Quota` : `RM ${(parseFloat(d.value) || 0).toFixed(2)}`;
        const row = document.createElement('div');
        row.className = 'flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-white p-3';
        row.innerHTML = `
            <div class="min-w-0 flex-1">
                <div class="text-sm font-semibold text-slate-900">Custom Discount (${label})</div>
                ${d.description ? `<div class="truncate text-xs text-slate-500">${d.description}</div>` : ''}
            </div>
            <div class="flex items-center gap-3">
                <span class="text-sm font-bold text-red-600">-RM ${(parseFloat(d.amount) || 0).toFixed(2)}</span>
                <button type="button" data-remove-discount="${d.id}" class="rounded-lg border border-red-200 px-2 py-1 text-xs font-bold text-red-600 hover:bg-red-50">Remove</button>
            </div>
        `;
        list.appendChild(row);
    });
    list.querySelectorAll('[data-remove-discount]').forEach(btn => {
        btn.addEventListener('click', () => removeCustomDiscount(btn.getAttribute('data-remove-discount')));
    });
}

// Auto-trim: when total exceeds max, remove the biggest custom discount first.
// Shows a Swal popup listing what was removed.
function autoTrimCustomDiscounts() {
    const cap = getDiscountCap();
    if (cap <= 0 || customDiscounts.length === 0) return;

    const removed = [];
    while (getTotalTowardMax() > cap + 0.01 && customDiscounts.length > 0) {
        // Find the biggest custom discount
        let biggestIdx = 0;
        for (let i = 1; i < customDiscounts.length; i++) {
            if ((parseFloat(customDiscounts[i].amount) || 0) > (parseFloat(customDiscounts[biggestIdx].amount) || 0)) {
                biggestIdx = i;
            }
        }
        removed.push(customDiscounts[biggestIdx]);
        customDiscounts.splice(biggestIdx, 1);
    }

    if (removed.length > 0) {
        syncDiscountGivenBridge();
        const lines = removed.map(d => {
            const label = d.type === 'percent' ? `${d.value}%` : d.type === 'max_minus_percent' ? `Keep ${d.value}% Quota` : d.type === 'max_minus_fixed' ? `Keep RM ${(parseFloat(d.value) || 0).toFixed(2)} Quota` : `RM ${(parseFloat(d.value) || 0).toFixed(2)}`;
            return `• ${label} (RM ${(parseFloat(d.amount) || 0).toFixed(2)})`;
        }).join('<br>');
        Swal.fire({
            icon: 'warning',
            title: 'Custom Discount Removed',
            html: `The following custom discount was removed because vouchers/promotions pushed the total over the maximum discount budget:<br><br>${lines}`,
            confirmButtonText: 'OK'
        });
    }
}

function updateDiscountSummaryBar() {
    const cap = getDiscountCap();
    const maxEl = document.getElementById('maxDiscountValue');
    const appliedEl = document.getElementById('appliedDiscountTotal');
    const hiddenEl = document.getElementById('hiddenDiscountConsumed');
    const bypassEl = document.getElementById('bypassedDiscountValue');
    const availEl = document.getElementById('availableDiscountValue');
    const note = document.getElementById('discountBudgetNote');
    const totalApplied = getTotalTowardMax();
    const bypassing = getBypassingVoucherDiscount();
    if (maxEl) maxEl.textContent = cap > 0 ? `RM ${cap.toFixed(2)}` : 'No cap';
    if (appliedEl) appliedEl.textContent = `RM ${totalApplied.toFixed(2)}`;
    if (hiddenEl) hiddenEl.textContent = `RM ${getVoucherHiddenDiscount().toFixed(2)}`;
    if (bypassEl) {
        bypassEl.textContent = `RM ${Math.max(0, bypassing).toFixed(2)}`;
        // Dim the row when nothing is bypassing so it does not look like a
        // missing value. We still keep it visible so the agent always knows
        // the row exists and what it means.
        bypassEl.classList.toggle('text-purple-900', bypassing > 0);
    }
    if (availEl) availEl.textContent = cap > 0 ? `RM ${Math.max(0, cap - totalApplied).toFixed(2)}` : '—';
    if (note) {
        const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
        const nettPrice = parseFloat(window.packageNettPrice) || 0;
        const pctNote = nettPrice > 0
            ? 'Discount budget = package price − nett price.'
            : 'No nett price set — fallback is 7% of package price.';
        note.textContent = cap > 0
            ? `Available = budget RM ${cap.toFixed(2)} − applied discounts. ${pctNote}`
            : 'No discount budget is configured for this package, so no cap is enforced.';
    }
}

function getCustomDiscountFixedTotal() {
    return customDiscounts
        .filter(d => d.type === 'fixed' || d.type === 'max_minus_percent' || d.type === 'max_minus_fixed')
        .reduce((sum, d) => sum + (parseFloat(d.amount) || 0), 0);
}

function getCustomDiscountPercentAmount() {
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    return customDiscounts
        .filter(d => d.type === 'percent')
        .reduce((sum, d) => sum + packagePrice * ((parseFloat(d.value) || 0) / 100), 0);
}

// ── Preset Discounts & Countdown (Phase 4, config-based — no DB columns) ──────
// Presets are defined in code (like the Earn Now / Earth Month promos). Each
// preset is a sales-gimmick card the agent can apply as a custom discount.
// countdownExpiresAt (optional ISO string) drives a live UTC+8 countdown; when
// it expires the preset auto-sets to RM0 and shows EXPIRED.
const DISCOUNT_PRESETS = [
    // Example shape (left empty by default; populate when business provides them):
    // { id: 'first5', description: 'Company first 5 customer of current month', amount: 500 },
    // { id: 'cd1', description: 'Countdown discount, confirm before {TIME} = Discount RM1000', amount: 1000, countdownExpiresAt: '2026-05-31T15:30:00+08:00' }
];

function formatCountdown(ms) {
    if (ms <= 0) return '00:00:00';
    const totalSec = Math.floor(ms / 1000);
    const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
}

// Remaining ms until expiry, comparing "now" against the preset expiry. Both are
// absolute instants, so a plain Date diff already respects UTC+8 offsets baked
// into the ISO string.
function getCountdownRemaining(expiresAt) {
    if (!expiresAt) return null;
    const expiry = new Date(expiresAt).getTime();
    if (Number.isNaN(expiry)) return null;
    return expiry - Date.now();
}

function renderPresetDiscountCards() {
    const container = document.getElementById('presetDiscountsContainer');
    if (!container) return;
    container.innerHTML = '';

    DISCOUNT_PRESETS.forEach((preset) => {
        const remaining = getCountdownRemaining(preset.countdownExpiresAt);
        const expired = remaining !== null && remaining <= 0;
        const amount = parseFloat(preset.amount) || 0;
        const card = document.createElement('div');
        card.className = 'rounded-xl border border-rose-200 bg-rose-50 p-3';

        const descText = (preset.description || '').replace('{TIME}',
            preset.countdownExpiresAt ? new Date(preset.countdownExpiresAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' }) : '');

        if (expired) {
            card.innerHTML = `
                <div class="text-xs font-bold uppercase text-red-600">Expired</div>
                <div class="text-sm text-slate-500 line-through">${descText}</div>
                <div class="mt-1 text-sm font-bold text-slate-500">Discount: RM 0.00</div>
            `;
        } else {
            const countdownHtml = remaining !== null
                ? `<div class="mt-1 text-sm font-bold text-amber-600">Countdown: ${formatCountdown(remaining)}</div>`
                : '';
            card.innerHTML = `
                <div class="text-sm font-semibold text-slate-900">${descText}</div>
                ${countdownHtml}
                <div class="mt-1 flex items-center justify-between gap-3">
                    <span class="text-sm font-bold text-rose-700">Discount: RM ${amount.toFixed(2)}</span>
                    <button type="button" data-apply-preset="${preset.id}" class="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold uppercase tracking-widest text-white hover:bg-rose-700">Apply</button>
                </div>
            `;
        }
        container.appendChild(card);
    });

    container.querySelectorAll('[data-apply-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const preset = DISCOUNT_PRESETS.find(p => String(p.id) === btn.getAttribute('data-apply-preset'));
            if (!preset) return;
            if (getCountdownRemaining(preset.countdownExpiresAt) !== null && getCountdownRemaining(preset.countdownExpiresAt) <= 0) return;
            const result = addCustomDiscount('fixed', preset.amount, preset.description?.replace('{TIME}', '') || 'Preset discount');
            if (!result.ok) showCustomDiscountError(result.reason);
        });
    });
}

// Refresh countdowns once per second; only does DOM work when presets exist.
function tickPresetCountdowns() {
    if (!DISCOUNT_PRESETS.some(p => p.countdownExpiresAt)) return;
    renderPresetDiscountCards();
}

function renderDiscountVoucherSummary() {
    const container = document.getElementById('discountVoucherSummary');
    if (!container) return;
    container.innerHTML = '';
    if (!selectedDraftVouchers.length) return;

    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    const heading = document.createElement('h3');
    heading.className = 'text-sm font-bold uppercase tracking-wide text-slate-500';
    heading.textContent = 'Selected Vouchers';
    container.appendChild(heading);

    selectedDraftVouchers.forEach((v) => {
        const fixedAmount = parseFloat(v?.discountAmount || 0) || 0;
        const percentValue = parseFloat(v?.discountPercent || 0) || 0;
        const visible = fixedAmount > 0 ? fixedAmount : packagePrice * (percentValue / 100);
        const hidden = parseFloat(v?.deductableFromCommission ?? v?.deductable_from_commission) || 0;
        const row = document.createElement('div');
        row.className = 'flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3';
        row.innerHTML = `
            <div class="min-w-0 flex-1">
                <div class="truncate text-sm font-semibold text-slate-900">${v?.title || 'Voucher'}</div>
                <div class="text-xs text-slate-500">${v?.code || ''}${hidden > 0 ? ` • Commission Deduct: RM ${hidden.toFixed(2)}` : ''}</div>
            </div>
            <span class="text-sm font-bold text-amber-700">-RM ${visible.toFixed(2)}</span>
        `;
        container.appendChild(row);
    });
}

function showCustomDiscountError(message) {
    const el = document.getElementById('customDiscountError');
    if (!el) return;
    if (!message) {
        el.classList.add('hidden');
        el.textContent = '';
        return;
    }
    el.textContent = message;
    el.classList.remove('hidden');
}

// Move the promotions block from Price Controls into the dedicated discount
// section, and wire the custom-discount panel + preset countdown timer.
function initDiscountSection() {
    const promo = document.getElementById('promotionOptionsSection');
    const slot = document.getElementById('promotionOptionsSlot');
    if (promo && slot && promo.parentElement !== slot) {
        slot.appendChild(promo);
    }

    // Wire preset description selector toggle
    const presetSelect = document.getElementById('discountDescriptionPreset');
    const customDescInput = document.getElementById('customDiscountDescription');
    if (presetSelect && !presetSelect.dataset.wired) {
        presetSelect.dataset.wired = '1';
        presetSelect.addEventListener('change', () => {
            if (presetSelect.value === '__custom__') {
                customDescInput?.classList.remove('hidden');
                presetSelect.classList.add('hidden');
                customDescInput?.focus();
            }
        });
        // Allow custom input to collapse back when preset is re-selected via reset
        if (customDescInput) {
            customDescInput.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    customDescInput.classList.add('hidden');
                    presetSelect.classList.remove('hidden');
                    presetSelect.value = '';
                    customDescInput.value = '';
                }
            });
        }
    }

    const addBtn = document.getElementById('addCustomDiscountBtn');
    if (addBtn && !addBtn.dataset.wired) {
        addBtn.dataset.wired = '1';
        addBtn.addEventListener('click', () => {
            const type = document.getElementById('customDiscountType')?.value || 'fixed';
            const value = document.getElementById('customDiscountValue')?.value || '';

            // Resolve preset description with substitutions
            let description = '';
            const presetVal = document.getElementById('discountDescriptionPreset')?.value || '';
            if (presetVal && presetVal !== '__custom__') {
                const customerName = document.getElementById('customerName')?.value || 'Customer';
                const now = new Date();
                const monthNames = ['January','February','March','April','May','June',
                                    'July','August','September','October','November','December'];
                const currentMonth = monthNames[now.getMonth()];
                description = presetVal
                    .replace(/\{customer_name\}/gi, customerName)
                    .replace(/\{current_month\}/gi, currentMonth);
            } else {
                description = customDescInput?.value || '';
            }

            const result = addCustomDiscount(type, value, description);
            if (!result.ok) {
                showCustomDiscountError(result.reason);
            } else {
                showCustomDiscountError(null);
                const valueInput = document.getElementById('customDiscountValue');
                if (valueInput) valueInput.value = '';
                // Reset description back to preset selector
                if (customDescInput) customDescInput.value = '';
                const preset = document.getElementById('discountDescriptionPreset');
                if (preset) {
                    preset.value = '';
                    preset.classList.remove('hidden');
                    customDescInput?.classList.add('hidden');
                }
            }
        });
    }

    renderPresetDiscountCards();
    if (!window._presetCountdownTimer) {
        window._presetCountdownTimer = window.setInterval(tickPresetCountdowns, 1000);
    }
}

// Calculate total negative amount from all extra items (manual + micro inverters)
function getExtraItemsNegativeTotal() {
    let negativeTotal = 0;
    getAdditionalInvoiceItems().forEach(item => {
        if (item.total_price < 0) negativeTotal += item.total_price;
    });
    return negativeTotal; // Will be <= 0
}

const BANKS = Object.keys(EPP_RATES);
let paymentMethodCounter = 0;
let assignedReferralLeads = [];
let referralInvoiceFilterId = null;
let inlineVoucherStep = null;
let selectedDraftVouchers = [];

// Dynamic Additional Items State
let manualItems = [];

// Add a new manual item row
function addManualItem(data = { description: '', qty: 1, unit_price: 0, linked_product: null }) {
    const id = 'item_' + Math.random().toString(36).substr(2, 9);
    manualItems.push({ id, ...data });
    renderManualItems();
    updateInvoicePreview();
}

// Remove a manual item row
function removeManualItem(id) {
    manualItems = manualItems.filter(item => item.id !== id);
    renderManualItems();
    updateInvoicePreview();
}

// Update a manual item value
function updateManualItem(id, field, value) {
    const item = manualItems.find(i => i.id === id);
    if (item) {
        if (field === 'qty' || field === 'unit_price') {
            item[field] = parseFloat(value) || 0;
        } else {
            item[field] = value;
        }
        updateInvoicePreview();
    }
}

// Render the manual items list in UI
function renderManualItems() {
    const container = document.getElementById('manualItemsContainer');
    if (!container) return;

    if (manualItems.length === 0) {
        container.innerHTML = '<p class="text-xs text-indigo-400 italic py-2 text-center">No additional items added.</p>';
        return;
    }

    container.innerHTML = manualItems.map(item => `
                <div class="bg-white p-3 rounded border border-indigo-100 shadow-sm space-y-2" data-id="${item.id}">
                    <div class="flex gap-2">
                        <input 
                            type="text" 
                            placeholder="Description (e.g. Inverter Change)" 
                            class="flex-1 text-xs border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-indigo-500"
                            value="${item.description}"
                            onchange="updateManualItem('${item.id}', 'description', this.value)"
                        >
                        <button type="button" class="text-red-500 hover:text-red-700" onclick="removeManualItem('${item.id}')">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                        </button>
                    </div>
                    <div class="flex gap-4">
                        <div class="flex-1">
                            <label class="block text-[10px] font-bold text-gray-400 uppercase">Qty</label>
                            <input 
                                type="number" 
                                class="w-full text-xs border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-indigo-500"
                                value="${item.qty}"
                                onchange="updateManualItem('${item.id}', 'qty', this.value)"
                            >
                        </div>
                        <div class="flex-[2]">
                            <label class="block text-[10px] font-bold text-gray-400 uppercase">Unit Price (RM)</label>
                            <input 
                                type="number" 
                                step="0.01"
                                class="w-full text-xs border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-indigo-500"
                                value="${item.unit_price}"
                                onchange="updateManualItem('${item.id}', 'unit_price', this.value)"
                            >
                        </div>
                    </div>
                </div>
            `).join('');
}

function toggleFollowUpSection() {
    const name = document.getElementById('customerName').value.trim();
    const section = document.getElementById('followUpSection');
    if (name) {
        section.classList.remove('hidden');
    } else {
        section.classList.add('hidden');
    }
}

function getVisibleReferralLeads() {
    return assignedReferralLeads.filter((referral) => {
        const linkedInvoice = String(referral?.linked_invoice || '').trim();
        if (!linkedInvoice) return true;
        if (linkedInvoice === referralInvoiceFilterId) return true;

        // Some older referral rows store a customer id (for example `cust_...`)
        // in linked_invoice. Those should still stay selectable in invoice creation.
        if (linkedInvoice.startsWith('cust_')) return true;

        return false;
    });
}

function formatReferralOptionLabel(referral) {
    const parts = [
        referral.name || 'Unnamed lead',
        referral.mobile_number || 'No phone',
        referral.status || 'Pending'
    ];
    return parts.join(' | ');
}

function renderAssignedReferralOptions(selectedReferralId = '') {
    const select = document.getElementById('assignedReferralSelect');
    if (!select) return;

    const options = ['<option value="">Manual customer entry</option>'];
    getVisibleReferralLeads().forEach((referral) => {
        const selected = String(selectedReferralId || '') === String(referral.bubble_id) ? 'selected' : '';
        options.push(
            `<option value="${referral.bubble_id}" ${selected}>${formatReferralOptionLabel(referral)}</option>`
        );
    });

    select.innerHTML = options.join('');
    select.value = selectedReferralId || '';
    document.getElementById('linkedReferral').value = selectedReferralId || '';
}

function applyAssignedReferralSelection(referralId, { autofill = true } = {}) {
    const normalizedId = referralId || '';
    const hiddenInput = document.getElementById('linkedReferral');
    if (hiddenInput) hiddenInput.value = normalizedId;

    const select = document.getElementById('assignedReferralSelect');
    if (select && select.value !== normalizedId) {
        select.value = normalizedId;
    }

    const referral = getVisibleReferralLeads().find((item) => item.bubble_id === normalizedId);
    if (!referral || !autofill) {
        return;
    }

    const customerName = document.getElementById('customerName');
    const customerPhone = document.getElementById('customerPhone');
    const customerAddress = document.getElementById('customerAddress');
    const leadSource = document.getElementById('customerLeadSource');
    const remark = document.getElementById('customerRemark');

    if (customerName) customerName.value = referral.name || '';
    if (customerPhone) customerPhone.value = referral.mobile_number || '';
    if (customerAddress) customerAddress.value = referral.address || referral.lead_address || '';
    if (leadSource) leadSource.value = 'referral';
    if (remark && !remark.value.trim()) {
        remark.value = `Assigned referral lead selected: ${referral.name || referral.bubble_id}`;
    }

    toggleFollowUpSection();
}

function setHiddenFieldValue(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    el.value = value === null || value === undefined ? '' : String(value);
}

function applySolarSavingsParams(urlParams) {
    if (urlParams.has('customer_average_tnb')) {
        setHiddenFieldValue('customerAverageTnb', urlParams.get('customer_average_tnb'));
    }
    if (urlParams.has('estimated_saving')) {
        setHiddenFieldValue('estimatedSaving', urlParams.get('estimated_saving'));
    }
    if (urlParams.has('estimated_new_bill_amount')) {
        setHiddenFieldValue('estimatedNewBillAmount', urlParams.get('estimated_new_bill_amount'));
    }
    if (urlParams.has('solar_sun_peak_hour')) {
        setHiddenFieldValue('solarSunPeakHour', urlParams.get('solar_sun_peak_hour'));
    }
    if (urlParams.has('solar_morning_usage_percent')) {
        setHiddenFieldValue('solarMorningUsagePercent', urlParams.get('solar_morning_usage_percent'));
    }
}

async function fetchAssignedReferralLeads(selectedReferralId = '', { autofillSelection = false } = {}) {
    try {
        const response = await fetch('/api/v1/referrals/my-referrals', { credentials: 'same-origin' });
        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.error || 'Failed to load assigned referral leads');
        }

        assignedReferralLeads = Array.isArray(result.data) ? result.data : [];
        renderAssignedReferralOptions(selectedReferralId);

        if (selectedReferralId) {
            applyAssignedReferralSelection(selectedReferralId, { autofill: autofillSelection });
        }
    } catch (error) {
        console.error('Error loading assigned referral leads:', error);
    }
}

// Parse discount string (same logic as backend)
function parseDiscount(discountStr) {
    if (!discountStr || !discountStr.trim()) {
        return { fixed: 0, percent: 0 };
    }

    let discountFixed = 0;
    let discountPercent = 0;

    const parts = discountStr.trim().replace('+', ' ').split(/\s+/);

    for (let part of parts) {
        part = part.trim();
        if (part.includes('%')) {
            discountPercent = parseFloat(part.replace('%', '')) || 0;
        } else {
            const value = parseFloat(part.replace(/RM|,/g, '')) || 0;
            if (value > 0) {
                discountFixed = value;
            }
        }
    }

    return { fixed: discountFixed, percent: discountPercent };
}

const LEGACY_INVOICE_PROMOTIONS_ENABLED = false; // PROMOS DISABLED — do not re-enable
const PARENTS_DAY_2026_ENABLED = true;
const APRIL_2026_PROMO_END = new Date('2026-07-01T00:00:00');

function isApril2026PromotionActive() {
    return LEGACY_INVOICE_PROMOTIONS_ENABLED && new Date() < APRIL_2026_PROMO_END;
}

function isParentsDay2026Active() {
    return PARENTS_DAY_2026_ENABLED && new Date() < APRIL_2026_PROMO_END;
}

function getEarnNowRebateAmount(panelQty) {
    if (!isApril2026PromotionActive()) return 0;

    const qty = parseInt(panelQty, 10) || 0;
    if (qty >= 11 && qty <= 18) return 1000;
    if (qty >= 19 && qty <= 25) return 1500;
    if (qty >= 26 && qty <= 30) return 2000;
    if (qty >= 31 && qty <= 36) return 2500;
    return 0;
}

function getEarthMonthGoGreenBonusAmount(panelQty) {
    if (!isApril2026PromotionActive()) return 0;

    const qty = parseInt(panelQty, 10) || 0;
    if (qty >= 11 && qty <= 17) return 600;
    if (qty >= 18 && qty <= 24) return 1200;
    if (qty >= 25 && qty <= 36) return 1500;
    return 0;
}

function getParentsDayPromoAmount(panelQty) {
    if (!isParentsDay2026Active()) return 0;

    const qty = parseInt(panelQty, 10) || 0;
    if (qty >= 10 && qty <= 15) return 800;
    if (qty >= 16 && qty <= 19) return 1000;
    if (qty >= 20 && qty <= 29) return 1300;
    if (qty >= 30) return 1800;
    return 0;
}

function getAppliedPromotionAmounts(panelQty = window.currentPanelQty) {
    const normalizedPanelQty = parseInt(panelQty, 10) || 0;
    const earnNowEligibleAmount = getEarnNowRebateAmount(normalizedPanelQty);
    const earthMonthEligibleAmount = getEarthMonthGoGreenBonusAmount(normalizedPanelQty);
    const parentsDayEligibleAmount = getParentsDayPromoAmount(normalizedPanelQty);
    const earnNowToggle = document.getElementById('applyEarnNowRebate');
    const earthMonthToggle = document.getElementById('applyEarthMonthGoGreenBonus');
    const parentsDayToggle = document.getElementById('applyParentsDayPromo');
    const suriaRebateToggle = document.getElementById('applySuriaRebate');
    const promotionsEnabled = isApril2026PromotionActive();
    const isLoadedPromoEdit = Boolean(window.isEditMode);

    const earnNowAppliedAmount = (
        promotionsEnabled
            ? Boolean(earnNowToggle?.checked)
            : isLoadedPromoEdit && Boolean(loadedPromotionSelections.earnNowApplied)
    ) ? earnNowEligibleAmount : 0;

    const earthMonthAppliedAmount = (
        promotionsEnabled
            ? Boolean(earthMonthToggle?.checked)
            : isLoadedPromoEdit && Boolean(loadedPromotionSelections.earthMonthApplied)
    ) ? earthMonthEligibleAmount : 0;

    const parentsDayAppliedAmount = (
        isParentsDay2026Active()
            ? Boolean(parentsDayToggle?.checked)
            : isLoadedPromoEdit && Boolean(loadedPromotionSelections.parentsDayApplied)
    ) ? parentsDayEligibleAmount : 0;

    const suriaRebateAppliedAmount = 0;

    return {
        panelQty: normalizedPanelQty,
        earnNowEligibleAmount,
        earthMonthEligibleAmount,
        parentsDayEligibleAmount,
        earnNowAppliedAmount,
        earthMonthAppliedAmount,
        parentsDayAppliedAmount,
        suriaRebateAppliedAmount,
        totalAppliedAmount: earnNowAppliedAmount + earthMonthAppliedAmount + parentsDayAppliedAmount + suriaRebateAppliedAmount
    };
}

function updatePromotionOptionsUI() {
    const section = document.getElementById('promotionOptionsSection');
    const earnNowToggle = document.getElementById('applyEarnNowRebate');
    const earthMonthToggle = document.getElementById('applyEarthMonthGoGreenBonus');
    const parentsDayToggle = document.getElementById('applyParentsDayPromo');
    const earnNowAmountDisplay = document.getElementById('earnNowAmountDisplay');
    const earthMonthAmountDisplay = document.getElementById('earthMonthBonusAmountDisplay');
    const parentsDayAmountDisplay = document.getElementById('parentsDayAmountDisplay');
    const earnNowHint = document.getElementById('earnNowHint');
    const earthMonthHint = document.getElementById('earthMonthBonusHint');
    const parentsDayHint = document.getElementById('parentsDayHint');
    const promotionsEnabled = isApril2026PromotionActive();
    const parentsDayEnabled = isParentsDay2026Active();
    const hasPersistedPromo = false;
    const { panelQty, earnNowEligibleAmount, earthMonthEligibleAmount, parentsDayEligibleAmount } = getAppliedPromotionAmounts();

    // Promo card <label> elements (parent of each checkbox)
    const earnNowCard = earnNowToggle?.closest('label');
    const earthMonthCard = earthMonthToggle?.closest('label');
    const parentsDayCard = parentsDayToggle?.closest('label');

    // Show section if any promo is active
    if (section) {
        section.classList.toggle('hidden', !promotionsEnabled && !parentsDayEnabled && !hasPersistedPromo);
    }

    // Case 1: Both promos disabled — show persisted selections as read-only
    if (!promotionsEnabled && !parentsDayEnabled) {
        const hasLoadedEarnNow = Boolean(loadedPromotionSelections.earnNowApplied);
        const hasLoadedEarthMonth = Boolean(loadedPromotionSelections.earthMonthApplied);
        const hasLoadedParentsDay = Boolean(loadedPromotionSelections.parentsDayApplied);

        if (earnNowToggle) { earnNowToggle.checked = hasLoadedEarnNow; earnNowToggle.disabled = true; }
        if (earthMonthToggle) { earthMonthToggle.checked = hasLoadedEarthMonth; earthMonthToggle.disabled = true; }
        if (parentsDayToggle) { parentsDayToggle.checked = hasLoadedParentsDay; parentsDayToggle.disabled = true; }

        if (earnNowCard) earnNowCard.classList.toggle('hidden', !hasLoadedEarnNow);
        if (earthMonthCard) earthMonthCard.classList.toggle('hidden', !hasLoadedEarthMonth);
        if (parentsDayCard) parentsDayCard.classList.toggle('hidden', !hasLoadedParentsDay);

        if (!hasLoadedEarnNow && !hasLoadedEarthMonth && !hasLoadedParentsDay) return;

        if (earnNowAmountDisplay) earnNowAmountDisplay.textContent = `RM ${earnNowEligibleAmount.toFixed(2)}`;
        if (earthMonthAmountDisplay) earthMonthAmountDisplay.textContent = `RM ${earthMonthEligibleAmount.toFixed(2)}`;
        if (parentsDayAmountDisplay) parentsDayAmountDisplay.textContent = `RM ${parentsDayEligibleAmount.toFixed(2)}`;

        if (earnNowHint) earnNowHint.textContent = hasLoadedEarnNow
            ? 'This rebate was already applied to the quotation and will be preserved on save.'
            : 'Eligible for 11 to 36 solar panels only.';
        if (earthMonthHint) earthMonthHint.textContent = hasLoadedEarthMonth
            ? 'This bonus was already applied to the quotation and will be preserved on save.'
            : 'Eligible for 11 to 36 solar panels only.';
        if (parentsDayHint) parentsDayHint.textContent = hasLoadedParentsDay
            ? 'This discount was already applied to the quotation and will be preserved on save.'
            : 'Eligible for 11+ solar panels.';
        return;
    }

    // Case 2: Parents Day only (Earn Now / Earth Month disabled) — mixed state
    if (!promotionsEnabled && parentsDayEnabled) {
        const hasLoadedEarnNow = Boolean(loadedPromotionSelections.earnNowApplied);
        const hasLoadedEarthMonth = Boolean(loadedPromotionSelections.earthMonthApplied);

        if (earnNowToggle) { earnNowToggle.checked = hasLoadedEarnNow; earnNowToggle.disabled = true; }
        if (earthMonthToggle) { earthMonthToggle.checked = hasLoadedEarthMonth; earthMonthToggle.disabled = true; }

        // Hide disabled promos unless they have a persisted selection
        if (earnNowCard) earnNowCard.classList.toggle('hidden', !hasLoadedEarnNow);
        if (earthMonthCard) earthMonthCard.classList.toggle('hidden', !hasLoadedEarthMonth);

        // Parents Day is interactive
        if (parentsDayCard) parentsDayCard.classList.remove('hidden');
        if (parentsDayToggle) {
            parentsDayToggle.disabled = parentsDayEligibleAmount <= 0;
            if (parentsDayToggle.disabled) parentsDayToggle.checked = false;
        }

        // Always show amounts
        if (earnNowAmountDisplay) earnNowAmountDisplay.textContent = `RM ${earnNowEligibleAmount.toFixed(2)}`;
        if (earthMonthAmountDisplay) earthMonthAmountDisplay.textContent = `RM ${earthMonthEligibleAmount.toFixed(2)}`;
        if (parentsDayAmountDisplay) parentsDayAmountDisplay.textContent = `RM ${parentsDayEligibleAmount.toFixed(2)}`;

        if (earnNowHint) earnNowHint.textContent = hasLoadedEarnNow
            ? 'This rebate was already applied to the quotation and will be preserved on save.'
            : 'Eligible for 11 to 36 solar panels only.';
        if (earthMonthHint) earthMonthHint.textContent = hasLoadedEarthMonth
            ? 'This bonus was already applied to the quotation and will be preserved on save.'
            : 'Eligible for 11 to 36 solar panels only.';
        if (parentsDayHint) {
            if (parentsDayEligibleAmount > 0) {
                parentsDayHint.textContent = `${panelQty} panels detected. Toggle to apply this discount.`;
            } else {
                parentsDayHint.textContent = 'Eligible for 11+ solar panels.';
            }
        }
        return;
    }

    // Case 3: All promos active — fully interactive
    if (earnNowCard) earnNowCard.classList.remove('hidden');
    if (earthMonthCard) earthMonthCard.classList.remove('hidden');
    if (parentsDayCard) parentsDayCard.classList.remove('hidden');

    if (earnNowAmountDisplay) earnNowAmountDisplay.textContent = `RM ${earnNowEligibleAmount.toFixed(2)}`;
    if (earthMonthAmountDisplay) earthMonthAmountDisplay.textContent = `RM ${earthMonthEligibleAmount.toFixed(2)}`;
    if (parentsDayAmountDisplay) parentsDayAmountDisplay.textContent = `RM ${parentsDayEligibleAmount.toFixed(2)}`;

    if (earnNowToggle) {
        earnNowToggle.disabled = earnNowEligibleAmount <= 0;
        if (earnNowToggle.disabled) earnNowToggle.checked = false;
    }
    if (earthMonthToggle) {
        earthMonthToggle.disabled = earthMonthEligibleAmount <= 0;
        if (earthMonthToggle.disabled) earthMonthToggle.checked = false;
    }
    if (parentsDayToggle) {
        parentsDayToggle.disabled = parentsDayEligibleAmount <= 0;
        if (parentsDayToggle.disabled) parentsDayToggle.checked = false;
    }

    if (earnNowHint) {
        if (earnNowEligibleAmount > 0) {
            earnNowHint.textContent = `${panelQty} panels detected. Toggle to apply this rebate.`;
        } else {
            earnNowHint.textContent = 'Eligible for 11 to 36 solar panels only.';
        }
    }

    if (earthMonthHint) {
        if (earthMonthEligibleAmount > 0) {
            earthMonthHint.textContent = `${panelQty} panels detected. Toggle to apply this bonus.`;
        } else {
            earthMonthHint.textContent = 'Eligible for 11 to 36 solar panels only.';
        }
    }

    if (parentsDayHint) {
        if (parentsDayEligibleAmount > 0) {
            parentsDayHint.textContent = `${panelQty} panels detected. Toggle to apply this discount.`;
        } else {
            parentsDayHint.textContent = 'Eligible for 11+ solar panels.';
        }
    }
}

// Get available tenures for a bank
function getAvailableTenures(bank) {
    if (!bank || !EPP_RATES[bank]) return [];
    return Object.keys(EPP_RATES[bank])
        .filter(t => t !== 'foreign_card')
        .map(t => parseInt(t))
        .sort((a, b) => a - b);
}

// Get EPP rate for bank and tenure
function getEPPRate(bank, tenure) {
    if (!bank || !tenure || !EPP_RATES[bank]) return null;
    return EPP_RATES[bank][tenure] || null;
}

// Calculate EPP fee
function calculateEPPFee(amount, bank, tenure) {
    const rate = getEPPRate(bank, tenure);
    if (!rate) return 0;
    return amount * (rate / 100);
}

// Format amount with commas
function formatAmount(amount) {
    return amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Create payment method row HTML
function createPaymentMethodRow(index) {
    return `
                <div class="payment-method-row bg-white p-4 rounded border border-purple-200" data-index="${index}">
                    <div class="flex justify-between items-start mb-3">
                        <span class="font-semibold text-gray-900">Payment Method ${index + 1}:</span>
                        ${index > 0 ? `<button type="button" class="remove-payment-method text-red-600 hover:text-red-800 text-sm font-medium" data-index="${index}">Remove</button>` : ''}
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
                        <div>
                            <label class="block text-xs font-semibold mb-1 text-gray-700">Method</label>
                            <select class="payment-method w-full border-2 border-gray-300 rounded px-3 py-2 text-gray-900 bg-white focus:border-blue-500 focus:outline-none text-sm" data-index="${index}">
                                <option value="cash">Cash</option>
                                <option value="credit_card">Credit Card</option>
                                <option value="credit_card_epp">Credit Card EPP</option>
                            </select>
                        </div>
                        <div>
                            <label class="block text-xs font-semibold mb-1 text-gray-700">Amount Type</label>
                            <select class="amount-type w-full border-2 border-gray-300 rounded px-3 py-2 text-gray-900 bg-white focus:border-blue-500 focus:outline-none text-sm" data-index="${index}">
                                <option value="percent">%</option>
                                <option value="amount">RM</option>
                            </select>
                        </div>
                        <div>
                            <label class="block text-xs font-semibold mb-1 text-gray-700">Amount/Percentage</label>
                            <input 
                                type="number" 
                                step="0.01" 
                                min="0"
                                class="amount-value w-full border-2 border-gray-300 rounded px-3 py-2 text-gray-900 bg-white focus:border-blue-500 focus:outline-none text-sm" 
                                data-index="${index}"
                                placeholder="0.00"
                            >
                        </div>
                    </div>
                    <div class="epp-details hidden" data-index="${index}">
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                            <div>
                                <label class="block text-xs font-semibold mb-1 text-gray-700">Bank</label>
                                <select class="epp-bank w-full border-2 border-gray-300 rounded px-3 py-2 text-gray-900 bg-white focus:border-blue-500 focus:outline-none text-sm" data-index="${index}">
                                    ${BANKS.map(bank => `<option value="${bank}">${bank}</option>`).join('')}
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-semibold mb-1 text-gray-700">Tenure (Months)</label>
                                <select class="epp-tenure w-full border-2 border-gray-300 rounded px-3 py-2 text-gray-900 bg-white focus:border-blue-500 focus:outline-none text-sm" data-index="${index}">
                                    <!-- Options will be populated dynamically -->
                                </select>
                            </div>
                        </div>
                        <div class="epp-info text-sm text-gray-700 space-y-1">
                            <div class="epp-amount-info"></div>
                            <div class="epp-rate-info"></div>
                            <div class="epp-fee-info font-semibold text-purple-700"></div>
                        </div>
                    </div>
                </div>
            `;
}

// Update tenure options based on selected bank
function updateTenureOptions(index) {
    const row = document.querySelector(`.payment-method-row[data-index="${index}"]`);
    if (!row) return;

    const bankSelect = row.querySelector('.epp-bank');
    const tenureSelect = row.querySelector('.epp-tenure');

    if (!bankSelect || !tenureSelect) return;

    const bank = bankSelect.value;
    const tenures = getAvailableTenures(bank);

    tenureSelect.innerHTML = tenures.map(t => `<option value="${t}">${t} months</option>`).join('');

    // Trigger update
    updatePaymentMethodInfo(index);
}

// Update payment method info display
function updatePaymentMethodInfo(index) {
    const row = document.querySelector(`.payment-method-row[data-index="${index}"]`);
    if (!row) return;

    const methodSelect = row.querySelector('.payment-method');
    const amountTypeSelect = row.querySelector('.amount-type');
    const amountValueInput = row.querySelector('.amount-value');
    const eppDetails = row.querySelector('.epp-details');
    const bankSelect = row.querySelector('.epp-bank');
    const tenureSelect = row.querySelector('.epp-tenure');
    const amountInfo = row.querySelector('.epp-amount-info');
    const rateInfo = row.querySelector('.epp-rate-info');
    const feeInfo = row.querySelector('.epp-fee-info');

    const method = methodSelect.value;
    const isEPP = method === 'credit_card_epp';

    // Show/hide EPP details
    if (eppDetails) {
        eppDetails.classList.toggle('hidden', !isEPP);
    }

    if (!isEPP) return;

    const bank = bankSelect?.value;
    const tenure = tenureSelect ? parseInt(tenureSelect.value) : null;
    const amountType = amountTypeSelect?.value;
    const amountValue = parseFloat(amountValueInput?.value || 0);

    // Calculate package price after discount
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    const ceoDiscountValue = document.getElementById('ceoDiscount')?.value?.trim() || '';

    // Calculate extra items total
    const extraItemsTotal = getAdditionalInvoiceItems()
        .reduce((sum, item) => sum + item.total_price, 0);

    let subtotalAfterDiscount = packagePrice + extraItemsTotal;
    if (ceoDiscountValue) {
        const ceoDiscount = parseDiscount(ceoDiscountValue);
        if (ceoDiscount.fixed > 0) subtotalAfterDiscount -= ceoDiscount.fixed;
        if (ceoDiscount.percent > 0) subtotalAfterDiscount -= (packagePrice * ceoDiscount.percent / 100);
    } else {
        subtotalAfterDiscount -= getCustomDiscountFixedTotal();
        subtotalAfterDiscount -= getCustomDiscountPercentAmount();
    }

    const promotionAmounts = getAppliedPromotionAmounts();
    subtotalAfterDiscount -= promotionAmounts.totalAppliedAmount;
    subtotalAfterDiscount -= getSelectedDraftVoucherTotal(packagePrice);

    if (subtotalAfterDiscount < 0) subtotalAfterDiscount = 0;

    // Calculate EPP amount
    let eppAmount = 0;
    if (amountType === 'percent') {
        eppAmount = subtotalAfterDiscount * (amountValue / 100);
    } else {
        eppAmount = amountValue;
    }

    // Get rate and calculate fee
    const rate = getEPPRate(bank, tenure);
    const fee = rate ? calculateEPPFee(eppAmount, bank, tenure) : 0;

    // Update info display
    if (amountInfo) {
        amountInfo.textContent = `Amount: RM ${formatAmount(eppAmount)}`;
    }
    if (rateInfo && rate) {
        rateInfo.textContent = `Rate: ${rate}%`;
    } else if (rateInfo) {
        rateInfo.textContent = `Rate: Not available`;
    }
    if (feeInfo) {
        feeInfo.textContent = `Estimated Fee: RM ${formatAmount(fee)}`;
    }
}

// Calculate all EPP fees and create description
function calculateAllEPPFees() {
    // Calculate package price after discount
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    const ceoDiscountValue = document.getElementById('ceoDiscount')?.value?.trim() || '';

    // Calculate extra items total
    const extraItemsTotal = getAdditionalInvoiceItems()
        .reduce((sum, item) => sum + item.total_price, 0);

    let subtotalAfterDiscount = packagePrice + extraItemsTotal;
    if (ceoDiscountValue) {
        const ceoDiscount = parseDiscount(ceoDiscountValue);
        if (ceoDiscount.fixed > 0) subtotalAfterDiscount -= ceoDiscount.fixed;
        if (ceoDiscount.percent > 0) subtotalAfterDiscount -= (packagePrice * ceoDiscount.percent / 100);
    } else {
        subtotalAfterDiscount -= getCustomDiscountFixedTotal();
        subtotalAfterDiscount -= getCustomDiscountPercentAmount();
    }

    const promotionAmounts = getAppliedPromotionAmounts();
    subtotalAfterDiscount -= promotionAmounts.totalAppliedAmount;
    subtotalAfterDiscount -= getSelectedDraftVoucherTotal(packagePrice);

    if (subtotalAfterDiscount < 0) subtotalAfterDiscount = 0;

    const rows = document.querySelectorAll('.payment-method-row');
    const eppTransactions = [];
    const allPayments = [];
    let totalEPPFee = 0;
    let totalPayment = 0;

    rows.forEach((row, index) => {
        const methodSelect = row.querySelector('.payment-method');
        const amountTypeSelect = row.querySelector('.amount-type');
        const amountValueInput = row.querySelector('.amount-value');
        const bankSelect = row.querySelector('.epp-bank');
        const tenureSelect = row.querySelector('.epp-tenure');

        if (!methodSelect || !amountTypeSelect || !amountValueInput) return;

        const method = methodSelect.value;
        const amountType = amountTypeSelect.value;
        const amountValue = parseFloat(amountValueInput.value || 0);

        if (amountValue <= 0) return;

        // Calculate payment amount
        let paymentAmount = 0;
        if (amountType === 'percent') {
            paymentAmount = subtotalAfterDiscount * (amountValue / 100);
        } else {
            paymentAmount = amountValue;
        }

        totalPayment += paymentAmount;

        // Store payment info for structure notice
        let methodLabel = method === 'cash' ? 'Cash' : (method === 'credit_card' ? 'Credit Card' : 'Credit Card EPP');
        if (method === 'credit_card_epp' && bankSelect && tenureSelect) {
            methodLabel = `${bankSelect.value} ${tenureSelect.value}mths`;
        }
        allPayments.push(`Payment ${allPayments.length + 1}: RM ${formatAmount(paymentAmount)} (${methodLabel})`);

        // If EPP, calculate fee
        if (method === 'credit_card_epp' && bankSelect && tenureSelect) {
            const bank = bankSelect.value;
            const tenure = parseInt(tenureSelect.value);
            const rate = getEPPRate(bank, tenure);

            if (rate) {
                const fee = calculateEPPFee(paymentAmount, bank, tenure);
                totalEPPFee += fee;
                eppTransactions.push({
                    bank: bank,
                    tenure: tenure,
                    amount: paymentAmount
                });
            }
        }
    });

    // Format EPP fee description for the "Bank Processing Fee" item
    let description = '';
    if (eppTransactions.length > 0) {
        description = eppTransactions.map(t =>
            `${t.bank} EPP ${t.tenure} Months - RM${Math.round(t.amount)}`
        ).join(', ');
    }

    return {
        total_fee: totalEPPFee,
        description: description,
        total_payment: totalPayment,
        payment_structure: allPayments.join(' | ')
    };
}

// Add payment method row
function addPaymentMethodRow() {
    const container = document.getElementById('paymentMethodsContainer');
    if (!container) return;

    const index = paymentMethodCounter++;
    const rowHTML = createPaymentMethodRow(index);
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = rowHTML;
    const row = tempDiv.firstElementChild;

    container.appendChild(row);

    // Initialize tenure options for EPP
    if (index === 0) {
        // Set default for first row: Cash, 100%
        const methodSelect = row.querySelector('.payment-method');
        const amountTypeSelect = row.querySelector('.amount-type');
        const amountValueInput = row.querySelector('.amount-value');
        if (methodSelect) methodSelect.value = 'cash';
        if (amountTypeSelect) amountTypeSelect.value = 'percent';
        if (amountValueInput) amountValueInput.value = '100';
    } else {
        // For new rows, initialize tenure if EPP
        updateTenureOptions(index);
    }

    // Attach event listeners
    attachPaymentMethodListeners(row, index);
    updateInvoicePreview();
}

// Remove payment method row
function removePaymentMethodRow(index) {
    const row = document.querySelector(`.payment-method-row[data-index="${index}"]`);
    if (row) {
        row.remove();
        updateInvoicePreview();
    }
}

// Attach event listeners to payment method row
function attachPaymentMethodListeners(row, index) {
    const methodSelect = row.querySelector('.payment-method');
    const amountTypeSelect = row.querySelector('.amount-type');
    const amountValueInput = row.querySelector('.amount-value');
    const bankSelect = row.querySelector('.epp-bank');
    const tenureSelect = row.querySelector('.epp-tenure');
    const removeBtn = row.querySelector('.remove-payment-method');

    if (methodSelect) {
        methodSelect.addEventListener('change', () => {
            updatePaymentMethodInfo(index);
            updateInvoicePreview();
        });
    }

    if (amountTypeSelect) {
        amountTypeSelect.addEventListener('change', () => {
            updatePaymentMethodInfo(index);
            updateInvoicePreview();
        });
    }

    if (amountValueInput) {
        amountValueInput.addEventListener('input', () => {
            updatePaymentMethodInfo(index);
            updateInvoicePreview();
        });
    }

    if (bankSelect) {
        bankSelect.addEventListener('change', () => {
            updateTenureOptions(index);
            updatePaymentMethodInfo(index);
            updateInvoicePreview();
        });
    }

    if (tenureSelect) {
        tenureSelect.addEventListener('change', () => {
            updatePaymentMethodInfo(index);
            updateInvoicePreview();
        });
    }

    if (removeBtn) {
        removeBtn.addEventListener('click', () => {
            removePaymentMethodRow(index);
        });
    }
}

// Update invoice items preview
function updateInvoicePreview() {
    const packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0);
    // CEO discount takes priority over custom discounts when entered.
    const ceoDiscountValue = document.getElementById('ceoDiscount')?.value?.trim() || '';
    const ceoDiscount = parseDiscount(ceoDiscountValue);
    updatePromotionOptionsUI();

    const itemsList = document.getElementById('quotationItemsList');
    if (!itemsList) return;

    // Clear existing items
    itemsList.innerHTML = '';

    // Add package item
    const packageName = document.getElementById('packageName')?.value || 'Package Item';
    const packageItem = document.createElement('div');
    packageItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
    packageItem.innerHTML = `
                <div class="flex-1">
                    <div class="font-medium text-gray-900">${packageName}</div>
                    <div class="text-sm text-gray-600">1 × RM ${packagePrice.toFixed(2)}</div>
                </div>
                <div class="font-semibold text-gray-900">RM ${packagePrice.toFixed(2)}</div>
            `;
    itemsList.appendChild(packageItem);

    const promotionAmounts = getAppliedPromotionAmounts();

    if (promotionAmounts.earnNowAppliedAmount > 0) {
        const earnNowItem = document.createElement('div');
        earnNowItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
        earnNowItem.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-amber-600">Earn Now Rebate</div>
                        <div class="text-[10px] text-amber-500 font-bold uppercase tracking-tight">Agent-selected rebate (Panel Qty: ${promotionAmounts.panelQty})</div>
                    </div>
                    <div class="font-semibold text-amber-600">-RM ${promotionAmounts.earnNowAppliedAmount.toFixed(2)}</div>
                `;
        itemsList.appendChild(earnNowItem);
    }

    if (promotionAmounts.earthMonthAppliedAmount > 0) {
        const earthMonthItem = document.createElement('div');
        earthMonthItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
        earthMonthItem.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-emerald-600">Earth Month Go Green Bonus</div>
                        <div class="text-[10px] text-emerald-500 font-bold uppercase tracking-tight">Agent-selected bonus (Panel Qty: ${promotionAmounts.panelQty})</div>
                    </div>
                    <div class="font-semibold text-emerald-600">-RM ${promotionAmounts.earthMonthAppliedAmount.toFixed(2)}</div>
                `;
        itemsList.appendChild(earthMonthItem);
    }

    if (promotionAmounts.parentsDayAppliedAmount > 0) {
        const parentsDayItem = document.createElement('div');
        parentsDayItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
        parentsDayItem.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-pink-600">Parents' Day PROMO 双亲节优惠</div>
                        <div class="text-[10px] text-pink-500 font-bold uppercase tracking-tight">Auto-applied discount (Panel Qty: ${promotionAmounts.panelQty})</div>
                    </div>
                    <div class="font-semibold text-pink-600">-RM ${promotionAmounts.parentsDayAppliedAmount.toFixed(2)}</div>
                `;
        itemsList.appendChild(parentsDayItem);
    }

    let subtotal = packagePrice - promotionAmounts.totalAppliedAmount;

    // Add Extra Items
    getAdditionalInvoiceItems().forEach(item => {
        const itemToneClass = item.item_kind === 'ballast'
            ? 'text-cyan-800'
            : item.item_kind === 'ats'
                ? 'text-orange-800'
                : item.item_kind === 'micro_inverter'
                    ? 'text-amber-800'
                    : 'text-gray-900';
        const el = document.createElement('div');
        el.className = 'flex justify-between items-center py-2 border-b border-gray-200';
        el.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium ${itemToneClass}">${item.description || 'Unnamed Item'}</div>
                        <div class="text-sm text-gray-600">${item.qty} × RM ${item.unit_price.toFixed(2)}</div>
                    </div>
                    <div class="font-semibold ${itemToneClass}">RM ${item.total_price.toFixed(2)}</div>
                `;
        itemsList.appendChild(el);
        subtotal += item.total_price;
    });

    // Validate extra items discount cap (5% of package price)
    const extraItemsNegative = getExtraItemsNegativeTotal(); // <= 0
    const maxAllowedNegative = -(packagePrice * EXTRA_ITEMS_MAX_DISCOUNT_PERCENT / 100);
    const extraItemsDiscountWarning = document.getElementById('extraItemsDiscountWarning');
    if (extraItemsNegative < maxAllowedNegative && packagePrice > 0) {
        window._extraItemsDiscountExceeded = true;
        if (extraItemsDiscountWarning) {
            extraItemsDiscountWarning.classList.remove('hidden');
            extraItemsDiscountWarning.textContent = `Additional items discount exceeds the maximum allowed (${EXTRA_ITEMS_MAX_DISCOUNT_PERCENT}% of package price = RM ${Math.abs(maxAllowedNegative).toFixed(2)}).`;
        }
    } else {
        window._extraItemsDiscountExceeded = false;
        if (extraItemsDiscountWarning) extraItemsDiscountWarning.classList.add('hidden');
    }

    // Add discount line items.
    // When CEO discount is active, it replaces all custom discounts (no cap applies).
    // Otherwise render each structured custom discount.
    const discountLabel = ceoDiscountValue ? "CEO's SPECIAL DISCOUNT" : 'Discount';
    if (ceoDiscountValue) {
        if (ceoDiscount.fixed > 0) {
            const fixedDiscountItem = document.createElement('div');
            fixedDiscountItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
            fixedDiscountItem.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-red-600">${discountLabel} (RM ${ceoDiscount.fixed.toFixed(2)})</div>
                    </div>
                    <div class="font-semibold text-red-600">-RM ${ceoDiscount.fixed.toFixed(2)}</div>
                `;
            itemsList.appendChild(fixedDiscountItem);
            subtotal -= ceoDiscount.fixed;
        }
        if (ceoDiscount.percent > 0) {
            const percentAmount = packagePrice * (ceoDiscount.percent / 100);
            const percentDiscountItem = document.createElement('div');
            percentDiscountItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
            percentDiscountItem.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-red-600">${discountLabel} (${ceoDiscount.percent}%)</div>
                    </div>
                    <div class="font-semibold text-red-600">-RM ${percentAmount.toFixed(2)}</div>
                `;
            itemsList.appendChild(percentDiscountItem);
            subtotal -= percentAmount;
        }
    } else {
        customDiscounts.forEach((d) => {
            const amount = parseFloat(d.amount) || 0;
            if (amount <= 0) return;
            const label = d.type === 'percent' ? `${d.value}%` : d.type === 'max_minus_percent' ? `Keep ${d.value}% Quota` : d.type === 'max_minus_fixed' ? `Keep RM ${(parseFloat(d.value) || 0).toFixed(2)} Quota` : `RM ${(parseFloat(d.value) || 0).toFixed(2)}`;
            const item = document.createElement('div');
            item.className = 'flex justify-between items-center py-2 border-b border-gray-200';
            item.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-red-600">Discount (${label})</div>
                        ${d.description ? `<div class="text-xs text-gray-500">${d.description}</div>` : ''}
                    </div>
                    <div class="font-semibold text-red-600">-RM ${amount.toFixed(2)}</div>
                `;
            itemsList.appendChild(item);
            subtotal -= amount;
        });
    }

    const voucherRows = buildDraftVoucherRows(packagePrice);
    voucherRows.forEach((voucher) => {
        const voucherItem = document.createElement('div');
        voucherItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
        voucherItem.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-amber-700">${voucher.title}</div>
                        <div class="text-sm text-amber-600">${voucher.code || 'Voucher'} • ${voucher.label}</div>
                    </div>
                    <div class="font-semibold text-amber-700">-RM ${voucher.amount.toFixed(2)}</div>
                `;
        itemsList.appendChild(voucherItem);
        subtotal -= voucher.amount;
    });

    // Auto-trim custom discounts if vouchers/promos pushed over budget.
    autoTrimCustomDiscounts();
    // Validation for package discount budget.
    // CEO discount bypasses; missing nett_price falls back to 7% of package price.
    syncDiscountGivenBridge();
    validateDiscountLimit();
    renderAppliedDiscounts();
    updateDiscountSummaryBar();
    renderDiscountVoucherSummary();

    const trueSubtotal = subtotal;
    if (trueSubtotal <= 0) {
        window._subtotalIsZeroOrNegative = true;
    } else {
        window._subtotalIsZeroOrNegative = false;
    }

    // Ensure subtotal doesn't go negative
    if (subtotal < 0) subtotal = 0;

    // Store subtotal after discount for payment calculation
    const subtotalAfterDiscount = subtotal;

    // Calculate EPP fees
    const eppData = calculateAllEPPFees();

    // Add EPP fee item if exists
    if (eppData.total_fee > 0 && eppData.description) {
        const eppFeeItem = document.createElement('div');
        eppFeeItem.className = 'flex justify-between items-center py-2 border-b border-gray-200';
        eppFeeItem.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium text-purple-700">Bank Processing Fee</div>
                        <div class="text-sm text-gray-600">${eppData.description}</div>
                    </div>
                    <div class="font-semibold text-purple-700">RM ${eppData.total_fee.toFixed(2)}</div>
                `;
        itemsList.appendChild(eppFeeItem);
        subtotal += eppData.total_fee;
    }

    // Update payment summary
    const totalPaymentDisplay = document.getElementById('totalPaymentAmount');
    const unpaidBalanceDisplay = document.getElementById('unpaidBalanceAmount');
    const totalEPPFeesDisplay = document.getElementById('totalEPPFees');

    if (totalPaymentDisplay) {
        const paymentPercent = subtotalAfterDiscount > 0 ? (eppData.total_payment / subtotalAfterDiscount * 100) : 0;
        totalPaymentDisplay.textContent = `RM ${formatAmount(eppData.total_payment)} (${paymentPercent.toFixed(2)}%)`;

        if (Math.abs(paymentPercent - 100) < 0.01) {
            totalPaymentDisplay.classList.add('text-green-600');
            totalPaymentDisplay.classList.remove('text-red-600');
        } else {
            totalPaymentDisplay.classList.add('text-red-600');
            totalPaymentDisplay.classList.remove('text-green-600');
        }

        // Calculate and display Unpaid Balance
        if (unpaidBalanceDisplay) {
            const unpaidAmount = Math.max(0, subtotalAfterDiscount - eppData.total_payment);
            const unpaidPercent = Math.max(0, 100 - paymentPercent);

            unpaidBalanceDisplay.textContent = `RM ${formatAmount(unpaidAmount)} (${unpaidPercent.toFixed(2)}%)`;

            if (unpaidAmount < 0.01) {
                unpaidBalanceDisplay.classList.add('text-green-600');
                unpaidBalanceDisplay.classList.remove('text-red-600');
            } else {
                unpaidBalanceDisplay.classList.add('text-red-600');
                unpaidBalanceDisplay.classList.remove('text-green-600');
            }
        }
    }
    if (totalEPPFeesDisplay) {
        totalEPPFeesDisplay.textContent = `RM ${formatAmount(eppData.total_fee)}`;
    }

    // Calculate SST (6%)
    const applySST = document.getElementById('applySST')?.checked || false;
    const sstRate = applySST ? 6.0 : 0.0;
    const sstAmount = applySST ? (subtotal * (sstRate / 100)) : 0;
    const totalAmount = subtotal + sstAmount;

    // Update totals
    document.getElementById('subtotal').textContent = `RM ${subtotal.toFixed(2)}`;
    const sstLabel = document.querySelector('label[for="applySST"]');
    if (sstLabel) sstLabel.textContent = `Apply 6% SST (Sales & Service Tax)${applySST ? ' - RM ' + sstAmount.toFixed(2) : ''}`;

    // Show/hide SST row based on checkbox
    const sstRow = document.getElementById('sstRow');
    const sstAmountElement = document.getElementById('sstAmount');
    if (sstRow) {
        sstRow.style.display = applySST ? 'flex' : 'none';
    }
    if (sstAmountElement) {
        sstAmountElement.textContent = `RM ${sstAmount.toFixed(2)}`;
    }
    document.getElementById('totalAmount').textContent = `RM ${totalAmount.toFixed(2)}`;
    updateWorkspaceStatuses();
    updateRoiCalculator(totalAmount);
    if (window.TnbSubsidySlider) window.TnbSubsidySlider.refresh();
}

function updateRoiCalculator(finalTotalAmount) {
    const section = document.getElementById('roiCalculatorSection');
    const badge = document.getElementById('roiLiveBadge');
    if (!section) return;

    // Final total = system cost for ROI purposes
    const systemCost = parseFloat(finalTotalAmount) || 0;

    // SURIA RM3,000 govt subsidy is NOT a discount and never changes the
    // invoice. It is claimable on successful installation, so for ROI we
    // measure return against the net out-of-pocket cost after the subsidy.
    const suriaApplied = document.getElementById('applySuriaRebate')?.checked || false;
    const suriaSubsidy = suriaApplied ? SURIA_REBATE_AMOUNT : 0;
    const effectiveCost = Math.max(0, systemCost - suriaSubsidy);

    // Monthly savings: override takes priority, else fall back to estimated_saving hidden field
    const overrideEl = document.getElementById('roiMonthlySavingsOverride');
    const overrideVal = parseFloat(overrideEl?.value);
    const hasOverride = Number.isFinite(overrideVal) && overrideVal >= 0;

    let monthlySavings = null;
    if (hasOverride) {
        monthlySavings = overrideVal;
    } else {
        const estimatedSavingEl = document.getElementById('estimatedSaving');
        const estimatedSaving = parseFloat(estimatedSavingEl?.value);
        if (Number.isFinite(estimatedSaving) && estimatedSaving > 0) {
            monthlySavings = estimatedSaving;
        }
    }

    // Update display elements
    const monthlySavingsEl = document.getElementById('roiMonthlySavings');
    const systemCostEl = document.getElementById('roiSystemCost');
    const annualPercentEl = document.getElementById('roiAnnualPercent');
    const paybackEl = document.getElementById('roiPaybackPeriod');

    if (monthlySavingsEl) {
        monthlySavingsEl.textContent = monthlySavings !== null
            ? `RM ${monthlySavings.toFixed(2)}`
            : 'RM —';
    }
    if (systemCostEl) {
        systemCostEl.textContent = systemCost > 0
            ? `RM ${systemCost.toFixed(2)}`
            : 'RM —';
    }

    // Show the net cost used for ROI when the SURIA subsidy is toggled on.
    const suriaNoteEl = document.getElementById('roiSuriaNote');
    if (suriaNoteEl) {
        if (suriaApplied && systemCost > 0) {
            suriaNoteEl.textContent = `− SURIA RM ${SURIA_REBATE_AMOUNT.toFixed(2)} → Net RM ${effectiveCost.toFixed(2)} used for ROI`;
            suriaNoteEl.classList.remove('hidden');
        } else {
            suriaNoteEl.textContent = '';
            suriaNoteEl.classList.add('hidden');
        }
    }

    let annualRoiDisplay = '— %';
    let paybackDisplay = '— yr';

    if (monthlySavings !== null && effectiveCost > 0 && monthlySavings > 0) {
        const annualSavings = monthlySavings * 12;
        const annualRoi = (annualSavings / effectiveCost) * 100;
        const payback = effectiveCost / annualSavings;

        annualRoiDisplay = `${annualRoi.toFixed(1)}%`;
        paybackDisplay = `${payback.toFixed(1)} yr`;
    }

    if (annualPercentEl) annualPercentEl.textContent = annualRoiDisplay;
    if (paybackEl) paybackEl.textContent = paybackDisplay;

    // Live badge styling based on data quality
    if (badge) {
        if (monthlySavings !== null && systemCost > 0) {
            badge.className = 'rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 uppercase tracking-wide';
        } else {
            badge.className = 'rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide';
        }
    }
}

function hideAllUI() {
    const packageIdForm = document.getElementById('packageIdForm');
    const quotationFormContainer = document.getElementById('quotationFormContainer');
    const errorMessage = document.getElementById('errorMessage');
    const warningMessage = document.getElementById('warningMessage');

    if (packageIdForm) packageIdForm.classList.add('hidden');
    if (quotationFormContainer) quotationFormContainer.classList.add('hidden');
    if (errorMessage) errorMessage.classList.add('hidden');
    if (warningMessage) warningMessage.classList.add('hidden');
}

function pageLog(msg, color = 'gray-400') {
    const log = document.getElementById('debugLog');
    if (log) {
        const span = document.createElement('div');
        span.textContent = `> ${msg}`;
        log.appendChild(span);
    }
    console.log(`[PageLog] ${msg}`);
}

function updateWorkspaceStatuses() {
    window.InvoicePageShared.applyCommonWorkspaceStatuses({
        selectedDraftVoucherCount: selectedDraftVouchers.length,
        setSectionStatus: window.InvoicePageShared.setSectionStatus,
        refreshActiveWorkspaceSection: window.InvoicePageShared.refreshActiveWorkspaceSection
    });
}

function getSelectedDraftVoucherIds() {
    return selectedDraftVouchers
        .map((voucher) => String(voucher?.id || voucher?.bubble_id || ''))
        .filter(Boolean);
}

function getSelectedDraftVoucherTotal(packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0)) {
    return selectedDraftVouchers.reduce((sum, voucher) => {
        const fixedAmount = parseFloat(voucher?.discountAmount || 0) || 0;
        const percentAmount = (parseFloat(voucher?.discountPercent || 0) || 0) > 0
            ? packagePrice * ((parseFloat(voucher.discountPercent) || 0) / 100)
            : 0;
        return sum + fixedAmount + percentAmount;
    }, 0);
}

function buildDraftVoucherRows(packagePrice = parseFloat(document.getElementById('packagePrice')?.value || 0)) {
    return selectedDraftVouchers
        .map((voucher) => {
            const fixedAmount = parseFloat(voucher?.discountAmount || 0) || 0;
            const percentValue = parseFloat(voucher?.discountPercent || 0) || 0;
            const amount = fixedAmount > 0 ? fixedAmount : packagePrice * (percentValue / 100);
            if (amount <= 0) return null;
            return {
                id: String(voucher?.id || voucher?.bubble_id || ''),
                title: voucher?.title || voucher?.code || 'Voucher',
                code: voucher?.code || '',
                amount,
                label: fixedAmount > 0 ? `RM ${fixedAmount.toFixed(2)}` : `${percentValue}%`
            };
        })
        .filter(Boolean);
}

async function loadDraftVoucherStepForPackage(packageId, { scrollToSection = false } = {}) {
    const hint = document.getElementById('voucherInlineHint');
    const root = document.getElementById('voucherStepRoot');
    if (!root || !window.InvoiceVoucherStep) return;
    if (!packageId) {
        selectedDraftVouchers = [];
        root.classList.add('hidden');
        if (hint) {
            hint.textContent = 'Select a package to load available vouchers.';
            hint.classList.remove('hidden');
        }
        updateInvoicePreview();
        updateWorkspaceStatuses();
        return;
    }

    if (!inlineVoucherStep) {
        inlineVoucherStep = window.InvoiceVoucherStep.create(root, {
            title: 'Voucher Selection',
            subtitle: 'Select vouchers before saving so the final quotation total stays clear on one screen.',
            showHeader: false,
            embedded: true,
            showFooter: false,
            onChange: ({ selectedVouchers = [] }) => {
                selectedDraftVouchers = selectedVouchers;
                updateInvoicePreview();
                updateWorkspaceStatuses();
            }
        });
    }

    try {
        const payload = await window.InvoicePageShared.fetchVoucherPreviewData(packageId);
        hint?.classList.add('hidden');
        root.classList.remove('hidden');
        await inlineVoucherStep.loadPayload(payload, {
            selectedIds: getSelectedDraftVoucherIds()
        });
        updateWorkspaceStatuses();
        if (scrollToSection) {
            window.InvoicePageShared.scrollToWorkspaceSection('voucher-selection');
        }
    } catch (error) {
        root.classList.add('hidden');
        selectedDraftVouchers = [];
        if (hint) {
            hint.textContent = error.message || 'Unable to load vouchers for this package.';
            hint.classList.remove('hidden');
        }
        updateInvoicePreview();
        updateWorkspaceStatuses();
    }
}

// Initialize preview on page load
document.addEventListener('DOMContentLoaded', async function () {
    await loadAtsAddonPrice();
    console.log('DOM Content Loaded - Initializing Creation Page');
    window.InvoicePageShared.initializeInvoicePageBase();
    window.InvoicePageShared.initWorkspaceShell({ updateWorkspaceStatuses });

    const detectionStatus = document.getElementById('detectionStatus');
    const detectedPackageIdEl = document.getElementById('detectedPackageId');

    // 1. Initial State: Force hide everything immediately
    hideAllUI();
    pageLog('Initializing creation page...');

    // 2. Fetch User Profile (non-blocking for UI)
    window.InvoicePageShared.fetchUserProfile();

    // 3. Parse URL parameters
    const urlParams = new URLSearchParams(window.location.search);
    const packageId = urlParams.get('linked_package') || urlParams.get('package_id');
    const panelQty = urlParams.get('panel_qty');
    const panelRating = urlParams.get('panel_rating');
    const packageType = urlParams.get('package_type') || urlParams.get('type');
    const systemPhase = urlParams.get('system_phase') || urlParams.get('systemPhase');
    const inverterType = urlParams.get('inverter_type') || urlParams.get('inverterType');
    const batterySize = normalizeBatteryQuotationSize(urlParams.get('battery_size') || urlParams.get('batterySize'));
    const editInvoiceId = urlParams.get('edit_invoice_id') || urlParams.get('id');
    const selectedReferralFromUrl = urlParams.get('linked_referral') || '';
    referralInvoiceFilterId = editInvoiceId || null;

    await fetchAssignedReferralLeads(selectedReferralFromUrl, {
        autofillSelection: Boolean(selectedReferralFromUrl)
    });

    if (packageId) {
        if (detectedPackageIdEl) detectedPackageIdEl.textContent = packageId;
        if (detectionStatus) detectionStatus.textContent = 'PACKAGE DETECTED';
        pageLog(`URL contains package ID: ${packageId}`);
    } else if (panelQty && panelRating) {
        if (detectionStatus) detectionStatus.textContent = 'PANEL SPECS DETECTED';
        pageLog(`URL contains specs: ${panelQty} panels @ ${panelRating}`);
    } else {
        if (detectionStatus) detectionStatus.textContent = 'NO PACKAGE PARAMS';
        pageLog('No package identification found in URL.');
    }

    // 4. Initialization Logic Branching
    try {
        // BRANCH A: Edit Mode
        if (editInvoiceId && (window.location.pathname.includes('edit-invoice') || urlParams.get('edit_invoice_id'))) {
            pageLog(`Entering Edit Mode for: ${editInvoiceId}`);
            window.isEditMode = true;
            window.editInvoiceId = editInvoiceId;

            document.querySelector('h1').textContent = 'Edit Quotation';
            const submitBtn = document.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.textContent = 'Save New Version';

            showWarning('Loading your quotation...');

            const res = await fetch(`/api/v1/invoices/${editInvoiceId}`);
            if (!res.ok) throw new Error('Failed to fetch invoice');
            const json = await res.json();

            if (json.success && json.data) {
                const inv = json.data;
                const invPackageId = inv.linked_package || inv.legacy_pid_to_be_deleted || inv.package_id;

                if (invPackageId) {
                    pageLog(`Invoice linked to package: ${invPackageId}`);
                    await fetchPackageDetails(invPackageId);
                } else {
                    showWarning(`⚠️ This invoice doesn't have a package.`);
                    document.getElementById('packageIdForm').classList.remove('hidden');
                }

                // ... pre-fill logic
                window.InvoicePageShared.setCustomerContactFields({
                    name: inv.customer_name_snapshot,
                    phone: inv.customer_phone_snapshot,
                    address: inv.customer_address_snapshot
                });
                const segmentSelect = document.getElementById('customerSegment');
                if (segmentSelect) segmentSelect.value = inv.customer_segment || '';
                setHiddenFieldValue('customerAverageTnb', inv.customer_average_tnb);
                setHiddenFieldValue('estimatedSaving', inv.estimated_saving);
                setHiddenFieldValue('estimatedNewBillAmount', inv.estimated_new_bill_amount);
                setHiddenFieldValue('solarSunPeakHour', inv.solar_sun_peak_hour);
                setHiddenFieldValue('solarMorningUsagePercent', inv.solar_morning_usage_percent);
                if (inv.linked_referral) applyAssignedReferralSelection(inv.linked_referral, { autofill: false });

                window.InvoicePageShared.applyDiscountValue(
                    window.InvoicePageShared.formatDiscountValue({
                        fixedAmount: inv.discount_fixed,
                        percent: inv.discount_percent
                    })
                );

                if (inv.sst_amount > 0) document.getElementById('applySST').checked = true;
                window.currentAgentMarkup = inv.agent_markup || 0;

    if (inv.items) {
                    let ballastQty = 0;
                    let atsQty = 0;
                    inv.items.forEach(item => {
                        const type = (item.item_type || '').toLowerCase();
                        if (type === 'extra' || (!type && !item.is_a_package)) {
                            if (isBallastItem(item)) {
                                ballastQty += parseInt(item.qty, 10) || Math.round((parseFloat(item.total_price) || 0) / BALLAST_UNIT_PRICE) || 0;
                            } else if (isATSItem(item)) {
                                atsQty += parseInt(item.qty, 10) || Math.round((parseFloat(item.total_price) || 0) / ATS_ADDON_PRICE) || 0;
                            } else {
                                addManualItem({
                                    description: item.description,
                                    qty: parseFloat(item.qty) || 1,
                                    unit_price: parseFloat(item.unit_price) || 0,
                                    linked_product: item.linked_product || null
                                });
                            }
                        }
                    });
                    setBallastQty(ballastQty);
                    setAtsQty(atsQty);
                }

                const earnNowApplied = inv.items.some((item) => String(item?.description || '').toLowerCase().includes('earn now rebate'));
                const earthMonthApplied = inv.items.some((item) => String(item?.description || '').toLowerCase().includes('earth month go green bonus'));
                const parentsDayApplied = inv.items.some((item) => String(item?.description || '').toLowerCase().includes('parents\' day promo') || String(item?.description || '').includes('双亲节'));
                const suriaRebateApplied = false;
                loadedPromotionSelections = {
                    earnNowApplied,
                    earthMonthApplied,
                    parentsDayApplied,
                    suriaRebateApplied
                };
                const earnNowToggle = document.getElementById('applyEarnNowRebate');
                const earthMonthToggle = document.getElementById('applyEarthMonthGoGreenBonus');
                const parentsDayToggle = document.getElementById('applyParentsDayPromo');
                if (earnNowToggle) earnNowToggle.checked = earnNowApplied;
                if (earthMonthToggle) earthMonthToggle.checked = earthMonthApplied;
                if (parentsDayToggle) parentsDayToggle.checked = parentsDayApplied;

                // Clear loading warning if everything is okay
                document.getElementById('warningMessage').classList.add('hidden');
            } else {
                throw new Error(json.error || 'Failed to load invoice data');
            }
        }
        // BRANCH B: Direct Creation with Package ID
        else if (packageId) {
            pageLog('Attempting to fetch package details...');
            showWarning('Loading package details...');
            await fetchPackageDetails(packageId);
            syncBatteryItemFromSelection(batterySize);
            pageLog('Package details loaded successfully.');
            addPaymentMethodRow();
            // Clear loading warning
            document.getElementById('warningMessage').classList.add('hidden');
        }
        // BRANCH C: Panel/Rating Lookup
        else if (panelQty && panelRating) {
            pageLog(`Attempting lookup for ${panelQty} panels @ ${panelRating}...`);
            showWarning('🔍 Searching for the best solar package for you...');

            const ratingInt = parseInt(panelRating.replace(/\D/g, ''));
            const lookupParams = new URLSearchParams({
                panelQty,
                panelType: String(ratingInt)
            });
            if (packageType) lookupParams.set('type', packageType);
            if (systemPhase) lookupParams.set('systemPhase', systemPhase);
            if (inverterType) lookupParams.set('inverterType', inverterType);
            const lookupRes = await fetch(`/readonly/package/lookup?${lookupParams.toString()}`);
            const lookupData = await lookupRes.json();

            if (lookupData.package || (lookupData.packages && lookupData.packages.length > 0)) {
                const pkg = lookupData.package || lookupData.packages[0];
                pageLog(`Lookup found: ${pkg.package_name} (${pkg.bubble_id})`);
                await showPackage(pkg);
                syncBatteryItemFromSelection(batterySize);
                document.getElementById('warningMessage').classList.add('hidden');
            } else {
                throw new Error(`No package found matching ${panelQty} panels @ ${panelRating}`);
            }
            addPaymentMethodRow();
        }
        // BRANCH D: Browse Mode
        else {
            pageLog('No parameters found, prompting user to browse.');
            document.getElementById('packageIdForm').classList.remove('hidden');
            addPaymentMethodRow();
        }
    } catch (err) {
        pageLog(`FATAL ERROR: ${err.message}`, 'red-400');
        showError(`Failed to initialize: ${err.message}`);
        // If it failed but wasn't browse mode, show browse as fallback
        if (!packageId && !(panelQty && panelRating)) {
            document.getElementById('packageIdForm').classList.remove('hidden');
        }
    }

    // Always pre-fill common fields from URL
    window.InvoicePageShared.applyCommonInvoiceQueryPrefill({
        urlParams,
        applySolarSavingsParams,
        applyAssignedReferralSelection
    });

    window.InvoicePageShared.wireCommonInvoicePageInteractions({
        addManualItem,
        applyAssignedReferralSelection,
        updateInvoicePreview,
        getBallastQty,
        addPaymentMethodRow
    });

    initDiscountSection();

    MICRO_INVERTER_MODELS.forEach(model => {
        const input = document.getElementById(`${model.id}_qty`);
        if (input) {
            input.addEventListener('input', updateInvoicePreview);
            input.addEventListener('change', updateInvoicePreview);
        }
    });

    updateBallastLimitText();
    wireAtsSection();
    updatePromotionOptionsUI();
    updateInvoicePreview();
    updateWorkspaceStatuses();

    // CEO Discount: check access and wire up the field
    window.InvoicePageShared.fetchAndApplyCeoDiscountAccess();
});

async function fetchPackageDetails(packageId) {
    try {
        const response = await fetch(`/api/package/${packageId}`);

        // Check response status before parsing JSON
        if (!response.ok) {
            if (response.status === 404) {
                showError(`⚠️ Package Not Found: The Package ID '${packageId}' does not exist in database.`);
            } else if (response.status === 400) {
                showError(`⚠️ Invalid Package ID: '${packageId}' is not a valid ID format.`);
            } else {
                showError(`⚠️ Server Error: Failed to fetch package. Status: ${response.status}`);
            }
            document.getElementById('packageIdForm').classList.remove('hidden');
            return;
        }

        const result = await response.json();

        if (result.success && result.package) {
            showPackage(result.package);
        } else {
            showError(`⚠️ Package Not Found: The Package ID '${packageId}' does not exist in database.`);
            document.getElementById('packageIdForm').classList.remove('hidden');
        }
    } catch (err) {
        console.error('Error fetching package:', err);
        showError(`⚠️ Database Error: Failed to check package. Error: ${err.message}`);
        document.getElementById('packageIdForm').classList.remove('hidden');
    }
}

function showPackage(pkg) {
    console.log('showPackage called with:', pkg);

    // Safety check for null/undefined pkg
    if (!pkg || typeof pkg !== 'object') {
        showError('⚠️ Package data is missing or invalid. Please try again.');
        document.getElementById('packageIdForm').classList.remove('hidden');
        document.getElementById('quotationFormContainer').classList.add('hidden');
        return;
    }

    if (!pkg.bubble_id) {
        console.error('Package object missing bubble_id:', pkg);
        showError('⚠️ Invalid Package Data: Package ID is missing. Please select a valid package.');
        document.getElementById('packageIdForm').classList.remove('hidden');
        document.getElementById('quotationFormContainer').classList.add('hidden');
        return;
    }

    const packageInfo = document.getElementById('quotationFormContainer');
    packageInfo.classList.remove('hidden');

    updatePackageTypeHeader(pkg.type);

    document.getElementById('packageNameDisplay').textContent = pkg.name || pkg.invoice_desc || `Package ${pkg.bubble_id}`;
    document.getElementById('packagePriceDisplay').textContent = `RM ${(parseFloat(pkg.price) || 0).toFixed(2)}`;

    document.getElementById('packagePrice').value = pkg.price || 0;
    document.getElementById('packageName').value = pkg.name || pkg.invoice_desc || `Package ${pkg.bubble_id}`;
    document.getElementById('packageIdHidden').value = pkg.bubble_id;
    window.currentBasePackagePrice = parseFloat(pkg.price) || 0;
    window.currentBasePackageName = pkg.name || pkg.invoice_desc || `Package ${pkg.bubble_id}`;
    window.currentBasePackageDescription = pkg.invoice_desc || '';
    window.currentPackageHybridUpgradeData = null;
    selectedDraftVouchers = [];

    // Store panel quantity for promotion detection
    window.currentPanelQty = pkg.panel_qty || 0;
    setBallastQty(document.getElementById('ballastQty')?.value || 0);
    updatePromotionOptionsUI();

    // Guardrail: nett_price as floor. Falls back to 7% of price if not set.
    window.packageNettPrice = parseFloat(pkg.nett_price) || 0;
    updateDiscountSummaryBar();

    if (pkg.invoice_desc) {
        const descContainer = document.getElementById('packageDescContainer');
        descContainer.classList.remove('hidden');
        document.getElementById('packageDescDisplay').textContent = pkg.invoice_desc;
    }

    loadDraftVoucherStepForPackage(pkg.bubble_id).catch((error) => {
        console.error('Unable to load voucher preview:', error);
    });

    window.InvoicePageShared.applyCommonInvoiceQueryPrefill({
        urlParams: new URLSearchParams(window.location.search),
        applySolarSavingsParams,
        applyAssignedReferralSelection
    });

    loadHybridUpgradeOptions(pkg.bubble_id);
    syncATSAddonBanner();
    updateInvoicePreview();
}

function normalizePackageTypeHeader(rawType) {
    const value = String(rawType || '').trim().toLowerCase();
    if (!value) return null;

    if (value === 'residential' || value === 'resi') {
        return {
            label: 'RESIDENTIAL',
            classes: ['bg-emerald-950']
        };
    }

    if (
        value === 'commercial'
        || value === 'non-resi'
        || value === 'non_resi'
        || value === 'non residential'
        || value === 'non-residential'
    ) {
        return {
            label: 'COMMERCIAL',
            classes: ['bg-slate-900']
        };
    }

    if (value === 'ev charger' || value === 'ev_charger') {
        return {
            label: 'EV CHARGER',
            classes: ['bg-green-900']
        };
    }

    return null;
}

function updatePackageTypeHeader(rawType) {
    const header = document.getElementById('packageTypeHeader');
    const label = document.getElementById('packageTypeHeaderText');
    if (!header || !label) return;

    const config = normalizePackageTypeHeader(rawType);
    header.classList.remove('bg-emerald-950', 'bg-slate-900');

    if (!config) {
        header.classList.add('hidden');
        label.textContent = '';
        return;
    }

    label.textContent = config.label;
    header.classList.add(...config.classes);
    header.classList.remove('hidden');
}

function showError(message) {
    const errorDiv = document.getElementById('errorMessage');
    errorDiv.classList.remove('hidden');
    document.getElementById('errorText').textContent = message;
    updateWorkspaceStatuses();
}

function showWarning(message) {
    const warningDiv = document.getElementById('warningMessage');
    warningDiv.classList.remove('hidden');
    document.getElementById('warningText').textContent = message;
    updateWorkspaceStatuses();
}

function resolveCreateFlowNextUrl(result) {
    if (result?.invoice_link) return result.invoice_link;
    if (result?.data?.shareToken) return `/view/${result.data.shareToken}`;
    if (result?.data?.bubbleId) return `/invoice-office?id=${result.data.bubbleId}`;
    return '/my-invoice';
}

// Handle form submission
document.getElementById('quotationForm')?.addEventListener('submit', async function (e) {
    e.preventDefault();
    const formData = new FormData(this);
    const data = Object.fromEntries(formData);

    console.log('Form Submit Debug:', data);
    console.log('Linked Package Value:', data.linked_package);
    console.log('Hidden Input Value:', document.getElementById('packageIdHidden').value);

    if (!window.InvoicePageShared.validateInvoiceSubmitState({
        extraItemsMaxDiscountPercent: EXTRA_ITEMS_MAX_DISCOUNT_PERCENT
    })) {
        return;
    }

    const restoreSubmitButtonState = window.InvoicePageShared.setSubmitButtonLoadingState(this, 'Creating...');

    // Calculate EPP fees
    const eppData = calculateAllEPPFees();
    const promotionAmounts = getAppliedPromotionAmounts();
    const extraItems = getAdditionalInvoiceItems();

    try {
        const requestData = window.InvoicePageShared.buildInvoiceRequestData({
            formValues: data,
            eppData,
            extraItems,
            voucherIds: getSelectedDraftVoucherIds(),
            additionalFields: {
                // CREATE INVOICE RULE:
                // Promo default is OFF on brand new invoices.
                // DO NOT auto-enable promo during create unless the agent/user explicitly turns it on.
                customer_average_tnb: document.getElementById('customerAverageTnb')?.value || null,
                estimated_saving: document.getElementById('estimatedSaving')?.value || null,
                estimated_new_bill_amount: document.getElementById('estimatedNewBillAmount')?.value || null,
                solar_sun_peak_hour: document.getElementById('solarSunPeakHour')?.value || null,
                solar_morning_usage_percent: document.getElementById('solarMorningUsagePercent')?.value || null,
                apply_earn_now_rebate: promotionAmounts.earnNowAppliedAmount > 0,
                apply_earth_month_go_green_bonus: promotionAmounts.earthMonthAppliedAmount > 0,
                apply_parents_day_promo: promotionAmounts.parentsDayAppliedAmount > 0,
                // Carry the custom discount description(s) to the saved invoice
                // so the discount line reads "<description> (RM X)" instead of a
                // generic "Discount (RM X)". CEO discount keeps its own label.
                discount_description: customDiscounts.map(d => (d.description || '').trim()).filter(Boolean).join(' | ') || null,
                followUpDays: data.follow_up_days || null,
                // TNB Bill Subsidy Promo days from the slider (null = not set).
                tnb_subsidy_days: window.TnbSubsidySlider ? window.TnbSubsidySlider.getDaysForSave() : null
            }
        });

        // Handle Edit Mode vs Create Mode
        let endpoint = '/api/v1/invoices/on-the-fly';
        if (window.isEditMode && window.editInvoiceId) {
            endpoint = `/api/v1/invoices/${window.editInvoiceId}/version`;
            // Preserve markup
            requestData.agent_markup = window.currentAgentMarkup || 0;
            // EDIT INVOICE RULE:
            // Must carry the EXISTING invoice promo setting.
            // DO NOT overwrite an existing invoice's promo choice with create-mode defaults.
            // If promo toggles are locked because the campaign ended, preserve the loaded invoice state.
            requestData.apply_earn_now_rebate = false;
            requestData.apply_earth_month_go_green_bonus = false;
            requestData.apply_parents_day_promo = false;
        }

        // Call the API
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData)
        });

        const result = await response.json();

        if (response.ok && result.success) {
            // The invoice is saved either way; this only tells the agent if the TNB subsidy step failed.
            if (result.tnb_subsidy_error) alert(result.tnb_subsidy_error + '\nThe invoice was saved. Set the subsidy again in Invoice Office.');
            window.location.href = resolveCreateFlowNextUrl(result);
        } else {
            alert('Error: ' + (result.error || result.detail || 'Failed to process quotation'));
        }
    } catch (error) {
        alert('Error: ' + error.message);
    } finally {
        restoreSubmitButtonState();
    }
});

// ============================================
// WhatsApp Integration - Uses CustomerManager
// ============================================
function checkWhatsApp() {
    CustomerManager.checkWhatsApp('customerPhone', {
        profilePictureInputId: 'profilePicture',
        profilePreviewId: 'profilePreview'
    });
}

function fillWhatsAppInfo(photoUrl, phone) {
    CustomerManager.fillWhatsAppInfo(photoUrl, phone, 'profilePicture', 'profilePreview');
}

// ============================================
// Live ROI Calculator - Manual override listener
// ============================================
function initRoiOverrideListener() {
    const recomputeRoiFromTotal = function () {
        const totalAmountText = document.getElementById('totalAmount')?.textContent || '';
        const match = totalAmountText.replace(/[^0-9.]/g, '');
        const totalAmount = parseFloat(match) || 0;
        updateRoiCalculator(totalAmount);
    };

    const roiOverride = document.getElementById('roiMonthlySavingsOverride');
    if (roiOverride) {
        roiOverride.addEventListener('input', recomputeRoiFromTotal);
    }

    // SURIA subsidy is ROI-only — re-run the ROI math when it is toggled.
    const suriaToggle = document.getElementById('applySuriaRebate');
    if (suriaToggle) {
        suriaToggle.addEventListener('change', recomputeRoiFromTotal);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRoiOverrideListener);
} else {
    initRoiOverrideListener();
}
