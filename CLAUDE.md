# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A Google Apps Script app bound to the owner's Google Sheet: it reads the monthly utility bill (ЕПД, PDF) and four
meter photos, calculates the tenant's invoice, saves it as a PDF and keeps the owner's report. `README.md` has the
setup, deployment, data tabs, billing algorithm and troubleshooting. Billing rules and architecture are agreed in
`docs/superpowers/specs/` (in Russian); the spec is authoritative over the code and the README.

## Commands

Run from `app/`. There is no build step and no linter.

```powershell
npm install                                   # pdfjs-dist, for tests and tools
npm test                                      # all test/*.test.mjs
node --test test/invoice.test.mjs             # one file
node --test --test-name-pattern="README worked example" test/readmeExample.test.mjs   # one test
npm run push                                  # regenerate Env.js, then clasp push -f
npm run deploy -- "what changed"              # push + move the main web app deployment
npm run deploy:beta -- "what changed"         # push + move only the wizard's deployment
```

`README.md` «Tests and local tools» lists the other scripts (`history`, `inbox`, `secrets`, `eval`).

## Push and deploy are production

There is no staging: the script, the sheet and the Drive folder are the live ones, and an invoice saved from either
web page is real. `push`, `deploy` and `deploy:beta` all run `clasp push -f`, which makes the remote project match
the local `app/gas/` exactly and changes what the sheet menu runs immediately.

A fresh clone or worktree lacks the git-ignored `.env`, `inbox/`, `app/node_modules/`, `gas/HistoryData.js` and
`gas/InboxManifest.js`:

- Without `inbox/`, the suites that parse real bills fail with `ENOENT`: `api`, `attribution`, `billParser`,
  `history`, `invoice`, `invoiceView`, `rows`, `wizard`. A junction to the main checkout's `inbox/` fixes this;
  delete the junction itself (non-recursively) before removing the worktree.
- Before pushing or deploying, copy `.env`, `HistoryData.js` and `InboxManifest.js` from a checkout that has them.
  Only `deploy:beta` checks for them; `push` and `deploy` silently delete the missing ones from Apps Script.

## Architecture

**One global scope.** Apps Script has no modules: every `gas/*.js` shares one scope and files load alphabetically.
Top-level code may only declare literals and functions; anything that needs another file's value is built lazily
(see `tabSpecs_()` in `Repo.js`). File names must be unique ignoring the extension (`Wizard.html` is why the server
side is `WizardApi.js`).

**Pure logic vs. adapters.** `test/gas-context.mjs` loads all of `gas/*.js` into one Node `vm` context, so logic
that touches no Google service is unit-tested directly. Adapters (`Repo`, `Report`, `Store`, `CatalogDrive`,
`Gemini`, `Pdf`, `Settings`, `Menu`) can only be fully checked by deploying. Put new logic in a pure file and keep
the adapter thin; some files (`Api.js`, `WizardApi.js`) hold pure helpers above the endpoints.

**Data flow.** The browser extracts the bill's text items with pdf.js (same pinned version as the tests) and resizes
photos; the server parses (`BillParser` → `Classify`), computes (`Invoice.computeInvoice`, shared by preview and
save), renders one HTML used for both preview and PDF (`InvoiceView`), and on save writes Drive, the sheet, the
report and the file catalog under a script lock (`apiSaveInvoice`).

**The sheet is the database, addressed by column position.** A column change touches the headers and row mappers in
`Rows.js` (including the numeric indices in `rowToInvoiceSummary`), the per-column formats in `Repo.js`, the column
letters in the report's `SUMIFS` formulas (`ReportModel.js`) and `test/repoSpecs.test.mjs`. Existing tabs are not
migrated: headers are written only into an empty tab.

**The report is computed twice on purpose.** `reportLayout` emits sheet formulas and `monthlySummary` computes the
same totals in code; «Самопроверка отчёта» compares them. Change both together.

**Two web pages, one server.** `doGet` serves `Index.html`/`Client.html` by default and `Wizard.html`/
`WizardClient.html` with `?ui=wizard`, each on its own deployment. The client helpers are copied, not shared, so a
UI fix usually applies to both. Every `call('api…')` needs a `BUSY_TEXT` entry in that client (tested).

**Menu.** `onOpen`, the help window and the result dialogs are all driven by `MENU_ITEMS` in `MenuInfo.js`.

## Conventions

- Everything the owner or tenant reads is in Russian. The wizard is called «помощник», never «мастер» (tested).
- IDs, links, meter serials and keys live only in `.env` (see `.env.example`); tracked code and docs refer to them as
  `<KEY_NAME>`, and code reads them through `env('NAME')` at call time. `inbox/` holds private bills and photos.
- The app never rewrites an earlier invoice: no retroactive corrections.
- The worked example in `README.md` «Calculation algorithm» is mirrored by `test/readmeExample.test.mjs`; change them
  together.
