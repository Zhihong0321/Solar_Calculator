# Referrer / Referral — Data Implementation

Scope: **data only**. What we record about referrers, their leads and their deals: where it is stored, who writes it, and how to read it correctly.
Source of truth: the code in this repo plus a read-only inspection of production (`prod_main`) on **2026-11-30**. How completeness was checked is in §16.

---

## 1. The short version

- **Three records carry the referral program:**
  1. **Referrer profile**: a `customer` row (`customer_id = ref_…` from the Referral Portal; older ones `cust_…`). Holds the referrer's contact, bank account, IC and TIN.
  2. **Referral**: one `referral` row per lead (`reflead_…` from the Portal, `ref_…` from this app). Holds the lead's name and phone, status, salesperson and commission.
  3. **Lead profile**: a `customer` row (`cust_…`, `created_by = <referrer's ref_ id>`), created by the Portal only. Holds the lead's location, preferred agent and project type.
- **Referrer of a referral:** `referral.linked_customer_profile` → `customer.customer_id` (real foreign key).
- **Referrer of a deal:** `invoice.linked_referral` → `referral.bubble_id` → `linked_customer_profile`.
- **Salesperson:** `referral.linked_agent` → `"user".bubble_id`. `assigned_agent` is empty on every row.
- **Two systems write this data.** The external **Referral Portal / WhatsApp agent** (`referral.atap.solar`) is the main writer: 387 of 538 live referrals and every referrer bank detail. This repo writes `ref_…` referrals, assigns salespeople and links quotations.
- **Much of the Portal's data is JSON** in `customer.notes`, not in columns (§5.3, §6.3).
- **`customer.bank_name` holds the account holder's name, not the bank.** The bank itself is only in `customer.notes → bankName` (§10).
- **`referral.linked_invoice` holds two kinds of value:** a real `invoice.bubble_id`, or the lead profile's `cust_…` id before any quotation exists.
- **Commission** is on the referral row (`deal_value`, `commission_earned`), at a flat 2%. No payout record exists.

---

## 2. Where is X stored? (index)

| You want… | Stored in | Section |
|---|---|---|
| Who the referrer is (name, phone) | `customer` row = `referral.linked_customer_profile` | §5 |
| Referrer's email, address | `customer.email`, `customer.address` (+ `notes → address`) | §5 |
| Referrer's bank account number | `customer.bank_account` (+ `notes → bankAccount`) | §10 |
| Referrer's account holder name | `customer.bank_name` (+ `notes → bankerName`) | §10 |
| Referrer's bank (Maybank, Public Bank…) | `customer.notes → bankName` only | §10 |
| Referrer's IC / TIN | `customer.ic_number`, `customer.tin` (+ JSON copies) | §10 |
| How the referrer signed up (WhatsApp agent / Portal login) | `customer.created_by`, `notes → source` | §5 |
| Referrer's name-change history | `customer.log`, `customer_history` | §5, §11 |
| The referred lead (name, phone, relationship) | `referral` row | §6 |
| Lead's location | Lead profile `customer.state/city/address` + `notes → leadState/leadCity/leadAddress/area/livingRegion` (rarely `referral.lead_*`) | §6.3 |
| Lead's preferred salesperson | Lead profile `notes → preferredAgentId` | §6.3 |
| Project type (residential / shop-lot / factory) | `referral.project_type` (+ lead `notes → projectType`) | §7 |
| Assigned salesperson | `referral.linked_agent` | §7 |
| Status (Pending / Contacted / Successful / Declined) | `referral.status` | §8 |
| Deal value and commission | `referral.deal_value`, `referral.commission_earned` | §8 |
| Commission paid out | **Not recorded anywhere** | §10 |
| Which referrer a deal belongs to | `invoice.linked_referral` → `referral` → `customer` | §9 |
| Change history of a referral | `audit_log` (`entity_type='referral'`) | §11 |
| WhatsApp messages from referrers | `wa_inbound_inbox` (Jun–Jul 2026 only), by phone | §11 |

---

## 3. Words used in this document

| Word | Meaning |
|---|---|
| **Referrer** | The person who refers someone. Earns commission. |
| **Referrer profile** | The referrer's `customer` row. With the Portal: `customer_id = ref_…`, `remark = 'REFERRAL_ACCOUNT'`. **Not** the referrer's own solar-customer record. |
| **Lead** (referee) | The friend/family member being referred. |
| **Lead profile** | The lead's `customer` row created by the Portal (`cust_…`, `created_by = referrer's ref_ id`). |
| **Referral** | One referrer → one lead record (`referral` row). |
| **Salesperson** | Sales user following up the lead (`"user"`). |
| **Quotation / Invoice** | The deal raised for the lead (`invoice`). |

Not part of this program:
- `referrer` in `invoiceViewRoutes.js` is the **HTTP Referer header** of a page view.
- `"user".introducer` (85 users) records who introduced a **sales agent**, not a customer referral.
- `invoice.normal_commission`, `perf_tier_commission`, `commission_paid`, `agent_monthly_commission`, `generated_commission_report`, `commission_adjustment*` are **salesperson** commission, not referrer commission.

---

## 4. How the pieces connect

```
 ┌─────────────────────────────────────┐
 │ customer — REFERRER PROFILE         │  bank_account, bank_name(=holder), ic_number, tin,
 │ customer_id = ref_…  (old: cust_…)  │  notes JSON {kind, source, bankName, bankerName, …}
 └──────────────┬──────────────────────┘
                │ referral.linked_customer_profile (FK)          customer.created_by = ref_…
                ▼                                                        │
 ┌──────────────────────────────┐ linked_invoice = cust_… ┌──────────────┴───────────────┐
 │ referral                     │────────────────────────►│ customer — LEAD PROFILE      │
 │ bubble_id = reflead_… / ref_…│  (before a quotation)   │ customer_id = cust_…         │
 │ name, mobile_number, status  │                         │ state/city/address,          │
 │ linked_agent ──► "user"      │                         │ notes JSON {leadState, area, │
 │ deal_value, commission_earned│                         │  preferredAgentId, …}        │
 └──────┬───────────────▲───────┘                         └──────────────────────────────┘
        │ linked_invoice│ invoice.linked_referral
        │ (after quote) │
        ▼               │
 ┌──────────────────────────────┐
 │ invoice                      │  + its own NEW customer row for the lead
 │ linked_referral, referrer_name│
 └──────────────────────────────┘
```

---

## 5. The referrer

### 5.1 Two kinds of referrer profile

| | Portal referrer profile | Older referrer profile |
|---|---|---|
| `customer_id` | `ref_…` | `cust_…` |
| Count | **264** (196 have a live referral, **68 have none yet**) | 151 (behind the `ref_` referral rows) |
| `created_by` | `whatsapp_agent` (144) / `referral_portal` (120) | mostly NULL |
| `remark` | `REFERRAL_ACCOUNT` | mostly NULL |
| `lead_source` | `other` | `referral` |
| Bank / IC / TIN | Yes (see §10) | None |
| `notes` | JSON (§5.3) | — |

The 68 referrer profiles without a referral are people who registered with the Portal but have not submitted a lead yet. Count them from `customer`, not from `referral`.

A referrer profile is **not** the referrer's own solar-customer record. 141 of 347 referrers share a phone number with a separate customer who has an invoice. Match on the last 9 digits of the phone to connect them (§12).

### 5.2 Referrer profile columns (`customer`, `customer_id LIKE 'ref\_%'`, 264 rows)

| Column | What it holds | Filled |
|---|---|---:|
| `customer_id` | Referrer id, `ref_` + 12 hex | 264 |
| `name` | Referrer's name. **122 still hold the placeholder `Referral`** until the referrer gives a real name | 264 |
| `phone` | Referrer's WhatsApp/login phone | 264 |
| `email` | Email | 29 |
| `address` | Address | 52 |
| `ic_number` | IC | 61 |
| `tin` | Tax ID | 51 |
| `bank_account` | Account number | 135 |
| `bank_name` | **Account holder name** (see §10) | 135 |
| `created_by` / `updated_by` | `whatsapp_agent`, `referral_portal`, or the referrer's own `ref_…` id when they edit themselves | 264 |
| `lead_source` | `other` | 264 |
| `remark` | `REFERRAL_ACCOUNT` (marks the row as a referrer profile) | 264 |
| `notes` | JSON metadata (§5.3) | 264 |
| `log` | Text log of name changes: `[timestamp] <who> changed Name from <old> to <new>` | 8 |
| `linked_seda_registration` | SEDA link | 1 |

### 5.3 Referrer `notes` JSON (written by the Portal)

| Key | Meaning | Present |
|---|---|---:|
| `kind` | Always `referral_account` | 264 |
| `source` | How they signed up: `whatsapp_agent` (144), `whatsapp_auth` (119, Portal phone login), `sandbox_phone_identity` (1, test) | 264 |
| `createdAt` / `updatedAt` | Portal timestamps | 264 / 147 |
| `canonicalPhone`, `originalWhatsappPhone` | Normalised phone and the raw WhatsApp number (identical on every row today) | 144 |
| `bankAccount` | Account number. **8 referrers have it only here, not in the column** | 143 |
| `bankerName` | Account holder name (same value as column `bank_name`) | 143 |
| `bankName` | The bank itself. **Only stored here** | 51 |
| `icNumber`, `tin`, `address` | Copies of the columns | 61 / 51 / 51 |

Read with `notes::jsonb ->> 'bankName'`. Not every older row is valid JSON, so filter to `customer_id LIKE 'ref\_%'` before casting.

---

## 6. The lead

### 6.1 Where a new lead is stored

**Main record: the `referral` table, one row per lead.** What else is written depends on the channel.

**Referral Portal / WhatsApp agent** (`referral.atap.solar`, the main channel) writes:

| Record | Table | Key fields |
|---|---|---|
| The lead | `referral` | `bubble_id = reflead_…`, `name`, `mobile_number`, `relationship`, `status = 'Pending'`, `project_type`, `linked_agent`, sometimes `lead_state/city/address` |
| Lead profile | `customer` | `customer_id = cust_…`, lead's name/phone, `state/city/address`, `lead_source = 'referral'`, `remark = <relationship>`, `created_by = <referrer's ref_ id>`, `notes` JSON (§6.3) |
| Referrer profile (once, then reused) | `customer` | §5 |

Tied together by:
- `referral.linked_customer_profile` = referrer profile
- `referral.linked_invoice` = lead profile `customer_id` (until a quotation exists)
- lead profile `created_by` = `notes → linkedReferrer` = referrer profile `customer_id` (true on all 393 lead profiles)

**This app's customer referral page** (`/referral-dashboard/:shareToken`, [referralRoutes.js:200](src/modules/Referral/api/referralRoutes.js:200)) writes **only the `referral` row** (`ref_…`). No lead profile.

**After a quotation is made** (§9): `referral.linked_invoice` is overwritten with the invoice id, and the invoice creates its **own** new customer row. The lead profile is left behind and no longer linked from `referral`. 40 lead profiles are in that state today; 38 can be matched back by referrer + phone:
```sql
SELECT l.customer_id AS lead_profile, r.bubble_id AS referral
FROM customer l
JOIN referral r
  ON r.linked_customer_profile = l.created_by
 AND right(regexp_replace(r.mobile_number,'\D','','g'),9) = right(regexp_replace(l.phone,'\D','','g'),9)
WHERE l.created_by LIKE 'ref\_%' AND r.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM referral x WHERE x.linked_invoice = l.customer_id);
```
This returns 70 rows for 38 lead profiles, because some referrers submitted the same phone more than once. Prefer the referral whose `linked_invoice` is a real invoice (37 of the 38 have one).

**All leads of one referrer**: read `referral`, not `customer`:
```sql
SELECT bubble_id, created_at, name, mobile_number, relationship, status
FROM referral
WHERE linked_customer_profile = $1 AND deleted_at IS NULL
ORDER BY created_at DESC;
```

### 6.2 Lead profile columns (`customer`, `created_by LIKE 'ref\_%'`, 393 rows)

| Column | What it holds | Filled |
|---|---|---:|
| `customer_id` | `cust_…` | 393 |
| `name` / `phone` | Lead's name / phone | 380 / 392 |
| `state` / `city` / `address` | **Lead's location** (this is where it actually lives) | 322 / 116 / 77 |
| `created_by` | Referrer profile id | 393 |
| `updated_by` | Referrer id or `System Admin` | 393 |
| `lead_source` | `referral` | 393 |
| `remark` | Relationship (`Friend`, `Other`…) | 393 |
| `notes` | JSON (§6.3) | 393 |

### 6.3 Lead `notes` JSON (written by the Portal)

| Key | Meaning | Present |
|---|---|---:|
| `syncedFromReferralPortal` | Always `true` | 393 |
| `linkedReferrer` | Referrer profile id (= `created_by`) | 393 |
| `relationship` | Relationship to referrer | 393 |
| `projectType` | Same labels as `referral.project_type` | 393 |
| `leadState`, `leadCity`, `leadAddress` | Lead location (state non-empty on 300) | 371 keys |
| `area` | Free-text area (`Kluang`, `JB`, `Mantin, Negeri Sembilan`…) | 155 non-empty |
| `livingRegion` | Free-text region | 22 |
| `preferredAgentId` | Salesperson the referrer asked for. **Only 13 of 140 match a `"user".bubble_id`**; the rest cannot be resolved from `"user"` | 140 |
| `remark` | Extra note | 259 |
| `createdBy` | `whatsapp_agent` (232), `agent_sandbox` (3, test), missing (158) | 235 |
| `createdAt` / `updatedAt` | Portal timestamps | 374 / 19 |

---

## 7. Table `referral` (the core record)

Live rows: **540** total, **538** active (`deleted_at IS NULL`).
Constraints: PK `id`; UNIQUE `bubble_id`; FK `linked_customer_profile → customer.customer_id`.
Indexes: `bubble_id`, `assigned_agent`, `status`, `created_at DESC WHERE deleted_at IS NULL`.
Trigger: every insert/update/delete writes to `audit_log` (§11).

| Column | Type | What it records | Who writes it | Filled (538) | How to use it |
|---|---|---|---|---|---|
| `id` | int PK | Internal row id | DB | 100% | Only for `audit_log.entity_id` |
| `bubble_id` | varchar(50), unique | Referral id. `ref_` = this app / older flow, `reflead_` = Portal | Writer | 100% | The key other tables use |
| `linked_customer_profile` | varchar(50), NOT NULL, FK | **The referrer** | Writer | 100% | Group by it for "per referrer" |
| `name` | varchar(255), NOT NULL | Lead's name | Writer | 100% | |
| `relationship` | varchar(100) | Relationship to referrer | Writer | ~73% | Mixed case (`Friend`/`friend`/`FRIEND`); lowercase before grouping |
| `mobile_number` | varchar(20) | Lead's phone `0XXXXXXXXX` | Writer | ~99.8% | **Not unique**: 59 numbers on 141 rows |
| `status` | varchar(50), default `Pending` | Stage | Writer, then sales/Portal | 100% | §8 |
| `linked_agent` | varchar(50) | Salesperson, `"user".bubble_id` | Portal / manager assign | 346 | §12 |
| `assigned_agent` | varchar | Intended newer copy of assignment | This app only | **0** | Read `COALESCE(NULLIF(assigned_agent,''), linked_agent)` |
| `linked_invoice` | varchar(50) | Invoice id **or** lead profile `cust_…` | Portal, then this app | 388 | 38 invoices + 350 `cust_…`. §9 |
| `possible_linked_invoices` | jsonb | Auto-matched candidate invoices `[{bubbleId, invoiceId, invoiceNumber, matchType: phone\|name}]` | External job | 491 (215 empty) | Suggestions only |
| `deal_value` | numeric | Closed deal value (RM) | Portal / status route | 101 | §8 |
| `commission_earned` | numeric | Referrer commission (RM) | Portal / status route | 101 | §8 |
| `project_type` | varchar | `RESIDENTIAL (2%)`, `SHOP-LOT (2%)`, `FACTORY (1%)`, `OTHERS` | Portal | ~72% | Category only; stored commission is 2% regardless |
| `lead_state` / `lead_city` / `lead_address` | varchar | Lead location | Portal (rarely) | 16 / 15 / 9 | Use the lead profile instead (§6.2) |
| `created_at` / `updated_at` | timestamptz | Row times | DB | 100% | `created_at` = date referred |
| `deleted_at` / `deleted_by` | timestamptz / varchar | Soft delete (who = user bubble_id) | `DELETE /api/v1/referrals/:id` | 2 | **Always filter `deleted_at IS NULL`** |

Columns the code looks for that **do not exist**: `workflow_status`, `preferred_agent`, `state`, `city`, `address` (§15 Q1–Q2).

### 7.1 `ref_` vs `reflead_` rows

| | `ref_` (151) | `reflead_` (387) |
|---|---|---|
| Writer | This app's share-token page, or an earlier import | Referral Portal / WhatsApp agent |
| Referrer | `cust_…` profile | `ref_…` profile |
| Lead profile | none | yes |
| Status | all `Pending` | Pending 254 / Successful 97 / Contacted 19 / Declined 17 |
| Salesperson | 5 | 341 |
| Commission | none | 101 rows |

Only 5 of the 151 `ref_` referrers have an invoice, so most `ref_` rows did **not** come through this app's share-token page; they look like an earlier import.

This app's share-token write ([referralRepo.js:174](src/modules/Referral/services/referralRepo.js:174)): `bubble_id = 'ref_' + 12 hex`; referrer = the shared invoice's customer; `linked_agent` (and `assigned_agent`) = that customer's `created_by` if it is a sales/osa/oum user, else NULL. It rejects a phone already on an active referral (HTTP 409); the phone must match `^0\d{9,10}$`.

---

## 8. Status and commission

| Status | Live | Meaning | Set by |
|---|---:|---|---|
| `Pending` | 405 | New | Default on insert |
| `Contacted` | 19 | Sales reached the lead | Portal / sales |
| `Successful` | 97 | Deal closed → commission due | Portal / sales |
| `Declined` | 17 | Lead said no | Portal / sales |
| *(soft-deleted)* | 2 | Removed by HR/KC/ee-core | `deleted_at` |

No DB check constraint; the pages only know these four values.

**Commission rule in code** ([referralRoutes.js:362](src/modules/Referral/api/referralRoutes.js:362)): status set to `Successful` with a `dealValue` → `commission_earned = deal_value × 0.02`. Every live row with a deal value has exactly 2%, including `FACTORY (1%)`.

- Average deal on `Successful`: RM 30,385.92. Commission on `Successful`: RM 58,948.68.
- 4 `Declined` rows still carry commission (RM 2,174). Count commission **only where `status = 'Successful'`**.

---

## 9. Which referrer a deal belongs to (invoice → referrer)

```
invoice.linked_referral            →  referral.bubble_id
referral.linked_customer_profile   →  customer.customer_id   (the referrer)
```
The referral points back: `referral.linked_invoice = invoice.bubble_id`.

| Field on the invoice | What it is | Reliable? |
|---|---|---|
| `invoice.linked_referral` | The referral this deal came from | **Yes — the key to use** |
| `invoice.referrer_name` | Referrer's name copied as text | No — text only, may be typed or legacy |
| `invoice.lead_source` | Legacy lead source text (`Referral` 117, `Roadshow`, `BNI`…), Apr 2024–Oct 2025, no longer written | No — the current lead source is `customer.lead_source` |

**When the link is written:** only when the salesperson picks the lead in **"Assigned Referral Lead"** on Create/Edit Invoice. On save:
1. `invoice.linked_referral` = referral `bubble_id`.
2. `invoice.referrer_name` = referrer customer's name (unless one was given).
3. `referral.linked_invoice` = this invoice (replaces `cust_…`); any other referral pointing at this invoice is cleared.
4. A **new** customer row is created for the invoice, prefilled from the lead, `lead_source='referral'`, `remark='Assigned referral lead selected: …'`.

Rules: the referral must be assigned to the salesperson saving it; a referral already linked to another existing invoice cannot be picked; a new invoice version keeps `linked_referral` ([invoiceRepo.js:2440](src/modules/Invoicing/services/invoiceRepo.js:2440)).
Code: [invoiceRepo.js:1464](src/modules/Invoicing/services/invoiceRepo.js:1464) (create), [invoiceRepo.js:1971](src/modules/Invoicing/services/invoiceRepo.js:1971) (edit), [invoiceDependencySupport.js:61](src/modules/Invoicing/services/invoiceDependencySupport.js:61) (checks), [invoiceDependencySupport.js:106](src/modules/Invoicing/services/invoiceDependencySupport.js:106) (back-link).

If the customer is typed in by hand instead of picked, **no link is recorded**.

```sql
-- Referrer of one invoice
SELECT i.invoice_number, r.bubble_id AS referral_id, ref.customer_id AS referrer_id,
       COALESCE(ref.name, NULLIF(TRIM(i.referrer_name),'')) AS referrer_name,
       ref.phone AS referrer_phone, r.status, r.commission_earned
FROM invoice i
LEFT JOIN referral r   ON r.bubble_id = i.linked_referral AND r.deleted_at IS NULL
LEFT JOIN customer ref ON ref.customer_id = r.linked_customer_profile
WHERE i.bubble_id = $1;
```

| Invoices (2026-11-30) | Count |
|---|---:|
| Linked by `linked_referral` | 37 |
| …also carrying `referrer_name` | 32 |
| `referrer_name` text only, no referral | 280 |

For the 280 text-only invoices the referrer cannot be identified with certainty.

---

## 10. Referrer payout details (bank, IC, TIN)

**Where:** on the referrer profile (`customer` row of `referral.linked_customer_profile`), once per referrer. Only Portal referrer profiles (`ref_…`) have them; the 151 older `cust_…` referrers have none. No code in this repo reads or writes these fields.

| Data | Column | JSON copy in `notes` | Filled |
|---|---|---|---:|
| Account number | `bank_account` | `bankAccount` | 135 column / 143 JSON (8 JSON-only) |
| **Account holder name** | **`bank_name`** (despite the name) | `bankerName` | 135 / 143 |
| Bank (Maybank, Public Bank, Hong Leong, CIMB…) | — | `bankName` | **51** |
| IC | `ic_number` | `icNumber` | 61 |
| TIN | `tin` | `tin` | 51 |

What the data shows:
- `bank_name` equals `notes → bankerName` on all 135 rows, and equals the referrer's own name on only 27. It is the **holder name**, not the bank.
- 92 referrers have a holder and account number but **no bank name at all**.
- A few `bankName` values are person names (entry mistakes). Treat it as unverified.

**Read it** (column first, JSON as fallback):
```sql
SELECT ref.customer_id, ref.name, ref.phone,
       COALESCE(NULLIF(ref.bank_account,''), ref.notes::jsonb->>'bankAccount') AS account_no,
       COALESCE(NULLIF(ref.bank_name,''),    ref.notes::jsonb->>'bankerName')  AS account_holder,
       ref.notes::jsonb->>'bankName'                                           AS bank,
       ref.ic_number, ref.tin,
       SUM(r.commission_earned) FILTER (WHERE r.status = 'Successful')         AS commission_rm
FROM referral r
JOIN customer ref ON ref.customer_id = r.linked_customer_profile
WHERE r.deleted_at IS NULL AND ref.customer_id LIKE 'ref\_%'
GROUP BY ref.customer_id, ref.name, ref.phone, ref.bank_account, ref.bank_name, ref.notes, ref.ic_number, ref.tin
HAVING SUM(r.commission_earned) FILTER (WHERE r.status = 'Successful') > 0;
```

**Not recorded today:**

| Gap | Effect |
|---|---|
| Bank name on 92 referrers | Payment cannot be sent without asking them |
| Payout record | Commission *owed* cannot be told from *paid*. `invoice.referral_commission_paid_amount` exists but is 0 everywhere with no writer, and it sits on the wrong table (a payout belongs to a referrer and can cover several referrals) |

If payouts are to be tracked, the fitting shape is one row per payout: referrer `customer_id`, amount, paid date, bank reference, and the `referral.bubble_id`s it settles. Owed = `SUM(commission_earned) WHERE status='Successful'` minus payouts.

**Sensitive data, stored in three places:** the columns, the `notes` JSON, and `customer_history` (496 history rows for referrer profiles, which keep old `notes` values). Anything that runs `SELECT * FROM customer` returns bank, IC and TIN. Pages and exports should name the columns they need.

---

## 11. Other tables that hold referral data

| Table / column | What | Live state | Use |
|---|---|---|---|
| `audit_log` (`entity_type='referral'`) | Before/after JSON of every change to: name, mobile, status, linked_agent, project_type, relationship, linked_invoice, deal_value, commission_earned, deleted_at/by, linked_customer_profile | 779 rows (80 in last 30 days) | History of a referral. `entity_id` = `referral.id`. `user_id` is NULL for Portal writes |
| `customer_history` | Old versions of customer rows (name, phone, address, IC, notes…) | 496 rows for referrer profiles | History of referrer profiles; holds old bank JSON |
| `customer.log` | Text log of Portal name changes | 8 referrer + 2 lead profiles | Placeholder `Referral` → real name |
| `wa_inbound_inbox` | Raw inbound WhatsApp messages (text, image, audio, document) to one business number | 361 messages, 15 Jun–7 Jul 2026 only; 359 from referrer phones | Referrer conversations with the WhatsApp agent. No referral/customer id: match on `sender_phone` |
| `auth_hub_otps` | Phone + one-time login code + expiry | 19 rows | Most likely Portal phone logins. Short-lived; not referral data |
| `auth_hub_referral_auth_urls` | Allowed login return URLs for the Portal | 2 (`referral.atap.solar`, `/dashboard`) | Config |
| `invoice.linked_referral` / `referrer_name` / `lead_source` | §9 | | |
| `invoice.referral_commission_paid_amount` | Commission paid out | 0 everywhere, no writer | Reserved |
| `customer.lead_source` | `'referral'` on referral-sourced customers | 2,345 | Includes Portal lead profiles **and** invoice customers |
| `payment.referrer`, `submitted_payment.referrer` | Text | Empty, no writer | Unused |
| `referal_contact` *(misspelt)* | Old Bubble-sync referral contacts | 0 rows | Legacy |
| `referral_agent_identity_backup_20260720` | Backup of `linked_agent` before the 20 Jul 2026 identity fix | 163 | Audit trail |

---

## 12. Reading rules and query recipes

1. Always `WHERE r.deleted_at IS NULL`.
2. Salesperson: `COALESCE(NULLIF(r.assigned_agent,''), r.linked_agent)` → `"user".bubble_id` (or `id::text` only when all digits). Never the `agent` table.
3. Invoice: use `invoice.linked_referral = r.bubble_id`. From `r.linked_invoice`, join `invoice` **only when it is not `cust_…`**.
4. Referrer profiles: `customer_id LIKE 'ref\_%'` (Portal) or `remark = 'REFERRAL_ACCOUNT'`. Lead profiles: `created_by LIKE 'ref\_%'`.
5. Phone matching: last 9 digits, `right(regexp_replace(phone,'\D','','g'),9)`.
6. JSON: `notes::jsonb ->> 'key'`, only on Portal rows.
7. Exclude test rows when reporting: referrer `notes → source = 'sandbox_phone_identity'`, lead `notes → createdBy = 'agent_sandbox'`.

```sql
-- Referrals with referrer, salesperson and quotation
SELECT r.bubble_id, r.created_at, r.status,
       r.name AS lead_name, r.mobile_number AS lead_phone,
       ref.name AS referrer_name, ref.phone AS referrer_phone,
       u.name AS salesperson,
       i.invoice_number, i.total_amount,
       r.deal_value, r.commission_earned
FROM referral r
JOIN customer ref ON ref.customer_id = r.linked_customer_profile
LEFT JOIN "user" u ON u.bubble_id = COALESCE(NULLIF(r.assigned_agent,''), r.linked_agent)
LEFT JOIN LATERAL (
  SELECT invoice_number, total_amount FROM invoice
  WHERE linked_referral = r.bubble_id AND COALESCE(is_deleted,false) = false
  ORDER BY created_at DESC LIMIT 1
) i ON TRUE
WHERE r.deleted_at IS NULL
ORDER BY r.created_at DESC;

-- Referrer leaderboard
SELECT ref.customer_id, ref.name, ref.phone,
       COUNT(*) AS referrals,
       COUNT(*) FILTER (WHERE r.status = 'Successful') AS closed,
       SUM(r.commission_earned) FILTER (WHERE r.status = 'Successful') AS commission_rm
FROM referral r
JOIN customer ref ON ref.customer_id = r.linked_customer_profile
WHERE r.deleted_at IS NULL
GROUP BY 1,2,3
ORDER BY commission_rm DESC NULLS LAST, referrals DESC;

-- Registered referrers who have not referred anyone yet
SELECT c.customer_id, c.name, c.phone, c.created_at
FROM customer c
WHERE c.customer_id LIKE 'ref\_%'
  AND NOT EXISTS (SELECT 1 FROM referral r WHERE r.linked_customer_profile = c.customer_id AND r.deleted_at IS NULL);

-- Lead location (lead profile first, referral columns as fallback)
SELECT r.bubble_id,
       COALESCE(NULLIF(l.state,''), l.notes::jsonb->>'leadState', NULLIF(r.lead_state,'')) AS lead_state,
       COALESCE(NULLIF(l.city,''),  l.notes::jsonb->>'leadCity',  NULLIF(r.lead_city,''))  AS lead_city,
       l.notes::jsonb->>'area' AS area
FROM referral r
LEFT JOIN customer l ON l.customer_id = r.linked_invoice AND l.created_by LIKE 'ref\_%'
WHERE r.deleted_at IS NULL;

-- Duplicate referred phones
SELECT mobile_number, COUNT(*) FROM referral
WHERE deleted_at IS NULL AND NULLIF(mobile_number,'') IS NOT NULL
GROUP BY 1 HAVING COUNT(*) > 1;
```

Salesperson workload (pending by agent) is the same query the KPI page uses ([activityRepo.js:989](src/modules/ActivityReport/services/activityRepo.js:989)).

---

## 13. How a referral moves through the system

| Step | Data written | By |
|---|---|---|
| 1. Referrer registers | Referrer profile `customer` row (`ref_…`, name may be `Referral`) | Portal / WhatsApp agent |
| 2. Lead submitted | `referral` row + lead profile `customer` row (Portal) or `referral` only (share-token page) | Portal / [referralRoutes.js:200](src/modules/Referral/api/referralRoutes.js:200) |
| 3. Salesperson assigned | `referral.linked_agent` + `assigned_agent` (sales/osa/oum users only) | Portal / `PUT /api/v1/referrals/:id/assign` ([referralRepo.js:349](src/modules/Referral/services/referralRepo.js:349)) |
| 4. Quotation made | §9 | Create/Edit Invoice |
| 5. Outcome | `status`, `deal_value`, `commission_earned` | Portal / `PUT /api/v1/referrals/:id/status` |
| 6. Referrer adds bank/IC/TIN | Referrer profile columns + `notes` | Portal |
| 7. Removal | `deleted_at`, `deleted_by` | `DELETE /api/v1/referrals/:id` |

---

## 14. Where this app reads the data

| Screen / API | Reads |
|---|---|
| `GET /api/v1/referrals/my-referrals`: My Referrals page, agent dashboard pending badge, invoice "Assigned Referral Lead" picker | Referrals assigned to the user + referrer customer |
| `GET /api/v1/referrals/management/leads`: Referral Leads (HR/KC), Referral Overview (ee-core) | All referrals + referrer + salesperson + latest linked invoice |
| `GET /api/v1/referrals/by-token/:token`: customer referral dashboard | Referrals of the invoice's customer |
| Sales KPI "Pending Referral Leads" | Pending count per salesperson |
| Activity report | Total / pending referrals per salesperson |
| My Invoices "REFERRED BY" badge | `invoice.referrer_name`, else referrer name via `linked_referral` |
| Quotation QR / "Refer Program" button | Links to `referral.atap.solar/webchat` (no data) |

None of these read the referrer bank fields, the `notes` JSON, or the lead profile.

---

## 15. Known data quirks

| # | Quirk | Effect |
|---|---|---|
| Q1 | Code looks for `referral.state/city/address`; the table has `lead_state/lead_city/lead_address`, and the Portal mostly stores location on the lead profile | Pages show the **referrer's** location, not the lead's |
| Q2 | Code checks for `workflow_status` and `preferred_agent` columns; neither exists. The preferred agent is in lead `notes → preferredAgentId` | Preferred agent never shown |
| Q3 | `assigned_agent` NULL on every row | Read the COALESCE |
| Q4 | `referral.linked_invoice` holds `cust_…` on 350 rows | Direct join to `invoice` loses them |
| Q5 | `mobile_number` not unique (59 numbers on 141 rows) | Count unique leads by phone |
| Q6 | `project_type` label carries a rate; stored commission is always 2% | Use `commission_earned` for money |
| Q7 | 4 `Declined` rows carry commission | Filter on `Successful` |
| Q8 | `invoice.referrer_name` is free text, mostly legacy | Not a key |
| Q9 | Quotation creates a second customer row for the lead; lead profile loses its link | Lead counts from `customer` double-count |
| Q10 | No payout record | Owed vs paid unknown |
| Q11 | `customer.bank_name` = account holder name; bank only in JSON (51) | Reading `bank_name` as the bank gives a person's name |
| Q12 | 8 bank accounts only in JSON | Column-only reads miss them |
| Q13 | 122 referrer profiles still named `Referral` | Show the phone when the name is the placeholder |
| Q14 | 127 of 140 `preferredAgentId` values do not match any `"user".bubble_id` | Cannot be shown as a name from `"user"` |
| Q15 | Test rows (`sandbox_phone_identity`, `agent_sandbox`) | Exclude from reports |
| Q16 | `wa_inbound_inbox` stops at 7 Jul 2026 | Not a full record of WhatsApp conversations |

---

## 16. Snapshot and how completeness was checked

| Measure (2026-11-30) | Value |
|---|---:|
| Active referrals | 538 (`ref_` 151, `reflead_` 387) |
| Portal referrer profiles | 264 (196 with a referral, 68 without) |
| Distinct referrers on referrals | 347 (avg 1.55, max 23) |
| Lead profiles | 393 |
| With salesperson | 346 |
| Linked to a real quotation | 38 (37 via `invoice.linked_referral`) |
| Pending / Contacted / Successful / Declined | 405 / 19 / 97 / 17 |
| Referrers with account number | 143 (135 in column) |
| Referrers with bank name | 51 |
| Commission on Successful | RM 58,948.68 |
| New referrals per month (Jun–Nov 2026) | 40–81 |

Completeness checks run for this version:
- Every table whose name matches refer/referal/portal/whatsapp/chat/lead/commission/payout/reward/claim/contact/auth_hub, and every column whose name matches refer/commission/payout/reward/incentive/lead_source/introducer.
- Every column of `customer` measured for fill on referrer profiles and lead profiles, and the `notes` JSON keys on both.
- Every `referral` column measured by writer (`ref_` / `reflead_`).
- Every code path that mentions referral or referrer in `src/` and `public/`.
- Not inspected: the Referral Portal's own code and any storage it has outside `prod_main`; the `agent` table (not used, by rule).
