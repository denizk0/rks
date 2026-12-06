# RKS: мастер «Счёт арендатору» — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Мастер из трёх шагов (квитанция с тарифами → показания → счёт) на отдельной бета-ссылке, открываемой новым пунктом меню RKS; старая страница остаётся по умолчанию.

**Architecture:** Чистая логика мастера — в новом `app/gas/Wizard.js` (тестируется в Node через `loadGas`). Новая страница — `Wizard.html` + `WizardClient.html` + `WizardStyles.html`; `doGet` выбирает её по `?ui=wizard`. Сохранение и расчёт — прежние `apiPreviewInvoice` / `apiSaveInvoice`. Бета — второе развёртывание Apps Script (`<WIZARD_DEPLOYMENT_ID>`), выпускается `npm run deploy:beta`.

**Tech Stack:** Google Apps Script (V8), clasp 3.4.1, HtmlService, pdf.js 4.10.38, Node 24 (`node:test`, `node:vm`).

**Spec:** `docs/superpowers/specs/2026-12-01-landlord-wizard-design.md`

## Global Constraints

- Не меняются: `Index.html`, `Client.html`, `Styles.html`, расчёт (`Invoice.js`, `InvoiceView.js`, `Readings.js`, `BillParser.js`), `apiGetState` / `apiParseBill` / `apiPreviewInvoice` / `apiSaveInvoice` / `apiInvoicePdf`, прежние пункты меню, `welcomeOnOpen`, `tools/deploy.mjs`.
- `doGet` без параметра — старая страница `Index`; `?ui=wizard` — `Wizard`.
- `<WEBAPP_DEPLOYMENT_ID>` не трогаем; бета — только `<WIZARD_DEPLOYMENT_ID>`, название развёртывания «RKS мастер (бета)».
- Пункт меню «Открыть новую версию (мастер)», `fn: 'menuOpenWizard'`, сразу после «Открыть приложение».
- Верхний уровень `app/gas/*.js` — только `function` и `var` с литералами (Apps Script склеивает файлы).
- Все тексты интерфейса — по-русски, без терминов: «квитанция за квартиру (ЕПД)», «холодная вода», «горячая вода», «водоотведение (канализация)», «электричество днём (T1)», «электричество ночью (T2)».
- pdf.js в браузере — ровно `pdfjs-dist@4.10.38` с jsDelivr (как в `Client.html`).

## Review Focus

1. Загружен не тот PDF (скан, другая квитанция) → понятная ошибка на шаге 1, можно выбрать другой файл или «Новой квитанции нет»; «Далее» не пропускает дальше с нераспознанной квитанцией. Тест: `apiWizardParseBill` с мусором отдаёт `error` без `tariffs` (Task 1).
2. Загружена уже выставленная квитанция → тарифы показаны, в расчёт не идёт, статус «уже вошла в счёт». Тест: `wizardBillStatus` (Task 1).
3. Квитанция из таблицы (без проверок) → шаг 1 не пишет «суммы сходятся». Тест: `wizardTariffs` для строк из `rowsToBills` даёт `checkText: null` (Task 1).
4. Ни новой квитанции, ни невыставленных, и «показаний нет» → посчитать нечего; переключатель «показаний нет» недоступен, объяснено почему. Проверка вживую (Task 6), логика — одна строка в клиенте.
5. Исторический счёт без строк «Начисления» или неизвестный ID → раскрытие показывает ошибку на месте, страница работает. Тест: `savedInvoiceHtml` с неизвестным ID (Task 1).

---

### Task 1: Серверная логика мастера (`Wizard.js`)

**Files:**
- Create: `app/gas/Wizard.js`
- Test: `app/test/wizard.test.mjs`

**Interfaces:**
- Consumes: `INVOICE_METER_LINES`, `latestBill`, `pendingBills` (Invoice.js); `withUploadedBill`, `apiParseBill` (Api.js); `invoiceView`, `invoiceHtml`, `invoiceFromRecords`, `previousSummary`, `monthNameRu`, `formatMoney`, `rowToCharge`, `readRows_`, `loadState`, `openBook`, `hasApiKey`, `getSetting`, `DEFAULT_MODEL`, `RECALC_DEFAULT_CATEGORIES`, `FIRST_BILLABLE_MONTH`.
- Produces:
  - `wizardTariffs(bill) -> {month, monthText, meters:[{key,label,unitText,tariff,tariffText}], whole:[{label,amount,amountText}], recalcs:[{label,reason,amountText,included}], ownerOnly:[{label,amountText}], ownerTotalText, checkText: string|null, problems: string[]}`
  - `wizardBillStatus({billable, invoiced, stored}) -> {text, usable}`
  - `wizardStateFrom(st, settings) -> {lastReadings, lastInvoice, pendingMonths, latestBillMonth, firstBillableMonth, settings, tariffs, invoiceCount}`
  - `savedInvoiceHtml(st, charges, id, footer) -> {html, errors:[]}` или `{errors:['Счёт <id> не найден']}`
  - эндпоинты: `apiWizardState()`, `apiWizardParseBill(items) -> apiParseBill(items) + {status, tariffs, tariffsMonth, otherPending}`, `apiInvoiceHtml(id)`

- [ ] **Step 1: Тесты** (`wizard.test.mjs`, ноябрьская ЕПД `billPath('2026-11')`, как в `api.test.mjs`):
  - `wizardTariffs(nov)`: `month === '2026-11'`, `monthText === 'ноябрь 2026'`; `meters.map(m => m.key)` = `['cold','hot','sewage','day','night']`; тарифы `[65.21, 65.21, 48.1, 9.63, 4.33]`; `meters[2].tariffText === '48,10'`; `meters[0].unitText === '₽ за м³'`, `meters[3].unitText === '₽ за кВт·ч'`; `meters[0].label === 'Холодная вода'`.
  - `whole` = Отопление 1267.34 и «Горячая вода — подогрев» 1001.04.
  - `recalcs`: 2 строки (`ВОДООТВЕДЕНИЕ ОДН` 22,48 и `ХОЛОДНОЕ В/С ОДН` 34,22), обе `included: true`, `reason` из `recalcDetails`.
  - `ownerOnly` содержит `ВЗНОС НА КАПИТАЛЬНЫЙ РЕМОНТ` и `ДОБРОВОЛЬНОЕ СТРАХОВАНИЕ`, не содержит `ХОЛОДНОЕ В/С` и `ОТОПЛЕНИЕ`; `ownerTotalText === formatMoney(сумма charged строк категорий owner/odn/insurance/other)`.
  - `checkText === 'Квитанция прочитана, суммы сходятся.'`, `problems` пуст; при `checks: [{ok:false, message:'X'}]` → `checkText === null`, `problems = ['X']`.
  - Квитанция из таблицы: `wizardTariffs(rowsToBills(billToRows(nov, ''))[0]).checkText === null` и тарифы те же.
  - Квитанция без строки «ХОЛОДНОЕ В/С»: `meters[0].tariff === null`, `tariffText === '—'`.
  - `wizardBillStatus`: `{billable:false}` → `usable:false`, текст содержит «только для справки»; `{billable:true, invoiced:true}` → `usable:false`, «уже вошла в счёт»; `{billable:true, stored:true}` → `usable:true`, «уже загружена»; новая → `usable:true`, «Новая квитанция».
  - `wizardStateFrom({bills:[nov], invoices:[{...}], invoicedMonths:[], lastReadings, lastInvoice:null}, settings)`: `tariffs.month === '2026-11'`, `pendingMonths = ['2026-11']`, `invoiceCount === 1`; без квитанций → `tariffs === null`.
  - `savedInvoiceHtml(st, [], 'nope', '')` → `{errors:['Счёт nope не найден']}`.
  - `apiWizardParseBill([{str:'мусор', x:0, y:0, w:1}])` (с заглушками `openBook`/`loadState` через присваивание в контексте) → есть `error`, нет `tariffs`.
- [ ] **Step 2:** `node --test test/wizard.test.mjs` → FAIL (`wizardTariffs is not a function`).
- [ ] **Step 3:** Реализовать `Wizard.js`. Подписи и значения — из Interfaces и тестов. Подписи тарифов: `WIZARD_METER_LABELS = {cold:'Холодная вода', hot:'Горячая вода', sewage:'Водоотведение (канализация)', day:'Электричество днём (T1)', night:'Электричество ночью (T2)'}`; `whole` — категории `tenant-bill` с `charged > 0`, подписи из `INVOICE_BILL_LABELS`; `recalcs` — как в `computeInvoice` (не `insurance`, `recalc ≠ 0`, `included` по `RECALC_DEFAULT_CATEGORIES`); `ownerOnly` — категории `owner`, `odn`, `insurance`, `other` с `charged ≠ 0`, подпись = `service`. `apiWizardParseBill` дополнительно: `status = wizardBillStatus(r)`, `tariffsMonth` = месяц `latestBill(withUploadedBill(st, bill).bills)`, `otherPending` = невыставленные месяцы кроме загруженного. `apiInvoiceHtml(id)` = `savedInvoiceHtml(loadState(ss), charges этого id из 'charges', id, footer)` в `try`, ошибка → `{errors:[e.message]}`.
- [ ] **Step 4:** `npm test` → все тесты PASS.
- [ ] **Step 5:** Commit `feat: wizard server logic — tariffs for step 1, bill status, saved invoice html`.

### Task 2: Вход в мастер — `doGet`, ссылка беты, пункт меню

**Files:**
- Modify: `app/gas/Api.js` (`doGet`), `app/gas/Config.js` (`wizardUrl`), `app/gas/MenuInfo.js` (`MENU_ITEMS`, `openWizardOutcome`), `app/gas/Menu.js` (`menuOpenWizard`), `app/tools/make-env.mjs` (`GAS_KEYS`), `.env.example`
- Test: `app/test/wizardEntry.test.mjs`, `app/test/menuInfo.test.mjs`, `app/test/env.test.mjs`

**Interfaces:**
- Produces: `doGet(e)`; `wizardUrl() -> string|null` (`https://script.google.com/macros/s/<WIZARD_DEPLOYMENT_ID>/exec?ui=wizard`, `null` без ключа — без исключения); `openWizardOutcome(url|null) -> {ok, lines, link?}`; `menuOpenWizard()`; `GAS_KEYS` включает `WIZARD_DEPLOYMENT_ID` (необязательный).

- [ ] **Step 1: Тесты**
  - `doGet()` и `doGet({parameter:{}})` → шаблон `'Index'`; `doGet({parameter:{ui:'wizard'}})` → `'Wizard'` (заглушка `HtmlService.createTemplateFromFile` записывает имя и возвращает цепочку `evaluate/setTitle/addMetaTag`).
  - `wizardUrl()`: `loadGas({...TEST_ENV, WIZARD_DEPLOYMENT_ID:'AKfycb-w'})` → `…/AKfycb-w/exec?ui=wizard`; `loadGas()` → `null`.
  - `openWizardOutcome('u')` → `ok:true`, `link.url === 'u'`, `link.text === 'Открыть новую версию RKS'`; `openWizardOutcome(null)` → `ok:false`, строка содержит «ещё не выпущена».
  - `menuInfo.test.mjs`: порядок `['Открыть приложение', 'Открыть новую версию (мастер)', 'Перестроить отчёт', 'Самопроверка отчёта', 'Обновить список файлов']`, уникальных `fn` — 6, `onOpen` добавляет `item|Открыть новую версию (мастер)|menuOpenWizard` вторым.
  - `env.test.mjs`: `full` получает `WIZARD_DEPLOYMENT_ID`; без него `renderEnvFiles` не жалуется (нет в `missing`, нет в `warnings`).
- [ ] **Step 2:** `npm test` → новые проверки FAIL.
- [ ] **Step 3:** Реализовать. `doGet`: `var page = e && e.parameter && e.parameter.ui === 'wizard' ? 'Wizard' : 'Index'`; заголовок вкладки для мастера `'RKS — счёт арендатору (новая версия)'`. Пояснение пункта меню (`what`): «Показывает ссылку на новую версию приложения — пошаговый мастер: квитанция и тарифы, показания счётчиков, счёт арендатору, с подсказками на каждом шаге. Старая версия остаётся в пункте «Открыть приложение». Счета, сохранённые в новой версии, — настоящие, как в старой.» `result`: «Окно со ссылкой на новую версию. Нажмите на неё — мастер откроется в новой вкладке.» `.env.example`: строка `WIZARD_DEPLOYMENT_ID=` с комментарием.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: «Открыть новую версию (мастер)» in the RKS menu; doGet opens the wizard with ?ui=wizard`.

### Task 3: Страница мастера

**Files:**
- Create: `app/gas/Wizard.html`, `app/gas/WizardClient.html`, `app/gas/WizardStyles.html`
- Test: `app/test/wizardPage.test.mjs`

**Interfaces:**
- Consumes: `apiWizardState`, `apiWizardParseBill`, `apiReadMeters`, `apiPreviewInvoice`, `apiSaveInvoice`, `apiListInvoices`, `apiInvoiceHtml`, `apiInvoicePdf`, `apiSaveSettings` (форматы — Task 1 и `Api.js`).

- [ ] **Step 1: Тесты:** модульный скрипт `WizardClient.html` проходит `node --check` (как `client.test.mjs`); каждый `$('…')` в скрипте есть как `id="…"` в `Wizard.html`; `Wizard.html` включает `include('WizardStyles')` и `include('WizardClient')`; в `Wizard.html` три секции `id="step-1"`, `step-2`, `step-3`, у каждой блок `class="howto"`; `#past` и `#settings` — `<details>` без `open`.
- [ ] **Step 2:** `node --test test/wizardPage.test.mjs` → FAIL (нет файла).
- [ ] **Step 3:** Вёрстка и скрипт по §5 спеки. Хелперы (`call`, `fmt`, `parseNum`, `fileToBase64`, `shrinkPhoto`, `pdfItems`, `downloadBase64Pdf`, предыдущие показания/расход) копируются из `Client.html`. Состояние: `{state, step, bill, billFile, photos, skipReadings, recalcOverrides, lastPreviewOk}`. «Далее» шага 2 вызывает `apiPreviewInvoice`: ошибки → остаёмся на шаге 2; иначе шаг 3. Галочки перерасчётов и корректировка пересчитывают, оставаясь на шаге 3. Любое изменение шагов 1–2 сбрасывает предпросмотр. «Показаний нет» доступно, только если `app.bill || state.pendingMonths.length`; иначе подпись «Нечего посчитать без показаний: новой квитанции нет». После сохранения — блок «Готово», «Новый счёт» сбрасывает форму и возвращает на шаг 1 (без перезагрузки страницы). Прошлые счета грузятся при первом раскрытии блока; каждый счёт грузит HTML при первом раскрытии. Индикатор шагов: пройденные шаги кликабельны (назад), будущие — нет.
- [ ] **Step 4:** `npm test` → PASS; `git diff main --stat -- app/gas/Index.html app/gas/Client.html app/gas/Styles.html` → пусто.
- [ ] **Step 5:** Commit `feat: three-step wizard page with plain-Russian explanations; past invoices collapsed`.

### Task 4: `npm run deploy:beta`

**Files:**
- Create: `app/tools/deploy-beta.mjs`
- Modify: `app/package.json` (`"deploy:beta": "node tools/deploy-beta.mjs"`)
- Test: `app/test/deployBeta.test.mjs`

**Interfaces:**
- Produces: `betaPreflight(env, existingFiles: string[]) -> string[]` (ошибки); `betaUrl(id) -> string`.

- [ ] **Step 1: Тесты:** без `WIZARD_DEPLOYMENT_ID` → ошибка с текстом `clasp create-deployment -d "RKS мастер (бета)"`; ID не похож на `[\w-]+` → ошибка; `WIZARD_DEPLOYMENT_ID === WEBAPP_DEPLOYMENT_ID` → ошибка («совпадает с основной»); нет `gas/HistoryData.js` → ошибка с `npm run history`; нет `gas/InboxManifest.js` → ошибка с `npm run inbox`; всё есть → `[]`. `betaUrl('X') === 'https://script.google.com/macros/s/X/exec?ui=wizard'`.
- [ ] **Step 2:** `node --test test/deployBeta.test.mjs` → FAIL.
- [ ] **Step 3:** Реализовать; запуск: `writeEnvFiles()` → `betaPreflight` (ошибки → выход 1) → `clasp push -f` → `clasp update-deployment <WIZARD_DEPLOYMENT_ID> -d "<описание>"` → печать `betaUrl`. Модуль экспортирует функции и выполняет запуск только при прямом вызове (как `make-env.mjs`).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: npm run deploy:beta ships the wizard to its own deployment only`.

### Task 5: Документация

**Files:**
- Modify: `README.md` (структура файлов, раздел «Wizard (beta)», таблица `.env`, таблица npm-скриптов)

- [ ] **Step 1:** Раздел: что такое мастер; как открыть (меню «Открыть новую версию (мастер)»); первый выпуск (`clasp create-deployment -d "RKS мастер (бета)"` → ID в `.env` → `npm run history`, `npm run inbox`, `npm run deploy:beta`); `npm run deploy` и `deploy:beta` двигают каждый своё развёртывание; доступ только владельцу (открыть другим — отдельное решение); перевод на основную ссылку (§8 спеки).
- [ ] **Step 2:** `npm test` → PASS (`readmeExample.test.mjs` и др.).
- [ ] **Step 3:** Commit `docs: README — wizard beta, deploy:beta, WIZARD_DEPLOYMENT_ID`.

### Task 6: Выпуск беты и живая проверка

- [ ] **Step 1:** Сравнить код в Apps Script с `main`: `clasp pull` во временную папку (свой `.clasp.json` с `rootDir: "."`), сравнить список и содержимое файлов с `app/gas` ветки (минус новые файлы мастера и изменённые в Task 1–2). Чужой код → стоп, спросить владельца. Файлы, которые есть в Apps Script, но не в рабочей папке (`Secrets.js` и т. п.), — скопировать из `C:\dev\rks\app\gas`, чтобы `push -f` их не удалил.
- [ ] **Step 2:** `clasp create-deployment -d "RKS мастер (бета)"` → ID в `.env` ветки и в `C:\dev\rks\.env`.
- [ ] **Step 3:** `npm run history`, `npm run inbox`, `npm test`, `npm run deploy:beta -- "мастер: первая версия"`; `clasp list-deployments` — основная на прежней версии, бета на новой.
- [ ] **Step 4:** В Chrome: бета-ссылка — шаг 1 (тарифы последней квитанции; загрузить ноябрьскую ЕПД — статус «уже вошла в счёт»/«уже загружена»), шаг 2 (ввести показания вручную или «показаний нет»), шаг 3 до предпросмотра — **без сохранения**; раскрыть прошлый счёт. Основная ссылка — старая страница. Меню таблицы: новый пункт открывает бету.
- [ ] **Step 5:** Обновить память проекта; отчёт владельцу со ссылкой на бету.
