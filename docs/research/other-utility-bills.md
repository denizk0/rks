# Can RKS handle other kinds of utility bills? (research, 2026-11-30)

**Verdict: yes, and it's not a rewrite. Roughly a day of refactoring to get the rules out of the code, then one new "profile" per new bill type.** The risky part isn't the billing logic. It's reading the input (PDF layout, photos). Nothing was changed in the app for this note; it's a map and a recommendation.

What I did **not** do: test any bill other than the 13 МосОблЕИРЦ EPDs in `inbox/`. Statements about other providers below come from general knowledge of how Russian utility bills look, not from samples. Get one real sample of each new type before building anything.

## 1. The four layers, and how general each one is

| Layer | Where | Tied to this one apartment / EPD? |
|---|---|---|
| 1. Read the input into lines `{service, volume, tariff, charged, recalc, …}` | `BillParser.js` (PDF), `MeterAi.js` (photos) | **Yes, heavily.** PDF parser keys on МосОблЕИРЦ wording and x-positions; photo prompt knows 4 specific meters |
| 2. Classify a line → article + category | `Classify.js` | Rules are a regex list, easy to extend, but hardcoded |
| 3. Billing rules → invoice | `Invoice.js`, `Readings.js`, `Attribution.js` | Mostly generic idea (meter × tariff + pass-through lines + recalcs), but the meter list is hardcoded in 8 places |
| 4. Report, PDF, Drive | `ReportModel.js`, `InvoiceView.js`, `Store.js`, `Catalog*.js` | Report groups and invoice labels hardcoded; Drive and catalog are already generic |

Layers 3 and 4 need *configuration*. Layer 1 needs *new readers*. That split is the whole story.

## 2. Other bill forms

| Input | Fit | Notes |
|---|---|---|
| EPD from another ЕИРЦ / city | Medium | Same concepts, different headings and column positions. `BILL_*` constants and the strings «УСЛУГИ ЗА…», «Начисления за…», «Всего за…» are МосОблЕИРЦ-specific (`BillParser.js:4-15, 54, 101-127`) |
| Single-supplier bill (electricity, gas, water, heating, internet) | Easy to model, **new reader needed** | One service, a few lines, often a different period (bi-monthly gas, quarterly) |
| Photo/scan of a paper bill | Possible, riskier | Needs vision extraction of a table, not 4 digit strings |
| Non-RU bills | Out of scope | Month names, ₽, number format (`Util.js`) are Russian |

**The safety net already exists and is provider-independent:** `billChecks_` compares the sum of lines with the bill's own totals (`BillParser.js:223-252`). Any new reader, even an LLM one, can be accepted or rejected with the same checks. Keep that as the rule: *no reader's output is trusted without the sum check plus the owner's review screen*.

### PDFs
- Two realistic options: (a) a small parser **profile** per provider (headings, column words, x-bounds as data, not constants), or (b) LLM extraction into the same line schema, validated by the sum check.
- (b) is much less work per provider but **changes a promise in the README: "the bill PDF never leaves Google".** Gemini is a Google API, but it's a different data path. Owner's call; (a) keeps the promise.

### Photos (secondary)
- Meter photos: the prompt (`MeterAi.js:4-15`) hardcodes the four meters, their serials, stripe colours, drum layout and LCD format. A new meter type (gas meter, heat meter, a second apartment) means editing the prompt *and* the response enum (`MeterAi.js:23`).
  Fix: describe each meter as data — `{key, label, kind: drums|lcd, serial, hint, unit, decimals}` — and generate prompt and schema from it. Gemini accuracy has to be re-measured per kind (`npm run eval` exists for the current four).
- Photo of a paper bill: same JSON line schema as the PDF path, same sum check. Expect more misreads than meters; keep the review screen mandatory. Not worth doing before the PDF side.

## 3. Customizable rules extracted

Everything below is hardcoded today. "Cheap" = moving it to a config table (e.g. a «Правила» tab, or one `Rules.js`) without changing behaviour.

### A. Meters — one list, used in 8 places (cheap, biggest win)
`Config.js` `METERS`, `Invoice.js:3` `INVOICE_METER_LINES`, `Attribution.js:3-8`, `InvoiceView.js:6-8` and `:129-133`, `Readings.js:3` `METER_KEYS`, `MeterAi.js` prompt + enum, `Rows.js` `ROW_METERS` and the 4 fixed reading columns, `BillParser.js:236` list of required tariffs.
→ One meter table drives all of them. Adding a meter should be a row, not 8 edits. The «Показания» tab has fixed columns for exactly four meters (`Rows.js:4`), so a data migration is needed once.

### B. Derived meters
`sewage = cold + hot` is hardcoded (`Readings.js:12`, note in `InvoiceView.js:60`). → `derived: {sewage: ['cold','hot']}`. Same shape would cover "gas = main + kitchen".

### C. Which lines the tenant pays
| Rule | Now | Make it |
|---|---|---|
| Passed through as billed | article names `'Отопление'`, `'ГВС (энергия)'` (`Invoice.js:77`, `InvoiceView.js:148`) even though category `tenant-bill` already exists | drive by **category**, not article name |
| Charged by meter × tariff | `tenant-meter` category | keep, per meter row |
| Tenant never pays | `owner`, `insurance` | per-category flag `payer: tenant/owner/none` |
| Recalculations charged by default | `RECALC_DEFAULT_CATEGORIES` = tenant-bill, odn (`Config.js`); insurance skipped (`Invoice.js:83`) | per-category flag `recalc_default` |
| Verification penalty never charged | hardcoded `penalty: 0` (`Rows.js` `invoiceSummaryOf`) — an owner decision, see memory | per-category flag; keep default "no" |
| First billable month | `FIRST_BILLABLE_MONTH = '2026-11'` | setting |

### D. Classification (`Classify.js`)
13 regex → (article, category) rules. → a table: `pattern | article | category`, first match wins, plus the existing "unknown service" warning (`BillParser.js:247`). New provider = new rows, with no code change, as long as the service names differ.

### E. Tariffs and periods
- Tariffs come from the **latest bill by article** (`Invoice.js:21-29`, `latestBill`). Fine for monthly EPDs. Quarterly/bi-monthly suppliers need "tariff effective date" instead.
- Cadence assumed monthly: `monthDiff`, warning when readings span >1 month (`Invoice.js:71`), "typical monthly use" (`Readings.js:30`). Make the period length a setting per bill type.

### F. Validation thresholds
- Sum tolerance 0.02, vol×tariff 0.05 (`BillParser.js:229, 243`), "usage > 2× typical" (`Readings.js:65`). → settings with these as defaults.
- PDF geometry `BILL_NAME_MAX_X` etc. (`BillParser.js:4-7`) → per-profile data.

### G. Report and invoice wording
- Report groups of articles (`ReportModel.js:5-12`) and invoice labels (`InvoiceView.js:6-11`). → derived from the meter/category tables.
- Rent column exists but is empty (`rent: ''`, `Api.js`) — not a rule yet.

### H. Not config, but a real design question
The sheet is **one apartment, one tenant**. Several properties or tenants need a `property` key on every tab and in the Drive paths (`ЕПД/<property>/<date>/`). Cheap now, painful once data piles up. If more than one is plausible, add the column before the next import.

## 4. Recommendation

1. **Phase 0 (≈1 day, no behaviour change):** one meter table + one rules table (A–D). Existing 125 tests are the regression net; the 13 real EPDs must parse to the same output.
2. **Phase 1:** a second bill type behind a profile, with a real sample in hand. Decide the Gemini-for-PDF question first (section 2).
3. **Phase 2 (only if wanted):** photo-of-paper-bill reader, same line schema and checks.

Stop signs: if each new provider needs custom layout code, or there is no real sample to test against, don't generalise yet; copy `BillParser.js` for that provider instead. Config tables pay off at the 3rd provider, not the 2nd.
