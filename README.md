# RKS — tenant utility billing

A Google Apps Script app bound to the owner's Google Sheet. Once a month the owner uploads the
utility bill (ЕПД, МосОблЕИРЦ PDF) and four meter photos. The app reads the numbers from them,
shows them for checking, calculates the tenant's invoice by fixed rules, and produces a PDF to
send to the tenant. Everything is stored in the sheet, which also holds a monthly owner report
of what the tenant paid and what the owner paid.

- **Who uses it:** only the owner. The tenant only receives the PDF.
- **Where it runs:** a web app link that works in a phone or desktop browser, plus an «RKS» menu in the sheet.
- **Where the files are:** one Google Drive folder, `RKS`: the sheet (with the script), the bills, the meter photos and the invoices. See [Google Drive](#google-drive-everything-in-one-folder).
- **What it costs:** nothing beyond a Gemini API key (free tier is enough). Only the meter photos are sent to Gemini. The bill PDF never leaves Google.

The full agreed design (in Russian) is in
[`docs/superpowers/specs/2026-11-30-rks-tenant-billing-design.md`](docs/superpowers/specs/2026-11-30-rks-tenant-billing-design.md),
the implementation plan in [`docs/superpowers/plans/`](docs/superpowers/plans/).

---

## Contents

1. [File structure](#file-structure)
2. [Architecture](#architecture)
3. [Calculation algorithm](#calculation-algorithm)
4. [Setup from scratch](#setup-from-scratch)
5. [Deployment (shipping a change)](#deployment-shipping-a-change)
6. [Monthly use](#monthly-use)
7. [Wizard (beta)](#wizard-beta)
8. [Settings and secrets](#settings-and-secrets)
9. [Tests and local tools](#tests-and-local-tools)
10. [Troubleshooting](#troubleshooting)

---

## File structure

```
rks/
├── README.md
├── .gitignore                  # keeps personal data, the key and generated files out of git
├── .env                        # (not in git) every ID and key: sheet, script, deployment, meters, Gemini
├── .env.example                # the list of .env keys with explanations — copy it to .env
├── inbox/                      # (not in git) real bills and photos, used by tests and tools
│   ├── bills/YYYY-MM-01/*.pdf  #   one EPD PDF per bill month
│   └── readings/YYYY-MM-DD/    #   4 meter photos per reading date
├── docs/superpowers/
│   ├── specs/…-design.md       # agreed rules and architecture (source of truth for the rules)
│   └── plans/…-billing.md      # step-by-step implementation plan
└── app/                        # the Apps Script project + its Node test bench
    ├── .clasp.json             # (generated, not in git) clasp link: scriptId, parentId (the sheet), rootDir "gas"
    ├── package.json            # npm scripts: test, env, push, deploy, history, secrets, eval
    ├── data/
    │   └── history-source.json # curated history from the old «[Archive] RKS Meters» tab (12 invoices)
    ├── gas/                    # everything here is uploaded to Apps Script by `clasp push`
    │   ├── appsscript.json     #   manifest: V8, Europe/Moscow, OAuth scopes, web app access
    │   ├── Config.js           #   constants: tab names, meters, first billable month, default
    │   │                       #   Gemini model; env() reads the .env values from Env.js
    │   │   ── pure logic (no Google services; unit-tested in Node) ──
    │   ├── BillParser.js       #   EPD page text → structured bill + self-checks
    │   ├── Classify.js         #   EPD service name → article and billing category
    │   ├── Readings.js         #   consumption, sanity checks, typical monthly use
    │   ├── Invoice.js          #   the invoice calculation (billing rules)
    │   ├── Attribution.js      #   spreads an invoice over calendar months for the report
    │   ├── InvoiceView.js      #   invoice view model + HTML (same HTML for preview and PDF)
    │   ├── MeterAi.js          #   Gemini prompt, JSON schema, response post-processing
    │   ├── ReportModel.js      #   report layout (SUMIFS formulas) + reference totals
    │   ├── Rows.js             #   tab headers and model ↔ row mapping
    │   ├── Util.js             #   rounding, money/number/month formatting (Russian)
    │   ├── DriveNames.js       #   Drive folder and file names (ЕПД/YYYY-MM-01, Показания/YYYY-MM-DD, ХВС.jpg …)
    │   ├── Catalog.js          #   «Файлы» tab rows: title, category, date, links; live folder first, optional Архив fallback
    │   │   ── adapters (Apps Script only) ──
    │   ├── Api.js              #   doGet + google.script.run endpoints (api*)
    │   ├── Repo.js             #   Sheets: create tabs, read state, append rows
    │   ├── Report.js           #   «Отчёт» tab: formulas, formats, charts, self-check
    │   ├── Store.js            #   Drive: one folder RKS; writes ЕПД/, Показания/, Счета/ and checks them against the local inbox
    │   ├── CatalogDrive.js     #   scans RKS/ (and RKS/Архив/ if it exists) and rewrites the «Файлы» tab
    │   ├── Gemini.js           #   UrlFetchApp → Gemini generateContent
    │   ├── Pdf.js              #   invoice HTML → PDF
    │   ├── Settings.js         #   Script Properties (key, model, invoice footer)
    │   ├── Menu.js             #   «RKS» spreadsheet menu: runs each item and shows «what it does / result»
    │   ├── MenuInfo.js         #   menu texts (what each item does) and the result dialogs (pure)
    │   ├── History.js          #   one-time `importHistory` (run from the editor)
    │   ├── WizardApi.js        #   the wizard: step-1 tariffs, bill status in plain words, saved invoice HTML (+ read-only api*)
    │   ├── BillImport.js       #   «Старые квитанции»: which uploaded ЕПД are new + the two endpoints that store them
    │   │   ── web page ──
    │   ├── Index.html          #   page markup (3 steps, past invoices, settings)
    │   ├── Client.html         #   page script: pdf.js, photo resize, calls to api*
    │   ├── Styles.html         #   page styles
    │   ├── Wizard.html         #   the wizard (beta, ?ui=wizard): 3 steps with explanations, past invoices, settings
    │   ├── WizardClient.html   #   wizard script (helpers copied from Client.html)
    │   ├── WizardStyles.html   #   wizard styles
    │   │   ── generated, not in git ──
    │   ├── Env.js              #   `npm run env` → `var ENV = {...}` (sheet ID, deployment ID, serials)
    │   ├── HistoryData.js      #   `npm run history` → data for `importHistory`
    │   ├── InboxManifest.js    #   `npm run inbox` → dated folders, file names and sizes of the local inbox
    │   └── Secrets.js          #   `npm run secrets` → one-time key bootstrap; delete after use
    ├── test/                   # node:test suites (*.test.mjs), fixtures, gas-context.mjs
    └── tools/
        ├── make-env.mjs        # builds gas/Env.js and .clasp.json from ../.env (prints key names only)
        ├── deploy.mjs          # make-env + clasp push + update the web app deployment
        ├── deploy-beta.mjs     # make-env + checks + clasp push + update the wizard's own (beta) deployment
        ├── build-history.mjs   # builds gas/HistoryData.js from data/ + inbox/bills
        ├── make-inbox-manifest.mjs  # builds gas/InboxManifest.js from the dated folders of ../inbox
        ├── make-secrets.mjs    # builds gas/Secrets.js from ../.env (prints key names only)
        ├── gemini-eval.mjs     # measures Gemini accuracy on 15 labelled photo sets
        └── pdf-items.mjs       # PDF → {str, x, y, w} text items (Node twin of the browser step)
```

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser — phone or PC"]
    UI["Index.html + Client.html<br/>pdf.js 4.10.38 reads the EPD<br/>photos resized to ≤1600 px"]
  end
  subgraph GAS["Apps Script project, bound to the sheet"]
    API["Api.js<br/>doGet · api* endpoints"]
    LOGIC["Pure logic<br/>BillParser · Classify · Readings · Invoice<br/>Attribution · InvoiceView · MeterAi<br/>ReportModel · Rows · Util"]
    ADP["Adapters<br/>Repo · Report · Store · Gemini · Pdf · Settings"]
    MENU["Menu.js · History.js"]
  end
  SHEET[("Google Sheet<br/>Показания · ЕПД · Счета<br/>Начисления · Отчёт · Файлы")]
  DRIVE[("Google Drive<br/>RKS/ — таблица, ЕПД, Показания, Счета")]
  PROPS[("Script Properties<br/>key · model · footer")]
  GEM["Gemini API"]
  UI -- "google.script.run" --> API
  API --> LOGIC
  API --> ADP
  MENU --> ADP
  ADP --> SHEET
  ADP --> DRIVE
  ADP --> PROPS
  ADP -- "meter photos only" --> GEM
```

### Layers

- **Client** (`Index.html`, `Client.html`, `Styles.html`; the wizard: `Wizard.html`, `WizardClient.html`, `WizardStyles.html`). Plain HTML/JS with no framework. `doGet` serves the old page by default and the wizard with `?ui=wizard`.
  - **Bill:** the browser parses the EPD PDF with pdf.js (pinned to `4.10.38`, the same version as the Node tests) and sends only the first page's text items `{str, x, y, w}` to the server.
  - **Photos:** shrunk to at most 1600 px, saved as JPEG and sent as base64.
- **Pure logic.** All calculation, parsing and formatting. These files don't touch any Google service. That's why `npm test` can load them into one Node `vm` context, the same single global scope Apps Script gives `.js` files (see `test/gas-context.mjs`).
- **Adapters.** Thin wrappers around SpreadsheetApp, DriveApp, UrlFetchApp, HtmlService, PropertiesService and LockService. These are checked only by deploying and running the app.
- **Web app.** It runs as the owner (`executeAs: USER_DEPLOYING`) and only the owner's Google account can open it (`access: MYSELF`).

### API (`google.script.run`)

| Endpoint | What it does |
|---|---|
| `apiGetState()` | last readings, last invoice, bills not yet invoiced, settings summary |
| `apiParseBill(items)` | EPD text items → bill, plus flags: already stored / already invoiced / billable |
| `apiReadMeters({images, date})` | Gemini reads the 4 meters → values, doubts, checks vs. last readings |
| `apiPreviewInvoice(payload)` | computes the invoice and returns its HTML; nothing is written |
| `apiSaveInvoice(payload)` | recomputes, writes everything, returns the PDF (see below) |
| `apiListInvoices()` / `apiInvoicePdf(id)` | past invoices; rebuilds any invoice's PDF from the sheet |
| `apiSaveSettings(s)` | Gemini key, model, invoice footer text |
| `apiWizardState()` | wizard: `apiGetState` plus the latest bill's tariffs (`wizardTariffs`) and the invoice count |
| `apiWizardParseBill(items)` | wizard: `apiParseBill` plus the bill status in plain words, its tariffs, the month the invoice takes tariffs from, other unbilled months |
| `apiInvoiceHtml(id)` | wizard: a saved invoice's HTML (same view as its PDF) for the collapsed past invoices |
| `apiCheckOldBills(files)` | wizard: what would happen with each uploaded old bill (new, already stored, duplicate, unreadable); writes nothing |
| `apiSaveOldBills(files)` | wizard: stores the new months in «ЕПД» and Drive under the script lock, no invoice; a stored month is never touched |

### What «Сохранить» (save) does

`apiSaveInvoice` runs under a script lock and does the following in order:

1. Reads the state from the sheet.
2. Checks the readings again and recomputes the invoice. This is the same code the preview uses.
3. Rejects a duplicate invoice ID, a missing value, a reading date that isn't later than the last invoiced one, and any meter value lower than the last one.
4. Renders the PDF. In the table of EPD items, a row name that comes up for more than one month (heating or hot-water energy of two bills, the same recalculation in two months) gets the month and year in front, e.g. «Ноябрь 2026: Отопление». Names that appear for one month only stay as they are.
5. Saves the files to Drive, each in its own dated folder (see [Google Drive](#google-drive-everything-in-one-folder)): the EPD in `RKS/ЕПД/<YYYY-MM-01>/` (only if that bill month is new), the photos in `RKS/Показания/<YYYY-MM-DD>/` under their uploaded names, the PDF in `RKS/Счета/<ID>/`. A retry never duplicates a file.
6. Adds rows to the «Показания», «ЕПД», «Счета» and «Начисления» tabs. Bill rows are only added the first time that month's EPD is saved.
7. Rebuilds «Отчёт» and the «Файлы» catalog. If the catalog can't be rebuilt, the invoice is still saved and a warning says so.
8. Sends the PDF back to the browser, which downloads it.

The invoice ID is the reading date `YYYY-MM-DD`, or the invoice date if there are no readings.

### Data (sheet tabs)

| Tab | One row per | Notes |
|---|---|---|
| «Показания» (readings) | set of 4 readings | date, accounting month, cold/hot water m³, day/night kWh, source, photos link |
| «ЕПД» (bills) | service in a bill month | volume, tariff, charged, recalculation, category, file link; separate rows for the penalty (`штраф`) and late fees (`пени`) |
| «Счета» (invoices) | invoice | readings from/to, per-meter prev/curr/consumption/tariff/amount, heating, hot-water energy, recalculations, adjustment, total, bill months covered, PDF link |
| «Начисления» (charges) | (invoice, month, article) | the invoice spread over calendar months; source for the report |
| «Отчёт» (report) | month | SUMIFS over «ЕПД» and «Начисления»: billed vs. tenant vs. owner per article, tenant share % (only months with tenant payments), yearly totals, 2 charts. A month without a bill has empty bill-side cells («ЕПД ещё нет» in the total once it is newer than the last bill); yearly totals count only months with a bill |
| «Файлы» (files) | Drive file | catalog of every bill, photo and invoice PDF in Drive: title, category (a reading photo names its meter in brackets: «Фото показаний (ХВС)», «(ГВС)», «(Электричество день)», «(Электричество ночь)»; the name is the photo's Drive description, which the app sets on upload, and which the catalog refresh fills in for the history photos from `test/fixtures/photo-labels.json` via `gas/InboxManifest.js`), date, month, folder, source (рабочая папка / архив), type, size, modified, «Открыть» and «Скачать» links, file ID. Rewritten from Drive after every save and by «RKS → Обновить список файлов». Never edit it by hand |

The old hand-kept tab «[Archive] RKS Meters» (named «RKS Meters» until 2026-12-01) is never touched and nothing reads it: its history was imported into the tabs above. It stays as the archive.

### Google Drive: everything in one folder

Everything the project owns in Google lives in a single Drive folder, `RKS`:

```
RKS/
├── <the spreadsheet>             # the Apps Script project is bound to it, so the code moves with it
├── ЕПД/YYYY-MM-01/               # the bill of each month, under the file name it was uploaded with (= inbox/bills)
├── Показания/YYYY-MM-DD/         # the meter photos of each reading, under their uploaded names (= inbox/readings)
└── Счета/YYYY-MM-DD/             # «Счёт ЖКУ YYYY-MM-DD.pdf» of every saved invoice (= inbox/invoices)
```

The local `inbox/` and the live Drive folders use the same layout: `inbox/bills` ↔ `ЕПД`, `inbox/readings` ↔ `Показания`, `inbox/invoices` ↔ `Счета`, one folder per date, files keep their names.

- **`menuOrganizeDrive`** (run from the Apps Script editor) builds this tree and moves the sheet into it. It also creates the dated folders of the local inbox in `ЕПД/`, `Показания/` and `Счета/`, taken from `gas/InboxManifest.js` (made by `npm run inbox`, see below). Run it once; running it again changes nothing. It picks the root folder in this order: the id saved in the `DRIVE_FOLDER_ID` script property, the folder that already holds the sheet (if it is named `RKS`), any existing folder named `RKS`, otherwise a new one.
- **What the app writes.** On «Сохранить» the bill goes to `ЕПД/<YYYY-MM-01>/` (only for a bill month the sheet doesn't have yet), the photos to `Показания/<reading date>/` and the invoice PDF to `Счета/<ID>/`, where the ID is the reading date (or the invoice date if there are no readings). Bill and photos keep the names they were uploaded with. The page turns a photo into a JPEG at most 1600 px wide, so «IMG_0042.HEIC» is stored as «IMG_0042.jpg». Two photos with the same name get « (2)», « (3)» before the extension. A retry never duplicates a file. The sheet stores the links: the «ЕПД» tab the bill file, «Показания» the photos folder, «Счета» the PDF.
- **`menuVerifyInbox`** (run from the Apps Script editor) compares every file of the local `inbox/` with the live folders by name and size and reports what is missing or differs. It needs `gas/InboxManifest.js` (`npm run inbox`, then `npm run deploy`).
- **History.** On 2026-12-01 the 13 bills and 60 photos of the local `inbox/` were copied into `ЕПД/<date>/` and `Показания/<date>/` with their original names and checked against the local files (73 of 73, sizes equal). The first upload copy, the `Архив/` folder, was then moved to the Drive Trash, and nothing in the sheet or the code refers to it.
- **Catalog.** The «Файлы» tab lists every file under `ЕПД/`, `Показания/` and `Счета/`. If someone later makes an `Архив/ЕПД`, `Архив/Показания` or `Архив/Счета` folder, the catalog also lists files that exist only there, marked «архив». Files present in both places point to the live copy.
- **Not in Drive on purpose:** `.env` (secrets) and the code (it lives in git).
- **Adding history by hand.** Drag the files into the live dated folder (`inbox/bills/2026-11-01/*` → `ЕПД/2026-11-01/`; the folder exists once its date is in `InboxManifest.js`), then run «RKS → Обновить список файлов». For a new local month: make the folder in `inbox/`, run `npm run inbox` and `npm run deploy`, then the menu item again.
- To restore a computer, copy `ЕПД/` and `Показания/` back to `inbox/bills` and `inbox/readings` (see [Setup from scratch](#setup-from-scratch)).

### Billing rules (summary — the spec is authoritative)

| Line | How it's calculated |
|---|---|
| Cold water (ХВС), hot water (ГВС, носитель) | (current − previous) reading × tariff from the newest EPD |
| Sewage (водоотведение) | (cold + hot consumption) × tariff |
| Electricity day / night | (current − previous) T1 / T2 × tariff |
| Heating, hot-water energy | «Начислено по тарифу» from the EPD |
| Recalculations | heating, hot-water energy and all ОДН (shared building) charges are included by default; each line can be switched on or off in the preview |

- **Never charged:** the overdue-verification penalty, капремонт, содержание, ТКО, ВДГО, insurance and late fees (пени).
- **Each EPD is billed exactly once.** Bills before `FIRST_BILLABLE_MONTH` (`2026-11`) are reference only.
- **Rounding:** each line is rounded to kopecks, and the total is the sum of the lines.

---

## Calculation algorithm

The exact steps behind one tenant invoice. The code is `app/gas/Invoice.js` (`computeInvoice`), `Readings.js`,
`Classify.js` and `Util.js`. The preview and the save run the same function, so the PDF always equals the preview.
The agreed rules are in the spec; this section describes what the code does with them.

### Inputs

| Input | Where it comes from |
|---|---|
| Bills | the «ЕПД» tab: one parsed EPD per month, every service line with volume, tariff, «Начислено» (charged) and «Перерасчёты» (recalculation) |
| Previous readings | the last row of «Показания» |
| New readings (cold, hot, day, night) and their date | the 4 values you confirmed on the page |
| Months already invoiced | the «Счета» tab (the «bill months covered» column) |
| Recalculation switches, adjustment | the preview (both optional) |

### Step 1. Pick the bills

- **Tariff bill** = the newest stored EPD by month, even if it was invoiced before. All five tariffs come from it. If any of ХВС, ГВС (носитель), водоотведение, электричество день or ночь has no tariff there, the calculation stops with an error.
- **Pending bills** = stored EPDs with `month ≥ FIRST_BILLABLE_MONTH` (`2026-11`) whose month isn't in any earlier invoice. Older bills are reference only. Several pending bills (a skipped month) are all billed in this one invoice, oldest first.
- If there are no readings and no pending bills, there is nothing to invoice: error.

### Step 2. Metered lines (need new readings)

1. Consumption per meter is the new reading minus the previous one: `cold`, `hot` (rounded to 3 decimals), `day`, `night` (2 decimals).
2. Sewage has no meter of its own: `sewage = cold + hot` (3 decimals).
3. Each line is `amount = round2(consumption × tariff)`, with the tariff from step 1.

| Line | Consumption | Tariff (from the tariff bill) |
|---|---|---|
| ХВС | cold | ХВС |
| ГВС (носитель) | hot | ГВС (носитель) |
| Водоотведение | cold + hot | Водоотведение |
| Электричество день | T1 | Электричество день |
| Электричество ночь | T2 | Электричество ночь |

The invoice period is «previous reading date → new reading date». If the accounting months differ by more than one, the invoice carries the warning «Показания за N мес.».

### Step 3. Lines taken from the bill (every pending bill)

- **Отопление (heating)** and **ГВС (энергия)**: the bill's «Начислено по тарифу» amount, if it is above zero. Billed as is, with no reading involved.

### Step 4. Recalculations (перерасчёты)

For each pending bill, each service line with a non-zero «Перерасчёты» becomes a switchable line. Its default:

| Category of the service | Default |
|---|---|
| `tenant-bill` (heating, ГВС-энергия) and `odn` (any «…ОДН» line) | **included** |
| `tenant-meter`, `owner` (капремонт, содержание, ТКО, ВДГО), `other` | off |
| `insurance` | never shown |

In the preview each line can be switched on or off. The choice is keyed `<month>|<service>`. An included recalculation can be negative (a credit to the tenant). Only the amount in the «Перерасчёты» column is used; the ОДН «Начислено» amounts themselves are never billed.

### Step 5. Adjustment and total

- **Adjustment** (optional): a description and an amount typed by the owner, rounded to kopecks. Negative means in the tenant's favour.
- **Total** = metered lines + bill lines (step 3) + included recalculations + adjustment, rounded to kopecks.

All rounding is half away from zero, tolerant of binary noise (`Util.js: roundTo`). Because each line is already in kopecks, the total equals the sum of the printed lines.

### What the tenant is never charged

The overdue-verification penalty (повышающий коэффициент), капремонт, содержание, ТКО, ВДГО, insurance, late fees (пени) and the ОДН «Начислено» amounts. They stay in the «ЕПД» tab and in the owner's report as the owner's cost. There are no retroactive corrections: the app never rewrites an earlier invoice.

### Checks before saving

Errors block saving; warnings only highlight a value.

| Check | Level |
|---|---|
| any of the 4 values or the date missing | error |
| reading date not later than the previous one | error |
| a meter value lower than the previous | error |
| duplicate invoice ID | error |
| consumption above `2 × typical monthly use × months` (typical = median of per-month consumption over the history) | warning |
| Gemini marks a value as doubtful | warning |

The EPD itself is self-checked at parse time: the sums of «Начислено» and «Перерасчёты» must match the bill's totals, all five tariffs must be present, and for metered services `volume × tariff` should match «Начислено» (a warning if not).

### Worked example (made-up numbers)

Previous readings: cold 150,000, hot 80,000, T1 1 000,00, T2 500,00. New: 154,120 / 82,500 / 1 120,50 / 540,25.
One pending bill: heating 1 500,00, ГВС-энергия 450,00, an ОДН recalculation +12,34, a «содержание» recalculation −50,00 (owner category, off). The owner adds an adjustment of −100,00.

| Line | Consumption | Tariff | Amount, ₽ |
|---|---|---|---|
| ХВС | 4,120 м³ | 50,00 | 206,00 |
| ГВС (носитель) | 2,500 м³ | 240,00 | 600,00 |
| Водоотведение | 6,620 м³ | 40,00 | 264,80 |
| Электричество день | 120,50 кВт·ч | 8,10 | 976,05 |
| Электричество ночь | 40,25 кВт·ч | 4,20 | 169,05 |
| Отопление | | | 1 500,00 |
| ГВС (энергия) | | | 450,00 |
| Перерасчёт, ОДН (on) | | | 12,34 |
| Перерасчёт, содержание (off) | | | not charged |
| Корректировка | | | −100,00 |
| **Total** | | | **4 078,24** |

### How the invoice reaches the owner's report

After saving, `Attribution.js` spreads the invoice over calendar months for «Отчёт». It never changes the invoice.

- Metered lines cover the months `(previous month, new month]`. A one-month interval puts everything in that month. A longer one is split evenly: every month but the last gets `round(total / n)`, and the last takes the remainder, so the kopecks add up exactly.
- Bill lines and recalculations go to the month of their EPD.
- The adjustment goes to the readings month.
- Each row is stored in «Начисления» (invoice, month, article). «Отчёт» then compares, per month and article, what the EPD billed with what the tenant paid. The difference is the owner's share.

---

## Setup from scratch

### Prerequisites

| Tool | Version | Why |
|---|---|---|
| Node.js | 24 (anything ≥ 20.11 works: it needs `import.meta.dirname`) | tests and local tools |
| clasp | 3.4.1 — `npm install -g @google/clasp@3.4.1` | upload code to Apps Script, manage deployments |
| Google account | the one that owns the sheet | clasp must log in as this account |
| Gemini API key | from Google AI Studio | reading meter photos |

Turn on **Google Apps Script API** at <https://script.google.com/home/usersettings>. You only need to do this once per Google account, and clasp can't push without it.

### A. New computer, same sheet (the usual case)

The sheet, the script project and the web app already exist. You only need the code, the `.env` and access.

1. Clone the repo: `git clone <repo-url> rks`.
2. Put back the files that aren't in git. Copy them from the old computer or a backup. The bills and photos are also in the Drive folders `RKS/ЕПД/` and `RKS/Показания/`:
   - **`rks\.env`** (required). It holds every ID: sheet, script, web app deployment, meter serials and the Gemini key. If it's lost, rebuild it from `.env.example`. The values are in the sheet's URL, in the Apps Script editor (Project settings → Script ID) and in the output of `clasp list-deployments`.
   - **`rks\inbox\bills\YYYY-MM-01\*.pdf`**, one EPD PDF per month, 2025-11 to 2026-11. Most tests need these.
   - **`rks\inbox\readings\YYYY-MM-DD\*.jpg`**, which only `npm run eval` uses.
3. Then:
   ```powershell
   cd rks\app
   npm install                 # pdfjs-dist for tests and tools
   npm run env                 # .env → gas/Env.js + .clasp.json
   clasp login                 # browser sign-in with the sheet owner's account
   clasp list-deployments      # should list WEBAPP_DEPLOYMENT_ID — proves login and access work
   npm test                    # all tests should pass
   ```

### B. Brand-new deployment (new sheet or new Google account)

1. **Sheet.** Create or choose the Google Sheet and copy its ID from the URL: `https://docs.google.com/spreadsheets/d/<ID>/edit`.
2. **`.env`.** Copy `.env.example` to `.env`. Fill in `SPREADSHEET_ID`, `COLD_METER_SERIAL`, `HOT_METER_SERIAL` and `GEMINI_API_KEY`. Also check `FIRST_BILLABLE_MONTH` and `DEFAULT_MODEL` in `app/gas/Config.js`.
3. **Script project.** Create a project bound to the sheet:
   ```powershell
   cd app
   Remove-Item .clasp.json -ErrorAction SilentlyContinue
   clasp create-script --parentId <SPREADSHEET_ID> --title "RKS" --rootDir gas
   git checkout -- gas/appsscript.json   # only if clasp replaced the manifest with a default one
   ```
   Copy the `scriptId` from the new `.clasp.json` into `SCRIPT_ID` in `.env`. Then upload the code:
   ```powershell
   npm run push                          # .env → gas/Env.js + .clasp.json, then clasp push -f
   ```
4. **Web app.** Create the deployment:
   ```powershell
   clasp create-deployment -d "RKS"
   ```
   Copy the deployment ID it prints (`AKfycb…`) into `WEBAPP_DEPLOYMENT_ID` in `.env`. Then ship again so the menu link points to it:
   ```powershell
   npm run deploy -- "RKS"
   ```
5. **Permissions.** Open the sheet and reload it. The «RKS» menu appears. Run any menu item and approve the permissions it asks for: Sheets, Drive, external requests and UI. Google warns that the app isn't verified, which is normal for a personal script. Click *Advanced → Go to RKS*.
6. **Gemini key.** Open the app («RKS → Открыть приложение»), go to «Настройки» (Settings), paste the key and save. For the alternative bootstrap from `.env`, see [Settings and secrets](#settings-and-secrets).
7. **History (required, once).** This needs `inbox/bills/` and `app/data/history-source.json`.
   ```powershell
   npm run history     # writes gas/HistoryData.js
   clasp push -f
   ```
   Then in the sheet open *Extensions → Apps Script*, pick `importHistory` in the function list and press *Run* (import history). It creates the four data tabs, fills them and builds «Отчёт». It refuses to run if the tabs already have data.

   On a new sheet this step is required, not optional:
   - It's the only step that creates the data tabs. Saving an invoice assumes they already exist.
   - The first new invoice uses the last invoiced readings as its starting point.

   The app as it stands can't start from an empty history.
8. **Privacy.** In the sheet's *Share* settings, turn off "Anyone with the link". Otherwise a tenant who has the link can see the owner's report.
9. **Drive.** Run `menuOrganizeDrive` from the Apps Script editor. It moves the sheet into the Drive folder `RKS` and creates `ЕПД/`, `Показания/` and `Счета/` there (plus the dated folders of your local `inbox/`). If you have the old history, upload each local folder into the live folder of the same name, then run `menuVerifyInbox`. See [Google Drive: everything in one folder](#google-drive-everything-in-one-folder).

---

## Deployment (shipping a change)

```powershell
cd app
npm test                                   # must be green
npm run deploy -- "what changed"
```

`npm run deploy` (`tools/deploy.mjs`) does three things:

1. Regenerates `gas/Env.js` and `.clasp.json` from `.env`.
2. Runs `clasp push -f`, which uploads `gas/` and replaces the remote project's files.
3. Runs `clasp update-deployment <WEBAPP_DEPLOYMENT_ID>`.

Updating that one deployment keeps the web app URL the same, so bookmarks and the menu link keep working.

`clasp list-deployments` shows two entries. One is the versioned deployment, which matches `WEBAPP_DEPLOYMENT_ID` in `.env`, e.g. `AKfycb… @4 - RKS v4`. The other is marked `@HEAD`: that's Apps Script's built-in test deployment, so leave it alone.

- **Use `npm run push` / `npm run deploy`, not bare `clasp push`.** The live code reads the sheet ID, the deployment ID and the meter serials from `gas/Env.js`. A bare `clasp push` from a checkout with no `Env.js` uploads code without them. Every call then fails with «Нет SPREADSHEET_ID в gas/Env.js…».
- **`clasp push`** updates the code the **sheet menu** runs right away.
- **The web app URL** (`/exec`) keeps serving the **deployed version** until you run `clasp update-deployment`. If the page looks old, you probably skipped this step.
- **Use `update-deployment`, not `create-deployment`.** A new deployment gets a new URL.
- `clasp push -f` uploads **everything** in `app/gas/`, including the git-ignored `Env.js`, `HistoryData.js` and `Secrets.js` if they exist. `Env.js` must be there. Delete `Secrets.js` once the key is stored. `HistoryData.js` is harmless to keep.

---

## Monthly use

Open the app from the sheet («RKS → Открыть приложение») or from a bookmark of the web app URL. Both work on a phone.

**Loading window.** Whenever the page waits — for the first data, the bill, the photos, the calculation, the save, a
PDF — a window with a spinner covers it and says what is happening («Загружаю данные…», «Считаю счёт…» …); the page
can't be clicked until it closes. If the page script never starts, after 30 s the window says to reload the page.
The same window is in «помощник». Texts: `BUSY_TEXT` in `Client.html` / `WizardClient.html`.

1. **Квитанция ЕПД (bill).** Choose the month's EPD PDF.
   - The page shows the month and the parsed totals.
   - It shows the bill's status: «новая» (new), «уже загружена» (already stored), «уже выставлена» (already invoiced, so its amounts aren't charged again) or «только справочно» (reference only, older than `FIRST_BILLABLE_MONTH`).
   - You can skip this step if there's no new bill. Tariffs then come from the newest stored EPD.
2. **Показания (readings).**
   - Set the reading date. It defaults to today and becomes the invoice ID.
   - Add the 4 photos: cold water, hot water, T1, T2.
   - Gemini fills in the four values. Check each one against its photo and against the previous reading shown under the field, and fix any it got wrong.
   - Readings that look doubtful, are lower than last time, or are unusually high are highlighted.
   - If Gemini is unavailable, type the values in yourself.
3. **Счёт (invoice).** Press «Рассчитать» (calculate).
   - Switch recalculation lines on or off.
   - Optionally add an adjustment with a description and an amount. A negative amount is in the tenant's favour.
   - Check the preview, then press «Сохранить и скачать PDF» (save and download PDF).
   - The PDF `Счёт ЖКУ <ID>.pdf` downloads. Everything is written to the sheet and Drive, and «Отчёт» refreshes.
4. **Send the PDF** to the tenant yourself. The app never sends anything.

You need either a bill or readings to calculate. If you skip a month, the next invoice picks up every bill that hasn't been invoiced yet.

**«Прошлые счета» (past invoices).** This lists every invoice, including the imported history. The «PDF» button rebuilds that invoice's PDF from the sheet.

**Sheet menu «RKS»:**

| Item | What it does |
|---|---|
| Открыть приложение | link to the web app (the old page, the default) |
| Открыть новую версию (помощник) | link to the wizard on its beta deployment; «ещё не выпущена» while `WIZARD_DEPLOYMENT_ID` is not set |
| Перестроить отчёт | rebuild «Отчёт» (it is also rebuilt after every save) |
| Самопроверка отчёта | compare the sheet formulas with the reference totals computed in code |
| Обновить список файлов | rewrite the «Файлы» tab from Drive (also done after every save) |
| Справка по меню | one window that explains every item and what you will see after it ran |

Every item ends with a dialog in Russian that has two parts: «Что делает этот пункт» (the explanation) and «Результат» (what happened this time: counts and period, «Расхождений нет» or the list of differences, or «Не получилось» with the reason). The slow items («Перестроить отчёт», «Обновить список файлов») also show a toast while they work. The explanations and the wording of the results are in `app/gas/MenuInfo.js` (`MENU_ITEMS`), and `onOpen` builds the menu from the same list, so a new item gets its explanation by being added there.

**Welcome window.** When the owner opens the sheet, a small window appears (`welcomeOnOpen` in `Menu.js`, text in `MenuInfo.js`). Once the new version is released (`WIZARD_DEPLOYMENT_ID` set), it offers the choice: the default is the big button «Открыть помощник (новая версия)» (it has the focus, so Enter opens it), and under it a small link «Старая версия». Without `WIZARD_DEPLOYMENT_ID` it has the single button «Открыть приложение RKS». It does not block the sheet and can just be closed. It is shown only if the person opening the sheet is the sheet's owner (the active user's email equals the owner's). The app link works for the owner alone, so anybody the sheet is shared with, and any case where the check can't be made, sees no window.

Google does not let the plain `onOpen` (a *simple trigger*) show a window: it fails with «Specified permissions are not sufficient to call Ui.showModelessDialog». So the window comes from an *installable* trigger, which has to be added once: *Extensions → Apps Script → Triggers (clock icon) → Add Trigger*, function `welcomeOnOpen`, event source «From spreadsheet», event type «On open», Save. A new sheet needs the same step. To switch the window off, delete that trigger.

The one-time setup and check functions have no menu item. Open *Extensions → Apps Script*, pick the function in the list at the top and press *Run*:

| Function | What it does |
|---|---|
| `importHistory` | one-time history import (refuses if the tabs already have data) |
| `menuOrganizeDrive` | create the Drive folder tree and move the sheet into `RKS` (safe to repeat) |
| `menuVerifyInbox` | check every file of the local `inbox/` against `ЕПД/`, `Показания/`, `Счета/` by name and size |

To put one of them back in the menu, add an `.addItem(...)` line to `onOpen` in `Menu.js` and run `npm run deploy`.

---

## Wizard (beta)

The same app as a three-step wizard with an explanation in plain Russian on every step, for people who are not
technical. Design: `docs/superpowers/specs/2026-12-01-landlord-wizard-design.md`.

1. **Квитанция.** Upload the EPD PDF; the tariffs the invoice will use appear at once, with what goes into the invoice
   whole (heating, hot-water heating), the recalculations and, collapsed, what the owner pays. No new bill →
   «Новой квитанции нет»: the tariffs of the newest stored bill are shown and used.
2. **Показания.** Date, the 4 photos, the four values with the previous reading and the consumption under each.
   «Показаний в этом месяце нет» is available only with a new bill from step 1.
3. **Счёт.** Total, recalculation checkboxes, an optional adjustment, the preview, «Сохранить и скачать PDF».

«Прошлые счета» is collapsed; every invoice in it opens to show the invoice itself and has «Скачать PDF».

**«Старые квитанции»** (also collapsed, wizard only) loads past bills into the sheet and the report: pick any number of
PDFs, check the list (month, «Начислено», what will happen with each file), press «Записать новые квитанции». No readings
are needed and no invoice is created. A month that is already in «ЕПД» is never changed, so the same files can be
chosen again safely. A bill from November 2026 on that was not billed yet goes into the next invoice. The layout is
tested on bills from November 2025 on; an older one that can't be read is listed with the reason and the rest are stored.
Settings are collapsed too. Calculation and saving are the same server code as the old page: **an invoice saved in the
wizard is a real one**.

**Where it lives.** The wizard has its own web app deployment, `<WIZARD_DEPLOYMENT_ID>`, so the main link
(`<WEBAPP_DEPLOYMENT_ID>`), «RKS → Открыть приложение» and the welcome window keep serving the old page. The wizard is
opened with «RKS → Открыть новую версию (помощник)».

| Command | Moves |
|---|---|
| `npm run deploy -- "…"` | only the main deployment (old page by default) |
| `npm run deploy:beta -- "…"` | only the wizard deployment |

Both push the same code first (`clasp push -f`), which is what the sheet menu runs. A push from a checkout without the
generated files would delete them in Apps Script, so `deploy:beta` stops if `gas/HistoryData.js` or
`gas/InboxManifest.js` is missing (`npm run history`, `npm run inbox`).

**First release** (once):

```powershell
cd app
clasp create-deployment -d "RKS помощник (бета)"   # prints AKfycb… → WIZARD_DEPLOYMENT_ID in ../.env
npm run history; npm run inbox; npm test
npm run deploy:beta -- "помощник: первая версия"
```

After merging the wizard into `main`, ship both when the shared code changes: `npm run deploy` and `npm run deploy:beta`.

**Access.** Like the old page, the wizard opens only under the owner's Google account (`access: MYSELF`). Letting other
accounts use it is a separate security decision: whoever can open the link can write to the sheet and Drive.

**Making it the default (later, the owner's call).** `doGet` serves `Wizard` without the parameter, `npm run deploy`,
remove the menu item «Открыть новую версию (помощник)», then delete `Index.html` / `Client.html` and move the helpers
shared with `WizardClient.html` into one place.

---

## Settings and secrets

### Local: `.env` (repo root, never in git)

All deployment-specific identifiers live here and nowhere in the tracked code or docs. The docs refer to them as `<KEY_NAME>`. See `.env.example` for the template.

| Key | Used by | What it is |
|---|---|---|
| `SPREADSHEET_ID` | `Env.js` → `openBook()`; `.clasp.json` `parentId` | the Google Sheet |
| `SCRIPT_ID` | `.clasp.json` `scriptId` | the Apps Script project bound to the sheet |
| `WEBAPP_DEPLOYMENT_ID` | `Env.js` → menu link; `npm run deploy` | the web app deployment (`AKfycb…`) |
| `WIZARD_DEPLOYMENT_ID` | `Env.js` → «Открыть новую версию (помощник)»; `npm run deploy:beta` | the wizard's own (beta) deployment; optional |
| `COLD_METER_SERIAL`, `HOT_METER_SERIAL` | `Env.js` → Gemini prompt | water meter serial numbers |
| `GEMINI_API_KEY`, `MODEL_NAME` | `npm run secrets`, `npm run eval` | never copied into `Env.js` |
| `POWER_METER_SERIAL`, `EPD_ACCOUNT_NUMBER` | nothing (reference only) | electricity meter serial, EPD personal account |

`npm run env` reads `.env` and writes the git-ignored `app/gas/Env.js` (`var ENV = {...}`) and `app/.clasp.json`. It prints key names only. Inside Apps Script the code reads values through `env('NAME')`, which fails with a clear message if a value is missing.

### In Apps Script: Script Properties

| Setting | Where | Default |
|---|---|---|
| `GEMINI_API_KEY` | Script Properties | — (the page asks for it) |
| `MODEL_NAME` | Script Properties | `DEFAULT_MODEL` in `Config.js` (`gemini-3.5-flash`) |
| `INVOICE_FOOTER` | Script Properties | empty. Text printed at the bottom of the invoice, e.g. payment details |
| `DRIVE_FOLDER_ID` | Script Properties | set automatically when the `RKS` folder is first created |

Change them in the app under «Настройки» (Settings). An empty key or model field leaves the saved value unchanged.

**Bootstrapping the key from `.env`** (instead of pasting it into Settings):

```powershell
cd app
npm run secrets                            # writes gas/Secrets.js from ../.env
npm run deploy -- "key bootstrap"
```

1. Run the commands above.
2. Open the app once. The key moves into Script Properties.
3. Delete `gas/Secrets.js`.
4. Run `npm run deploy` again.

The key must never appear in the source, the logs or the sheet. Gemini errors mask it as `***`.

---

## Tests and local tools

Run everything from `app/`:

| Command | What it does |
|---|---|
| `npm test` | runs all `test/*.test.mjs` with `node:test` |
| `npm run env` | builds `gas/Env.js` and `.clasp.json` from `../.env` |
| `npm run push` | `npm run env`, then `clasp push -f` |
| `npm run deploy [-- "description"]` | `npm run push`, then `clasp update-deployment <WEBAPP_DEPLOYMENT_ID>` |
| `npm run deploy:beta [-- "description"]` | checks the generated files, `npm run push`, then `clasp update-deployment <WIZARD_DEPLOYMENT_ID>` |
| `npm run history` | builds `gas/HistoryData.js` for `importHistory` |
| `npm run inbox` | builds `gas/InboxManifest.js` (dated folders, file names and sizes of `inbox/`) for `menuOrganizeDrive` and the check of `menuVerifyInbox` |
| `npm run secrets` | builds `gas/Secrets.js` from `../.env` |
| `npm run eval [model …]` | Gemini accuracy on 15 labelled photo sets (60 photos), using the real meter serials; needs `.env` and `inbox/readings/` |

`test/gas-context.mjs` loads every `gas/*.js` file into one `vm` context, mirroring how Apps Script works, except `Secrets.js` and `Env.js`. The tests then call the pure functions directly.

The tests never see the real IDs. They get placeholder values (`TEST_ENV`), so they run without a `.env`.

The suites that parse real bills (`api`, `attribution`, `billParser`, `history`, `invoice`, `invoiceView`, `rows`, `wizard`) read `../inbox/bills/<YYYY-MM-01>/*.pdf`. That folder is private and not in git, so those suites fail with `ENOENT` without it. To run all the others on a fresh clone (after `npm install`):

```powershell
$needBills = 'api', 'attribution', 'billParser', 'history', 'invoice', 'invoiceView', 'rows', 'wizard'
node --test (Get-ChildItem test\*.test.mjs | Where-Object { ($_.Name -replace '\.test\.mjs$') -notin $needBills }).FullName
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| clasp: *User has not enabled the Apps Script API* | enable it at <https://script.google.com/home/usersettings>, wait a minute, retry |
| clasp: *permission denied* / project not found | `clasp login` with the account that owns the sheet |
| Web app shows old behaviour after a push | `npm run deploy` (a push alone doesn't update the web app) |
| «Нет SPREADSHEET_ID в gas/Env.js — заполните .env и выполните npm run env» (or another key) | the code was pushed without `Env.js`. Fill in `.env` and run `npm run deploy` |
| `.env not found` / `Missing in .env: …` | copy `.env.example` to `.env` (repo root) and fill in the keys it names |
| «Нет ключа Gemini — откройте «Настройки»» | paste the key in «Настройки» |
| `Gemini HTTP 429` / other Gemini error | free-tier limit or outage. Type the four values in yourself and save as usual |
| «Счёт … уже сохранён» | an invoice with that reading date already exists. Check the date. To redo a saved invoice, delete its rows by hand: its row in «Счета», its rows in «Начисления», its readings row in «Показания», and the «ЕПД» rows if that bill month was first uploaded with it. Then run «Перестроить отчёт» |
| Save fails on a brand-new sheet (e.g. an error about `null`) | the data tabs don't exist yet. Run `importHistory` first (setup step B7) |
| EPD parse error | only the first page of an МосОблЕИРЦ EPD is supported. Any other format is out of scope |
| «Импорт отменён: вкладки уже заполнены» | the import is one-time only. Clear the four data tabs first if you really want to re-import |
| Report totals look off | «RKS → Самопроверка отчёта», then «Перестроить отчёт» |
