# RKS — tenant utility billing

A Google Apps Script app bound to the owner's Google Sheet. Once a month the owner uploads the
utility bill (ЕПД, МосОблЕИРЦ PDF) and four meter photos. The app reads the numbers from them,
shows them for checking, calculates the tenant's invoice by fixed rules, and produces a PDF to
send to the tenant. Everything is stored in the sheet, which also holds a monthly owner report
of what the tenant paid and what the owner paid.

- **Who uses it:** only the owner. The tenant only receives the PDF.
- **Where it runs:** a web app link that works in a phone or desktop browser, plus an «RKS» menu in the sheet.
- **What it costs:** nothing beyond a Gemini API key (free tier is enough). Only the meter photos are sent to Gemini. The bill PDF never leaves Google.

The full agreed design (in Russian) is in
[`docs/superpowers/specs/2026-11-30-rks-tenant-billing-design.md`](docs/superpowers/specs/2026-11-30-rks-tenant-billing-design.md),
the implementation plan in [`docs/superpowers/plans/`](docs/superpowers/plans/).

---

## Contents

1. [File structure](#file-structure)
2. [Architecture](#architecture)
3. [Setup from scratch](#setup-from-scratch)
4. [Deployment (shipping a change)](#deployment-shipping-a-change)
5. [Monthly use](#monthly-use)
6. [Settings and secrets](#settings-and-secrets)
7. [Tests and local tools](#tests-and-local-tools)
8. [Troubleshooting](#troubleshooting)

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
    │   └── history-source.json # curated history from the old «RKS Meters» tab (12 invoices)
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
    │   │   ── adapters (Apps Script only) ──
    │   ├── Api.js              #   doGet + google.script.run endpoints (api*)
    │   ├── Repo.js             #   Sheets: create tabs, read state, append rows
    │   ├── Report.js           #   «Отчёт» tab: formulas, formats, charts, self-check
    │   ├── Store.js            #   Drive archive RKS/Счета/<ID>/
    │   ├── Gemini.js           #   UrlFetchApp → Gemini generateContent
    │   ├── Pdf.js              #   invoice HTML → PDF
    │   ├── Settings.js         #   Script Properties (key, model, invoice footer)
    │   ├── Menu.js             #   «RKS» spreadsheet menu
    │   ├── History.js          #   one-time «Импорт истории»
    │   │   ── web page ──
    │   ├── Index.html          #   page markup (3 steps, past invoices, settings)
    │   ├── Client.html         #   page script: pdf.js, photo resize, calls to api*
    │   ├── Styles.html         #   page styles
    │   │   ── generated, not in git ──
    │   ├── Env.js              #   `npm run env` → `var ENV = {...}` (sheet ID, deployment ID, serials)
    │   ├── HistoryData.js      #   `npm run history` → data for «Импорт истории»
    │   └── Secrets.js          #   `npm run secrets` → one-time key bootstrap; delete after use
    ├── test/                   # node:test suites (*.test.mjs), fixtures, gas-context.mjs
    └── tools/
        ├── make-env.mjs        # builds gas/Env.js and .clasp.json from ../.env (prints key names only)
        ├── deploy.mjs          # make-env + clasp push + update the web app deployment
        ├── build-history.mjs   # builds gas/HistoryData.js from data/ + inbox/bills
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
  SHEET[("Google Sheet<br/>Показания · ЕПД · Счета<br/>Начисления · Отчёт")]
  DRIVE[("Google Drive<br/>RKS/Счета/{ID}/")]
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

- **Client** (`Index.html`, `Client.html`, `Styles.html`). Plain HTML/JS with no framework.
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

### What «Сохранить» (save) does

`apiSaveInvoice` runs under a script lock and does the following in order:

1. Reads the state from the sheet.
2. Checks the readings again and recomputes the invoice. This is the same code the preview uses.
3. Rejects a duplicate invoice ID, a missing value, a reading date that isn't later than the last invoiced one, and any meter value lower than the last one.
4. Renders the PDF.
5. Saves the EPD, the photos and the PDF to Drive in `RKS/Счета/<ID>/`.
6. Adds rows to the «Показания», «ЕПД», «Счета» and «Начисления» tabs. Bill rows are only added the first time that month's EPD is saved.
7. Rebuilds «Отчёт».
8. Sends the PDF back to the browser, which downloads it.

The invoice ID is the reading date `YYYY-MM-DD`, or the invoice date if there are no readings.

### Data (sheet tabs)

| Tab | One row per | Notes |
|---|---|---|
| «Показания» (readings) | set of 4 readings | date, accounting month, cold/hot water m³, day/night kWh, source, photos link |
| «ЕПД» (bills) | service in a bill month | volume, tariff, charged, recalculation, category, file link; separate rows for the penalty (`штраф`) and late fees (`пени`) |
| «Счета» (invoices) | invoice | readings from/to, per-meter prev/curr/consumption/tariff/amount, heating, hot-water energy, recalculations, adjustment, total, bill months covered, PDF link |
| «Начисления» (charges) | (invoice, month, article) | the invoice spread over calendar months; source for the report |
| «Отчёт» (report) | month | SUMIFS over «ЕПД» and «Начисления»: billed vs. tenant vs. owner per article, tenant share %, yearly totals, 2 charts |

The old «RKS Meters» tab is never touched. It stays as the archive.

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
2. Put back the files that aren't in git. Copy them from the old computer or a backup:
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
   npm test                    # all 104 tests should pass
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
   Then in the sheet run «RKS → Импорт истории» (import history). It creates the four data tabs, fills them and builds «Отчёт». It refuses to run if the tabs already have data.

   On a new sheet this step is required, not optional:
   - It's the only step that creates the data tabs. Saving an invoice assumes they already exist.
   - The first new invoice uses the last invoiced readings as its starting point.

   The app as it stands can't start from an empty history.
8. **Privacy.** In the sheet's *Share* settings, turn off "Anyone with the link". Otherwise a tenant who has the link can see the owner's report.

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
| Открыть приложение | link to the web app |
| Перестроить отчёт | rebuild «Отчёт» (it is also rebuilt after every save) |
| Самопроверка отчёта | compare the sheet formulas with the reference totals computed in code |
| Импорт истории | one-time history import (refuses if the tabs already have data) |
| Пробный PDF | diagnostic: writes a sample invoice PDF into the Drive folder `RKS` |

---

## Settings and secrets

### Local: `.env` (repo root, never in git)

All deployment-specific identifiers live here and nowhere in the tracked code or docs. The docs refer to them as `<KEY_NAME>`. See `.env.example` for the template.

| Key | Used by | What it is |
|---|---|---|
| `SPREADSHEET_ID` | `Env.js` → `openBook()`; `.clasp.json` `parentId` | the Google Sheet |
| `SCRIPT_ID` | `.clasp.json` `scriptId` | the Apps Script project bound to the sheet |
| `WEBAPP_DEPLOYMENT_ID` | `Env.js` → menu link; `npm run deploy` | the web app deployment (`AKfycb…`) |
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
| `npm run history` | builds `gas/HistoryData.js` for «Импорт истории» |
| `npm run secrets` | builds `gas/Secrets.js` from `../.env` |
| `npm run eval [model …]` | Gemini accuracy on 15 labelled photo sets (60 photos), using the real meter serials; needs `.env` and `inbox/readings/` |

`test/gas-context.mjs` loads every `gas/*.js` file into one `vm` context, mirroring how Apps Script works, except `Secrets.js` and `Env.js`. The tests then call the pure functions directly.

The tests never see the real IDs. They get placeholder values (`TEST_ENV`), so they run without a `.env`.

The suites that parse real bills (`api`, `attribution`, `billParser`, `history`, `invoice`, `invoiceView`, `rows`) read `../inbox/bills/<YYYY-MM-01>/*.pdf`. That folder is private and not in git, so those suites fail with `ENOENT` without it. The rest run on a fresh clone:

```powershell
node --test test/env.test.mjs test/util.test.mjs test/classify.test.mjs test/readings.test.mjs test/meterAi.test.mjs test/client.test.mjs test/repoSpecs.test.mjs test/reportLayout.test.mjs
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
| Save fails on a brand-new sheet (e.g. an error about `null`) | the data tabs don't exist yet. Run «Импорт истории» first (setup step B7) |
| EPD parse error | only the first page of an МосОблЕИРЦ EPD is supported. Any other format is out of scope |
| «Импорт отменён: вкладки уже заполнены» | the import is one-time only. Clear the four data tabs first if you really want to re-import |
| Report totals look off | «RKS → Самопроверка отчёта», then «Перестроить отчёт» |
