# RKS: счета арендатору — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apps Script-приложение внутри Google-таблицы: вкладки хранения с историей, страница «ЕПД + фото → проверка → PDF-счёт арендатору», помесячный отчёт доли арендатора.

**Architecture:** Чистая логика (разбор ЕПД, расчёт, раскладка по месяцам, маппинг строк, вью-модель счёта, пост-обработка ответа ИИ) — в `app/gas/*.js` без обращений к сервисам Google; тестируется в Node (`node:test`) через vm-контекст, повторяющий глобальную область Apps Script. Тонкие адаптеры (SpreadsheetApp, DriveApp, UrlFetchApp, HtmlService) и клиентская страница (pdf.js в браузере, `google.script.run`) проверяются выкладкой через `clasp` и сквозной проверкой.

**Tech Stack:** Google Apps Script (V8), clasp 3.4.1, HtmlService, pdf.js 4.10.38 (pdfjs-dist в Node / jsDelivr в браузере), Gemini API (generateContent, JSON-схема), Node 24 (`node:test`, `node:vm`).

**Spec:** `docs/superpowers/specs/2026-11-30-rks-tenant-billing-design.md`

## Global Constraints

- Таблица: `<SPREADSHEET_ID>`; вкладка «[Archive] RKS Meters» (до 2026-12-01 «RKS Meters») не изменяется.
- Вкладки: `Показания`, `ЕПД`, `Счета`, `Начисления`, `Отчёт`; заголовки — ровно как в Task 5 (`Rows.js`).
- В `app/gas/*.js` верхний уровень содержит только `function` и `var` с литералами; никаких вызовов других файлов при загрузке, никаких `import/export` (Apps Script склеивает файлы в одну глобальную область, Node-тесты грузят их так же).
- Деньги: каждая строка счёта `round2` (half-up до 0,01), итог — сумма строк. Расход: вода 3 знака, электричество 2 знака.
- `FIRST_BILLABLE_MONTH = '2026-11'`: ЕПД раньше этого месяца никогда не попадают в новый счёт.
- Перерасчёты включаются по умолчанию для категорий `tenant-bill` и `odn`; остальные выключены, переключаются на шаге проверки.
- Месяцы хранятся текстом `ГГГГ-ММ` (формат ячеек `@`), ID счетов — текстом `ГГГГ-ММ-ДД`; даты — ячейки Date с форматом `dd.mm.yyyy`; часовой пояс `Europe/Moscow`.
- Веб-приложение: `executeAs: USER_DEPLOYING`, `access: MYSELF`. Тексты интерфейса и счёта — на русском.
- Ключ Gemini: только Script Properties (`GEMINI_API_KEY`, `MODEL_NAME`, `INVOICE_FOOTER`, `DRIVE_FOLDER_ID`); не логировать, не писать в таблицу; `gas/Secrets.js`, `gas/HistoryData.js`, `inbox/`, `outbox/`, `.env` — вне git.
- pdf.js одной версии 4.10.38 в Node-тестах и в браузере.

## Review Focus

1. **Фото не того счётчика / дубль / пятое фото** → список проблем («Счётчик ХВС распознан на 2 фото», «Не найден счётчик: ГВС»), сохранение заблокировано, пока все 4 значения не заданы. Тест — Task 7 (`postprocessMeterResults`).
2. **Показание меньше прошлого** (ошибка распознавания или ввода) → ошибка с названием счётчика и обоими значениями, сохранение заблокировано. Тест — Task 3 (`validateReadings`).
3. **Повторная загрузка той же ЕПД или ЕПД старше 2026-11** → строки не дублируются, суммы не выставляются, статус виден. Тесты — Task 3 (`pendingBills`) и Task 9 (`buildSaveRecords`).
4. **ЕПД с незнакомой услугой или другим набором колонок** → незнакомая услуга идёт в `Прочее/other` с предупреждением; неверное число чисел в строке → явная ошибка, а не тихий ноль. Тесты — Task 2 (синтетические фрагменты).
5. **Двойное нажатие «Сохранить» / повтор запроса** → второй вызов отклоняется «Счёт <ID> уже сохранён». Тест — Task 9 (`assertNewInvoiceId`).

---

## Карта файлов

```
.gitignore
app/package.json
app/.clasp.json                (создаёт clasp, rootDir: gas)
app/gas/appsscript.json
app/gas/Config.js              константы
app/gas/Util.js                числа, деньги, месяцы, форматирование
app/gas/Classify.js            услуга ЕПД → статья + категория
app/gas/BillParser.js          текстовые фрагменты pdf.js → Bill
app/gas/Readings.js            расход, проверки показаний, типичный расход
app/gas/Invoice.js             расчёт счёта
app/gas/Attribution.js         счёт → строки «Начислений» по месяцам
app/gas/Rows.js                заголовки вкладок и маппинг модель ↔ строка
app/gas/ReportModel.js         группы отчёта, формулы, monthlySummary
app/gas/InvoiceView.js         вью-модель счёта (строки для HTML/PDF)
app/gas/MeterAi.js             промпт, схема, запрос Gemini, пост-обработка
app/gas/Repo.js                SpreadsheetApp: вкладки, чтение состояния, запись
app/gas/Report.js              SpreadsheetApp: построение «Отчёта», диаграммы, самопроверка
app/gas/Store.js               DriveApp: архив файлов счёта
app/gas/Gemini.js              UrlFetchApp → Gemini
app/gas/Pdf.js                 HtmlService → PDF
app/gas/Settings.js            Script Properties + одноразовый перенос ключа
app/gas/History.js             импорт истории
app/gas/Api.js                 doGet, include, api* для google.script.run
app/gas/Menu.js                onOpen
app/gas/Index.html Client.html Styles.html InvoiceTemplate.html
app/gas/HistoryData.js         (генерируется, вне git)
app/gas/Secrets.js             (генерируется, вне git, удаляется после переноса)
app/tools/pdf-items.mjs        PDF → фрагменты (pdfjs-dist)
app/tools/build-history.mjs    data/history-source.json + ЕПД → gas/HistoryData.js
app/tools/gemini-eval.mjs      точность моделей на размеченных фото
app/tools/make-secrets.mjs     .env → gas/Secrets.js
app/data/history-source.json   курированная история
app/test/gas-context.mjs       загрузчик gas/*.js в vm
app/test/fixtures/bills-expected.json
app/test/fixtures/photo-labels.json
app/test/*.test.mjs
```

## Общие типы данных (используются всеми задачами)

```js
// Фрагмент текста pdf.js (y — от верхнего края страницы, pt)
Item = { str, x, y, w }
// Строка услуги ЕПД
BillLine = { section, service, article, category, volume, unit, tariff, charged, recalc, debt, paid, total }
// section: 'жилищные' | 'коммунальные' | 'иные' | 'страхование'
// category: 'tenant-meter' | 'tenant-bill' | 'odn' | 'owner' | 'insurance' | 'other'
Bill = { month:'ГГГГ-ММ', columns:[...'charged'|'recalc'|'debt'|'paid'|'total'], lines:BillLine[],
         recalcDetails:[{service, reason, amount}], penalty:[{service, coefficient, amount}],
         peni:{charged, debtStart}, totals:{charged, recalc, debt, paid, total},
         meters:[{service, number, prev, curr, volume}], checks:[{ok, code, message}] }
Reading = { date:'ГГГГ-ММ-ДД', month:'ГГГГ-ММ', cold, hot, day, night, source, photos, comment }
MeterKey = 'cold' | 'hot' | 'sewage' | 'day' | 'night'
Invoice = { id, date, period:{from, to, fromMonth, toMonth}|null, readingsMonth|null, tariffMonth,
            meterLines:[{key, article, prev, curr, consumption, unit, tariff, amount}],
            billLines:[{month, article, amount}],                  // 'Отопление' | 'ГВС (энергия)'
            recalcLines:[{key:'ГГГГ-ММ|УСЛУГА', month, service, reason, amount, included}],
            adjustment:{description, amount}|null, billMonths:[...], total, warnings:[...] }
InvoiceSummary = { id, date, from, to, meter:{cold|hot|day|night:{prev,curr,consumption,tariff,amount}, sewage:{consumption,tariff,amount}},
                   heating, gvsEnergy, recalcs, penalty, adjustment, total, billMonths:[...] }
ChargeLine = { invoiceId, month, article, volume, unit, tariff, amount, note }
```

Статьи (точные строки): `ХВС`, `ГВС (носитель)`, `Водоотведение`, `Электричество день`, `Электричество ночь`, `Отопление`, `ГВС (энергия)`, `ОДН`, `Капремонт`, `Содержание`, `ТКО`, `ВДГО`, `Страхование`, `Штраф за поверку`, `Пени`, `Прочее`, `Перерасчёты`, `Корректировка`.

---

### Task 1: Репозиторий, проект Apps Script и две ранние пробы

**Files:**
- Create: `.gitignore`, `app/package.json`, `app/gas/appsscript.json`, `app/gas/Spike.js`, `app/gas/SpikePage.html`
- Create (clasp): `app/.clasp.json`

**Interfaces:**
- Produces: развёрнутое веб-приложение (URL), `app/.clasp.json` со `scriptId`; вывод проб — какой способ загрузки worker pdf.js и какой рендер PDF использовать в Task 8–9.

- [ ] **Step 1: git и игнор-лист.** В `C:\dev\rks`: `git init`, `git checkout -b rks-billing`. `.gitignore`:
```
inbox/
outbox/
.env
.idea/
app/node_modules/
app/gas/HistoryData.js
app/gas/Secrets.js
```
- [ ] **Step 2: `app/package.json`** — `{"name":"rks-billing","private":true,"type":"module","scripts":{"test":"node --test test/","push":"clasp push -f","history":"node tools/build-history.mjs","secrets":"node tools/make-secrets.mjs","eval":"node tools/gemini-eval.mjs"},"devDependencies":{"pdfjs-dist":"4.10.38"}}`; `npm install` в `app/`.
- [ ] **Step 3: Создать привязанный проект.** В `app/`: `clasp create-script --parentId <SPREADSHEET_ID> --title "RKS" --rootDir gas`. Ожидается `.clasp.json` со `scriptId`. Если ошибка «Apps Script API not enabled» — попросить владельца включить переключатель на script.google.com/home/usersettings; если «permission denied» — аккаунт clasp не владеет таблицей, остановиться и спросить.
- [ ] **Step 4: `gas/appsscript.json`:**
```json
{"timeZone":"Europe/Moscow","runtimeVersion":"V8","exceptionLogging":"STACKDRIVER",
 "oauthScopes":["https://www.googleapis.com/auth/spreadsheets","https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/script.external_request","https://www.googleapis.com/auth/script.container.ui"],
 "webapp":{"executeAs":"USER_DEPLOYING","access":"MYSELF"}}
```
- [ ] **Step 5: `Spike.js`:** `doGet()` → `HtmlService.createHtmlOutputFromFile('SpikePage')`; `spikeItems(items) → {count, title}` (title = первый `str`, содержащий `УСЛУГИ ЗА`); `spikePdf() → base64` из HTML со строкой «Счёт за коммунальные услуги — Отопление 1 267,34 ₽» и таблицей 2×3, через `Utilities.newBlob(html,'text/html','t.html').getAs('application/pdf')`.
- [ ] **Step 6: `SpikePage.html`:** `<input type=file accept=".pdf">` → `<script type="module">` импорт `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs`, `GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'`; фрагменты `{str, x: t[4], y: viewport.height - t[5], w: width}` непустых `str` → `google.script.run.withSuccessHandler(show).spikeItems(items)`; кнопка «PDF» → `spikePdf` → скачать через `a[download]` с data-URL.
- [ ] **Step 7: Выложить и развернуть:** `clasp push -f`, `clasp create-deployment --description spike` → URL `https://script.google.com/macros/s/<deploymentId>/exec`.
- [ ] **Step 8: Проверить (владелец открывает URL, подтверждает разрешения; либо через Chrome с его разрешения).** Загрузить `inbox/bills/ЕПД Мск_long.pdf`. Ожидается: `count ≥ 300`, `title` содержит `ЗА НОЯБРЬ 2026г.`; скачанный PDF показывает кириллицу и таблицу. Если worker не создаётся — заменить `workerSrc` на blob-URL скачанного текста worker’а и повторить; если PDF без кириллицы — зафиксировать в плане: Task 8 рендерит через шаблон Google Docs (`DocumentApp` → `getAs('application/pdf')` → документ в корзину).
- [ ] **Step 9: Commit:** `git add .gitignore app/package.json app/package-lock.json app/.clasp.json app/gas docs && git commit -m "chore: apps script project and spikes"`

---

### Task 2: Тестовый каркас, утилиты, классификация, разбор ЕПД

**Files:**
- Create: `app/test/gas-context.mjs`, `app/tools/pdf-items.mjs`, `app/gas/Config.js`, `app/gas/Util.js`, `app/gas/Classify.js`, `app/gas/BillParser.js`, `app/test/fixtures/bills-expected.json`
- Test: `app/test/util.test.mjs`, `app/test/classify.test.mjs`, `app/test/billParser.test.mjs`

**Interfaces:**
- Produces: `loadGas(): vm.Context` (все `gas/*.js` по алфавиту, кроме `Spike.js`); `pdfToItems(path): Promise<Item[]>` (первая страница); `round2(x)`, `roundTo(x, d)`, `parseRuNumber(s): number|NaN`, `formatMoney(x): string`, `formatQty(x, d): string`, `formatDateRu(iso)`, `monthOf(iso)`, `addMonths(month, n)`, `monthDiff(a, b)`, `monthNameRu(month)` (`'2026-11'` → `'ноябрь 2026'`); `classifyService(name): {article, category}`; `parseBill(items: Item[]): Bill` (бросает `Error` с `code`).
- Config: `SPREADSHEET_ID`, `TAB`, `METERS` (serial/label/unit/decimals для cold/hot/day/night), `FIRST_BILLABLE_MONTH`, `RECALC_DEFAULT_CATEGORIES = ['tenant-bill','odn']`, `CATEGORY_LABEL` (`tenant-meter`→`арендатор-счётчик`, `tenant-bill`→`арендатор-из-ЕПД`, `odn`→`ОДН`, `owner`→`собственник`, `insurance`→`страхование`, `other`→`прочее`, `penalty`→`штраф`, `peni`→`пени`), `DEFAULT_MODEL` (временно `'gemini-3.5-flash'`, уточняется в Task 7).

- [ ] **Step 1: `gas-context.mjs`:** `loadGas()` создаёт `vm.createContext({console})`, читает `gas/*.js` (сортировка по имени, без `Spike.js`, `Secrets.js`), `vm.runInContext` каждый; возвращает контекст (функции и `var` доступны как свойства).
- [ ] **Step 2: `pdf-items.mjs`:** `pdfToItems(path)` через `pdfjs-dist/legacy/build/pdf.mjs` (`disableFontFace:true`), фрагменты как в Task 1 Step 6, `x,y,w` округлены до 0,1.
- [ ] **Step 3: Падающие тесты утилит** (`util.test.mjs`):
```js
assert.equal(g.round2(1813.68573), 1813.69); assert.equal(g.round2(0.125), 0.13); assert.equal(g.round2(-2.775), -2.78);
assert.equal(g.parseRuNumber('1 962,40'), 1962.4); assert.equal(g.parseRuNumber('0.082716'), 0.082716);
assert.equal(g.parseRuNumber('289,303'), 289.303); assert.equal(g.parseRuNumber('-0,96'), -0.96); assert.ok(isNaN(g.parseRuNumber('куб. м.')));
assert.equal(g.formatMoney(5239.82), '5\u00A0239,82'); assert.equal(g.formatQty(9.197, 3), '9,197');
assert.equal(g.monthOf('2026-12-20'), '2026-12'); assert.equal(g.addMonths('2026-11', 2), '2027-01'); assert.equal(g.monthDiff('2026-08', '2026-11'), 3);
assert.equal(g.monthNameRu('2026-11'), 'ноябрь 2026'); assert.equal(g.formatDateRu('2026-11-20'), '20.11.2026');
```
- [ ] **Step 4: Падающие тесты классификации** (`classify.test.mjs`): `'ХОЛОДНОЕ В/С ОДН'`→`{ОДН, odn}`; `'ХОЛОДНОЕ В/С'`→`{ХВС, tenant-meter}`; `'ГОРЯЧЕЕ В/С (НОСИТЕЛЬ)'`→`{ГВС (носитель), tenant-meter}`; `'ГОРЯЧЕЕ В/С (ЭНЕРГИЯ)'`→`{ГВС (энергия), tenant-bill}`; `'ВОДООТВЕДЕНИЕ'`→`{Водоотведение, tenant-meter}`; `'ЭЛЕКТРИЧЕСТВО ДЕНЬ ДВУХТАРИФНЫЙ ПУ (Д1)'`→`{Электричество день, tenant-meter}`; `'ЭЛЕКТРОСНАБЖЕНИЕ НОЧЬ ОДН'`→`{ОДН, odn}`; `'ОТОПЛЕНИЕ'`→`{Отопление, tenant-bill}`; `'ВЗНОС НА КАПИТАЛЬНЫЙ РЕМОНТ'`→`{Капремонт, owner}`; `'СОДЕРЖАНИЕ ЖИЛОГО ПОМЕЩЕНИЯ'`→`{Содержание, owner}`; `'ОБРАЩЕНИЕ С ТКО'`→`{ТКО, owner}`; `'ТО ГАЗОВОГО ОБОРУДОВАНИЯ'`→`{ВДГО, owner}`; `'ДОБРОВОЛЬНОЕ СТРАХОВАНИЕ'`→`{Страхование, insurance}`; `'ДОМОФОН'`→`{Прочее, other}`. Правило «оканчивается на ОДН» проверяется первым; имя нормализуется (верхний регистр, одиночные пробелы).
- [ ] **Step 5: Фикстура `bills-expected.json`** (эталоны из прототипа, сверены со старой таблицей):
```json
[
{"file":"ЕПД Мск_long (12).pdf","month":"2025-11","t":[54.6,54.6,39.92,8.11,3.49],"heating":679.76,"gvsEnergy":410.46,"recalcs":[],"penalty":118.21,"charged":6001.30,"recalc":0,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (11).pdf","month":"2025-12","t":[54.6,54.6,39.92,8.11,3.49],"heating":737.29,"gvsEnergy":364.64,"recalcs":[],"penalty":472.84,"charged":5869.10,"recalc":0,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (10).pdf","month":"2026-01","t":[55.51,55.51,40.59,8.24,3.54],"heating":928.05,"gvsEnergy":482.90,"recalcs":[["ГОРЯЧЕЕ В/С (ЭНЕРГИЯ)",118.26],["ОТОПЛЕНИЕ",190.76],["ЭЛЕКТРОСНАБЖЕНИЕ ДЕНЬ ОДН",-2.77],["ЭЛЕКТРОСНАБЖЕНИЕ НОЧЬ ОДН",-0.28]],"penalty":480.72,"charged":6213.90,"recalc":305.97,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (9).pdf","month":"2026-02","t":[55.51,55.51,40.59,8.24,3.54],"heating":1124.58,"gvsEnergy":418.94,"recalcs":[["ГОРЯЧЕЕ В/С (ЭНЕРГИЯ)",25.86],["ОТОПЛЕНИЕ",499.94],["ЭЛЕКТРОСНАБЖЕНИЕ ДЕНЬ ОДН",-0.96],["ЭЛЕКТРОСНАБЖЕНИЕ НОЧЬ ОДН",-0.27]],"penalty":480.72,"charged":6674.33,"recalc":524.57,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (8).pdf","month":"2026-03","t":[55.51,55.51,40.59,8.24,3.54],"heating":683.45,"gvsEnergy":457.04,"recalcs":[],"penalty":480.72,"charged":6086.02,"recalc":0,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (7).pdf","month":"2026-04","t":[55.51,55.51,40.59,8.24,3.54],"heating":439.68,"gvsEnergy":457.04,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ОТОПЛЕНИЕ",369.91],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":480.72,"charged":5902.47,"recalc":426.61,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (6).pdf","month":"2026-05","t":[55.51,55.51,40.59,8.24,3.54],"heating":147.69,"gvsEnergy":318.73,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ГОРЯЧЕЕ В/С (ЭНЕРГИЯ)",75.29],["ОТОПЛЕНИЕ",72.43],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":480.72,"charged":5415.41,"recalc":204.42,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (5).pdf","month":"2026-06","t":[55.51,55.51,40.59,8.24,3.54],"heating":0,"gvsEnergy":657.75,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":480.72,"charged":5570.92,"recalc":56.70,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (4).pdf","month":"2026-07","t":[55.51,55.51,40.59,8.24,3.54],"heating":0,"gvsEnergy":657.75,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":480.72,"charged":6182.40,"recalc":56.70,"lines":16,"peni":0},
{"file":"ЕПД Мск_long (3).pdf","month":"2026-08","t":[55.51,55.51,40.59,8.24,3.54],"heating":0,"gvsEnergy":820.92,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ГОРЯЧЕЕ В/С (ЭНЕРГИЯ)",-35.26],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":480.72,"charged":6418.41,"recalc":21.44,"lines":15,"peni":5.76},
{"file":"ЕПД Мск_long (2).pdf","month":"2026-09","t":[55.51,55.51,40.59,8.24,3.54],"heating":0,"gvsEnergy":588.06,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":480.72,"charged":5578.91,"recalc":56.70,"lines":15,"peni":0},
{"file":"ЕПД Мск_long (1).pdf","month":"2026-10","t":[65.21,65.21,48.10,9.63,4.33],"heating":517.39,"gvsEnergy":671.72,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":564.72,"charged":6476.38,"recalc":56.70,"lines":16,"peni":0},
{"file":"ЕПД Мск_long.pdf","month":"2026-11","t":[65.21,65.21,48.10,9.63,4.33],"heating":1267.34,"gvsEnergy":1001.04,"recalcs":[["ВОДООТВЕДЕНИЕ ОДН",22.48],["ХОЛОДНОЕ В/С ОДН",34.22]],"penalty":564.72,"charged":9150.52,"recalc":56.70,"lines":16,"peni":0}
]
```
`t` = тарифы ХВС, ГВС (носитель), Водоотведение, Электричество день, Электричество ночь; `lines` — строки услуг без страхования.
- [ ] **Step 6: Падающие тесты разбора** (`billParser.test.mjs`): для каждой записи фикстуры — `parseBill(await pdfToItems('../inbox/bills/'+file))` даёт: `month`; тариф каждой из 5 статей; `charged` строки `Отопление` (0, если строки нет) и `ГВС (энергия)`; `recalcDetails` = `recalcs` (услуга, сумма); `penalty[0].amount`; `totals.charged`; `totals.recalc` (0 без колонки); число строк категории ≠ `insurance` = `lines`; `peni.charged`; все `checks` с `ok === true`. Синтетика: (а) строка с услугой `ДОМОФОН` → категория `other`, чек `unknown-service` с `ok:false`; (б) строка данных с одним лишним числом → `throws` с `code === 'bad-row'`; (в) нет заголовка `УСЛУГИ ЗА` → `code === 'no-month'`.
- [ ] **Step 7: Запустить** `npm test` в `app/` — ожидается FAIL (функции не определены).
- [ ] **Step 8: Реализовать `Util.js`, `Classify.js`, `Config.js`.**
- [ ] **Step 9: Реализовать `parseBill(items)` в `BillParser.js`.** Алгоритм (выведен на 13 файлах):
  1. Строки: сортировка по `y`, затем `x`; фрагмент присоединяется к текущей строке, если `|y − line.y| < 3`.
  2. Месяц: строка с `/УСЛУГИ ЗА ([А-ЯЁ]+) (\d{4})/i` → `ГГГГ-ММ`; иначе `code:'no-month'`.
  3. Колонки: в 30 pt под заголовком найти фрагменты, начинающиеся на `Начислено`, `Перерасчеты`, `Задолженность`, `Оплачено`, `ИТОГО` → `columns` в порядке `x` (`charged, recalc, debt, paid, total`); без `Начислено`/`ИТОГО` → `code:'no-header'`.
  4. Область таблицы: от `y` заголовка + 14 до строки `Оплата, не учтенная`. Строки `Начисления за …` задают раздел (`жилищные`/`коммунальные`/`иные`). `Всего за … без учета` → `totals` (числа по `columns`); `с учетом`, `Итого к оплате` — пропуск. `Начислено пени …` → `peni.charged` (последнее число); `Сумма задолженности по пени …` → `peni.debtStart`.
  5. Строка данных — ≥ 3 числовых фрагмента с `x ≥ 160`; фрагмент имени — нечисловой с `x < 60`. Каждая строка только из имени прикрепляется к ближайшей по `|Δy|` строке данных (≤ 6 pt, иначе `code:'orphan-name'`); имя = части по `y`, затем `x`, через пробел. `ДОБРОВОЛЬНОЕ СТРАХОВАНИЕ` → раздел `страхование`.
  6. Токены строки данных при `x ≥ 160`: первое число — объём, нечисловой — единица, далее тариф и деньги; чисел должно быть `2 + columns.length`, иначе `code:'bad-row'` с текстом строки.
  7. `Сведения о перерасчетах` (до `Справочная информация`): строки с числом в конце → `{service: первый фрагмент, reason: средние, amount: последнее}`; заголовки таблицы пропускаются.
  8. `Сведения о применении повышающих коэффициентов` (до следующего «Сведения…»/«Справочная»/«ЕДИНЫЙ»): строки с ≥ 2 числами → `{service, coefficient: первое, amount: последнее}`.
  9. `Справочная информация`: строки с фрагментом `ИПУ` и ≥ 4 числами → `meters` (best-effort).
  10. `checks`: `sum-charged` (Σ charged без страхования ≈ totals.charged ±0,02), `sum-recalc`, `tariffs` (5 статей `tenant-meter` с тарифом > 0), `vol-x-tariff` (|объём×тариф − начислено| ≤ 0,05 для них), `unknown-service` (по одному на `other`).
- [ ] **Step 10: Запустить** `npm test` — ожидается PASS всех 13 файлов и синтетики.
- [ ] **Step 11: Commit:** `git add app && git commit -m "feat: EPD parser with tests on 13 real bills"`

---

### Task 3: Проверка показаний и расчёт счёта

**Files:**
- Create: `app/gas/Readings.js`, `app/gas/Invoice.js`
- Test: `app/test/readings.test.mjs`, `app/test/invoice.test.mjs`

**Interfaces:**
- Consumes: `round2`, `roundTo`, `monthOf`, `monthDiff`, `FIRST_BILLABLE_MONTH`, `RECALC_DEFAULT_CATEGORIES`, `Bill`, `Reading`.
- Produces: `consumptionOf(prev, curr): {cold, hot, sewage, day, night}`; `typicalMonthly(readings: Reading[]): {cold, hot, day, night}` (медиана расхода в месяц по соседним комплектам); `validateReadings(prev, curr, typical): {errors: string[], warnings: string[]}`; `latestBill(bills): Bill`; `pendingBills(bills, invoicedMonths): Bill[]`; `computeInvoice(state, input): Invoice`, где `state = {bills, invoicedMonths, lastReadings}`, `input = {date, readings|null, recalcOverrides: {[key]: boolean}, adjustment|null}`.

Тестовые данные (общие): `last = {date:'2026-11-20', month:'2026-11', cold:289.303, hot:95.028, day:4983.49, night:1923.67}`; `dec = {date:'2026-12-20', month:'2026-12', cold:298.5, hot:99.5, day:5100.00, night:1980.00}`; `nov = parseBill(items ЕПД 2026-11)`, `oct = parseBill(items ЕПД 2026-10)`; `invoiced = ['2025-11', …, '2026-10']`.

- [ ] **Step 1: Падающие тесты показаний:** `consumptionOf(last, dec)` → `{cold:9.197, hot:4.472, sewage:13.669, day:116.51, night:56.33}`; `validateReadings(last, {...dec, cold:289.0}, typ)` → `errors` содержит `'ХВС: 289,000 меньше прошлого 289,303'`; дата `2026-11-20` → ошибка `'Дата показаний не позже прошлых (20.11.2026)'`; пустое `night` → `'Не указано: Электричество ночь (T2)'`; `typ={cold:9,hot:4.5,day:120,night:55}` и `dec.cold=320` → `warnings` содержит `'ХВС: расход 30,697 — больше обычного (≈9,000 в месяц)'` (порог: > 2 × типичный × число месяцев).
- [ ] **Step 2: Падающие тесты счёта:**
  - Декабрь (`state={bills:[oct,nov], invoicedMonths:invoiced, lastReadings:last}`, `input={date:'2026-12-21', readings:dec}`): `meterLines` суммы `599.74, 291.62, 657.48, 1121.99, 243.91`; `billLines` = `[{2026-11, Отопление, 1267.34}, {2026-11, ГВС (энергия), 1001.04}]`; `recalcLines` два, оба `included:true` (ОДН); `total === 5239.82`; `id === '2026-12-20'`; `tariffMonth === '2026-11'`; `billMonths` = `['2026-11']`.
  - Только ЕПД (`readings:null`): `meterLines` пуст, `total === 2325.08`, `id === '2026-12-21'`.
  - Перерасчёт выключен (`recalcOverrides:{'2026-11|ХОЛОДНОЕ В/С ОДН': false}`) → `total === 5205.60`.
  - Корректировка `{description:'Перенос', amount:-100}` → `total === 5139.82`.
  - `pendingBills([oct, nov], invoiced)` → только ноябрь; `pendingBills([oct], [])` → `[]` (раньше `FIRST_BILLABLE_MONTH`).
  - Нет показаний и нет невыставленных ЕПД → `throws` `'Нечего выставлять: нет новых показаний и невыставленных ЕПД'`.
  - Нет ни одной ЕПД → `throws` `'Нет ЕПД для тарифов'`.
  - Синтетическая ЕПД `2026-12` с перерасчётом по `ХОЛОДНОЕ В/С` (категория `tenant-meter`) → строка с `included:false`.
- [ ] **Step 3: Запустить** — FAIL.
- [ ] **Step 4: Реализовать `Readings.js`** (расход округляется: вода 3, электричество 2 знака).
- [ ] **Step 5: Реализовать `Invoice.js`.** Тарифы — из `latestBill` (статьи `ХВС`, `ГВС (носитель)`, `Водоотведение`, `Электричество день`, `Электричество ночь`); суммы строк `round2(consumption × tariff)`. Невыставленные ЕПД по возрастанию месяца: `Отопление`/`ГВС (энергия)` с `charged > 0` → `billLines`; строки с `recalc ≠ 0` (кроме `insurance`) → `recalcLines` с `reason` из `recalcDetails` по услуге, `included` по `RECALC_DEFAULT_CATEGORIES`, переопределяется `recalcOverrides[key]`. `period` из `lastReadings` и `readings`; `warnings`: `'Показания за N мес.'`, если `monthDiff > 1`; `'Новой ЕПД нет — тарифы из ЕПД за <месяц>'`, если невыставленных ЕПД нет.
- [ ] **Step 6: Запустить** — PASS.
- [ ] **Step 7: Commit:** `git add app && git commit -m "feat: readings validation and invoice calculation"`

---

### Task 4: Раскладка счёта по месяцам

**Files:**
- Create: `app/gas/Attribution.js`
- Test: `app/test/attribution.test.mjs`

**Interfaces:**
- Consumes: `Invoice`, `Reading`, `round2`, `roundTo`, `addMonths`.
- Produces: `splitMonths(fromMonth, toMonth): string[]` (если `toMonth ≤ fromMonth` → `[toMonth]`, иначе `fromMonth+1 … toMonth`); `chainCharges(invoiceId, chain: Reading[], tariffs: {cold,hot,sewage,day,night}, round: boolean): ChargeLine[]`; `invoiceCharges(invoice): ChargeLine[]`.

Правила: для каждой пары соседних комплектов в `chain` расход × тариф делится поровну между `splitMonths(prev.month, next.month)`; при `round=true` каждая доля `round2`, а последняя забирает остаток, чтобы сумма по статье совпала с `round2(Δ × тариф)`; при `round=false` (история) — без округления. `invoiceCharges`: строки по счётчикам — `chainCharges(id, [от, до], tariffs, true)` с суммами строк счёта; `billLines` → месяц ЕПД; включённые перерасчёты → статья `Перерасчёты`, месяц ЕПД, примечание = услуга; корректировка → статья `Корректировка`, месяц `readingsMonth` или `monthOf(date)`.

- [ ] **Step 1: Падающие тесты:** `splitMonths('2026-11','2026-12')` → `['2026-12']`; `('2025-06','2025-08')` → `['2025-07','2025-08']`; `('2025-06','2025-06')` → `['2025-06']`. Для декабрьского счёта из Task 3: 9 строк (5 счётчиков в `2026-12`, 2 из ЕПД и 2 перерасчёта в `2026-11`), сумма 5239.82. Цепочка `[2026-05-21, 2026-06-20, 2026-07-20, 2026-08-19]` (значения из `history-source.json`, Task 5) с тарифами `55.51/55.51/40.59/8.24/3.54`, `round=false` → `ХВС` в `2026-06` ≈ 580.25 (±0,005), сумма всех строк ≈ 8202.784. Счёт за 2 месяца без промежуточных показаний (`from` 2026-10-20, `to` 2026-12-20, ХВС 10,000 м³ × 65,21 = 652,10) → `2026-11`: 326.05, `2026-12`: 326.05.
- [ ] **Step 2: Запустить** — FAIL.
- [ ] **Step 3: Реализовать `Attribution.js`.**
- [ ] **Step 4: Запустить** — PASS.
- [ ] **Step 5: Commit:** `git add app && git commit -m "feat: monthly attribution of invoice charges"`

---

### Task 5: Маппинг строк вкладок и сборка исторических данных

**Files:**
- Create: `app/gas/Rows.js`, `app/gas/ReportModel.js`, `app/data/history-source.json`, `app/tools/build-history.mjs`
- Test: `app/test/rows.test.mjs`, `app/test/history.test.mjs`

**Interfaces:**
- Consumes: `parseBill`, `pdfToItems`, `chainCharges`, `CATEGORY_LABEL`.
- Produces (`Rows.js`): `READINGS_HEADERS`, `BILLS_HEADERS`, `INVOICES_HEADERS`, `CHARGES_HEADERS`; `readingToRow(r)`, `rowToReading(row)`; `billToRows(bill, fileRef)`, `rowsToBills(rows): Bill[]` (строки, детали перерасчётов, штраф, пени — достаточно для `computeInvoice`); `invoiceToRow(inv: Invoice|InvoiceSummary, extra: {rent, breakdown, comment, pdf})`, `rowToInvoiceSummary(row): InvoiceSummary`; `chargeToRow(c)`, `rowToCharge(row)`. В строках — ISO-строки; конвертация в Date — в `Repo.js`.
- Produces (`ReportModel.js`): `REPORT_GROUPS`, `monthlySummary(billRows, chargeRows): {[month]: {bill, tenant}}`.
- Produces (`build-history.mjs`): `gas/HistoryData.js` с `var HISTORY_DATA = {readings: [[…]], bills: [[…]], invoices: [[…]], charges: [[…]]};`.

Заголовки (точно):
- `READINGS_HEADERS = ['Дата','Расчётный месяц','ХВС, м³','ГВС, м³','Эл. день T1, кВт·ч','Эл. ночь T2, кВт·ч','Источник','Фото','Комментарий']`
- `BILLS_HEADERS = ['Месяц','Раздел','Услуга','Статья','Категория','Объём','Ед.','Тариф','Начислено','Перерасчёт','Долг на начало','Оплачено','Итого','Основание перерасчёта','Файл']`; строка штрафа: `[месяц,'прочее','<услуга> — повышающий коэффициент <коэф>','Штраф за поверку','штраф','','','',сумма,0,'','','','',файл]`; строка пени (если `peni.charged ≠ 0`): `[месяц,'прочее','Пени','Пени','пени','','','',peni.charged,0,'','','','',файл]`.
- `INVOICES_HEADERS = ['ID','Дата счёта','Показания с','Показания по','ХВС пред','ХВС тек','ХВС расход, м³','ХВС тариф','ХВС сумма','ГВС пред','ГВС тек','ГВС расход, м³','ГВС тариф','ГВС сумма','Водоотв. расход, м³','Водоотв. тариф','Водоотв. сумма','Эл. день пред','Эл. день тек','Эл. день расход, кВт·ч','Эл. день тариф','Эл. день сумма','Эл. ночь пред','Эл. ночь тек','Эл. ночь расход, кВт·ч','Эл. ночь тариф','Эл. ночь сумма','Отопление','ГВС-энергия','Перерасчёты','Штраф за поверку','Корректировка','Итого ЖКУ','Аренда','Итого','ЕПД (месяцы)','Расшифровка','Комментарий','PDF']` (`ЕПД (месяцы)` — через `, `).
- `CHARGES_HEADERS = ['Счёт','Месяц','Статья','Объём','Ед.','Тариф','Сумма','Примечание']`

`REPORT_GROUPS` (точно):
```js
[{title:'Электричество', articles:['Электричество день','Электричество ночь']},
 {title:'Вода', articles:['ХВС','ГВС (носитель)','Водоотведение']},
 {title:'ГВС (энергия)', articles:['ГВС (энергия)']},
 {title:'Отопление', articles:['Отопление']},
 {title:'ОДН', articles:['ОДН']},
 {title:'Перерасчёты', articles:['Перерасчёты']},
 {title:'Штраф за поверку', articles:['Штраф за поверку']},
 {title:'Жилищные и прочие', articles:['Капремонт','Содержание','ТКО','ВДГО','Пени','Прочее','Корректировка']}]
```
`monthlySummary`: «по ЕПД» за месяц = Σ `Начислено` строк ЕПД со статьёй из групп + Σ `Перерасчёт` строк ЕПД с категорией ≠ `страхование`; «арендатор» = Σ `Сумма` «Начислений» со статьёй из групп.

- [ ] **Step 1: `data/history-source.json`** (решения по истории; суммы проверены — все 12 совпадают со старой таблицей):
```json
{"readings":[
 {"date":"2025-06-05","month":"2025-06","cold":135.576,"hot":23.051,"day":2906.27,"night":980.41,"source":"таблица","comment":""},
 {"date":"2025-06-15","month":"2025-06","cold":149.515,"hot":26.298,"day":3076.5,"night":1027.01,"source":"таблица","comment":""},
 {"date":"2025-08-18","month":"2025-08","cold":165.357,"hot":29.873,"day":3356.39,"night":1105.47,"source":"таблица, фото","comment":"фото 5357170978578366417–420"},
 {"date":"2025-09-18","month":"2025-09","cold":172.053,"hot":34.299,"day":3457.65,"night":1163.79,"source":"таблица, фото","comment":"фото 5449423332748428253–256"},
 {"date":"2025-10-19","month":"2025-10","cold":180.703,"hot":40.681,"day":3575.04,"night":1222.61,"source":"таблица, фото","comment":"фото 5256164995731492076–079"},
 {"date":"2025-11-21","month":"2025-11","cold":188.707,"hot":44.74,"day":3662.08,"night":1281.64,"source":"таблица, фото","comment":"фото 5348481495238119123–156"},
 {"date":"2026-01-21","month":"2026-01","cold":196.96,"hot":49.172,"day":3780.07,"night":1340.02,"source":"таблица, фото","comment":"фото 5443062344452869295–298"},
 {"date":"2026-02-21","month":"2026-02","cold":204.433,"hot":53.368,"day":3880.14,"night":1392.84,"source":"таблица, фото","comment":"фото 5240150093476861317–326"},
 {"date":"2026-03-21","month":"2026-03","cold":213.249,"hot":58.455,"day":3984.05,"night":1448.57,"source":"таблица, фото","comment":"фото 5328019910262723976–979"},
 {"date":"2026-04-21","month":"2026-04","cold":223.86,"hot":63.208,"day":4096.94,"night":1517.61,"source":"таблица, фото","comment":"фото 5418321348553021016–019; в старой таблице 21.04.2027 (опечатка)"},
 {"date":"2026-05-21","month":"2026-05","cold":232.966,"hot":67.703,"day":4200.28,"night":1573.53,"source":"таблица, фото","comment":"фото 5217442378044611440–443"},
 {"date":"2026-06-20","month":"2026-06","cold":243.419,"hot":71.801,"day":4369.89,"night":1641.43,"source":"фото","comment":"фото 5321228424506449657–660; дата приблизительная"},
 {"date":"2026-07-20","month":"2026-07","cold":253.108,"hot":76.095,"day":4492.82,"night":1702.32,"source":"фото","comment":"фото 5408889467227019796–799; дата приблизительная"},
 {"date":"2026-08-19","month":"2026-08","cold":261.49,"hot":80.013,"day":4634.89,"night":1770.55,"source":"таблица, фото","comment":"фото 5202214794834942730–733"},
 {"date":"2026-09-20","month":"2026-09","cold":270.222,"hot":84.34,"day":4730.22,"night":1820.26,"source":"фото","comment":"фото 5296563346448523431–434; дата приблизительная"},
 {"date":"2026-10-20","month":"2026-10","cold":279.141,"hot":88.831,"day":4856.21,"night":1867.99,"source":"фото","comment":"фото 5381946222551180053–056; дата приблизительная"},
 {"date":"2026-11-20","month":"2026-11","cold":289.303,"hot":95.028,"day":4983.49,"night":1923.67,"source":"таблица, фото","comment":"фото 5188375254861031549–552"}],
"invoices":[
 {"from":"2025-06-05","to":"2025-06-15","t":[49.63,49.63,35.65,6.79,2.81],"items":[],"adj":[],"rent":50000,"billMonths":[],"breakdown":"","comment":"","expected":2752.43},
 {"from":"2025-06-15","to":"2025-08-18","t":[54.6,54.6,39.32,8.11,3.49],"items":[],"adj":[],"rent":50000,"billMonths":[],"breakdown":"","comment":"","expected":4367.38},
 {"from":"2025-08-18","to":"2025-09-18","t":[54.6,54.6,39.92,8.11,3.49],"items":[["2025-09","ГВС (энергия)",561.28,""]],"adj":[[-336.768,"charge","((30−18)/30)·(отопление + ГВС-энергия) − ГВС-энергия"]],"rent":60000,"billMonths":[],"breakdown":"Корректировка: =((30-18)/30)*(0+561,28)-561,28","comment":"","expected":2300.52},
 {"from":"2025-09-18","to":"2025-10-19","t":[54.6,54.6,39.92,8.11,3.49],"items":[["2025-10","Отопление",559.65,""],["2025-10","ГВС (энергия)",556.46,""]],"adj":[],"rent":60000,"billMonths":[],"breakdown":"","comment":"","expected":3694.25},
 {"from":"2025-10-19","to":"2025-11-21","t":[54.6,54.6,39.92,8.11,3.49],"items":[["2025-11","Отопление",679.76,""],["2025-11","ГВС (энергия)",410.46,""]],"adj":[],"rent":60000,"billMonths":["2025-11"],"breakdown":"","comment":"","expected":3142.32},
 {"from":"2025-11-21","to":"2026-01-21","t":[54.6,54.6,40.59,8.11,3.49],"items":[["2025-12","Отопление",1417.05,"«Итого» ЕПД дек: 737,29 + ноябрь 679,76"],["2025-12","ГВС (энергия)",775.1,"«Итого» ЕПД дек: 364,64 + ноябрь 410,46"]],"adj":[],"rent":60000,"billMonths":["2025-12"],"breakdown":"","comment":"ЕПД за дек. Оплачено 4164,57; недоплата 395,71 перенесена в счёт от 21.03.2026","expected":4560.28},
 {"from":"2026-01-21","to":"2026-02-21","t":[55.51,55.51,40.59,8.24,3.54],"items":[["2026-01","Отопление",1118.55,"«Итого» ЕПД янв"],["2026-01","ГВС (энергия)",600.32,"«Итого» ЕПД янв"],["2026-01","Перерасчёты",305.97,"118,26 + 190,76 − 2,77 − 0,28"],["2026-01","Штраф за поверку",480.72,""]],"adj":[],"rent":60000,"billMonths":["2026-01"],"breakdown":"=480,72+118,26+190,76-2,77-0,28","comment":"ЕПД за январь","expected":4638.51},
 {"from":"2026-02-21","to":"2026-03-21","t":[55.51,55.51,40.59,8.24,3.54],"items":[["2026-02","Отопление",1118.55,"значение января; в ЕПД фев начислено 1124,58"],["2026-02","ГВС (энергия)",444.8,"«Итого» ЕПД фев"],["2026-02","Перерасчёты",524.58,"25,86 + 499,95 − 0,96 − 0,27"],["2026-02","Штраф за поверку",480.72,""]],"adj":[[395.71,"payment","недоплата по счёту от 21.01.2026"]],"rent":60000,"billMonths":["2026-02"],"breakdown":"=(-AS24)+480,72+25,86+499,95-0,96-0,27","comment":"ЕПД за фев. Итого без штрафа 4873,22","expected":5353.94},
 {"from":"2026-03-21","to":"2026-04-21","t":[55.51,55.51,40.59,8.24,3.54],"items":[["2026-03","Отопление",683.45,""],["2026-03","ГВС (энергия)",457.04,""],["2026-03","Штраф за поверку",480.72,""]],"adj":[],"rent":null,"billMonths":["2026-03"],"breakdown":"","comment":"ЕПД за мар","expected":4272.31},
 {"from":"2026-04-21","to":"2026-05-21","t":[55.51,55.51,40.59,8.24,3.54],"items":[["2026-04","Отопление",439.68,""],["2026-04","ГВС (энергия)",457.04,""],["2026-04","Перерасчёты",426.61,"22,48 + 369,91 + 34,22"],["2026-04","Штраф за поверку",480.72,""]],"adj":[],"rent":null,"billMonths":["2026-04"],"breakdown":"=480,72+22,48+369,91+34,22","comment":"ЕПД за апр","expected":4160.58},
 {"from":"2026-05-21","to":"2026-08-19","t":[55.51,55.51,40.59,8.24,3.54],"items":[["2026-06","ГВС (энергия)",657.75,""],["2026-07","ГВС (энергия)",657.75,""],["2026-08","ГВС (энергия)",820.92,""],["2026-05","Перерасчёты",204.42,""],["2026-06","Перерасчёты",56.7,""],["2026-07","Перерасчёты",56.7,""],["2026-08","Перерасчёты",21.44,""]],"adj":[],"rent":null,"billMonths":["2026-05","2026-06","2026-07","2026-08"],"breakdown":"ГВС-энергия =820,92+657,75+657,75; перерасчёты =21,44+56,7+56,7+204,42","comment":"ЕПД за авг (ГВС-энергия июнь–август, перерасчёты май–август)","expected":10678.46},
 {"from":"2026-08-19","to":"2026-11-20","t":[65.21,65.21,48.1,9.63,4.33],"items":[["2026-10","Отопление",517.39,""],["2026-09","ГВС (энергия)",588.06,""],["2026-10","ГВС (энергия)",671.72,""]],"adj":[],"rent":null,"billMonths":["2026-09","2026-10"],"breakdown":"ГВС-энергия =588,06+671,72","comment":"ЕПД за окт","expected":10650.04}]}
```
`items` = `[месяц, статья, сумма, примечание]`; `adj` = `[сумма, 'charge'|'payment', примечание]` (`payment` — в «Корректировку» счёта, но не в «Начисления»). ID исторического счёта = `to`, «Дата счёта» = `to`.
- [ ] **Step 2: Падающие тесты `rows.test.mjs`:** длины заголовков (9, 15, 39, 8); круговой маппинг `readingToRow`/`rowToReading`, `chargeToRow`/`rowToCharge`; `billToRows(nov)` даёт 16 строк услуг + 1 страхование + 1 штраф (Начислено `564.72`, Статья `Штраф за поверку`, Категория `штраф`); `rowsToBills(billToRows(nov))[0]` пригоден для `computeInvoice` (декабрьский тест из Task 3 даёт тот же `total 5239.82`); `rowToInvoiceSummary(invoiceToRow(декабрьский счёт, …))` сохраняет 5 сумм, `billMonths ['2026-11']`, `total`.
- [ ] **Step 3: Падающие тесты `history.test.mjs`** (запускают сборку в памяти: экспортируемая `buildHistory({sourcePath, billsDir}) → HISTORY_DATA`): 17 строк показаний; 12 счетов, у каждого `Итого ЖКУ` совпадает с `expected` (±0,006); сумма «Начислений» по счёту = `expected` − платёжные `adj` (у счёта `2026-03-21` → 4958.23 ±0,006); число строк ЕПД = Σ(строки услуг + страхование + штрафы + пени) по 13 файлам = 13·17 − 2 + 13 + 1 = 233; `monthlySummary`: `2026-04` → `{bill: 6809.80, tenant: 4455.15}`, `2026-11` → `{bill: 9771.94, tenant: 3320.44}`, `2025-07` → `{bill: 0, tenant: 2183.69}`, `2026-01` → `tenant: 3689.63` (все ±0,01).
- [ ] **Step 4: Запустить** — FAIL.
- [ ] **Step 5: Реализовать `Rows.js`, `ReportModel.js`.**
- [ ] **Step 6: Реализовать `tools/build-history.mjs`:** грузит `gas/*.js` через `loadGas()`, разбирает 13 ЕПД (`pdfToItems` + `parseBill`), строит строки всех вкладок (`chainCharges` по цепочке показаний периода с `round=false`, суммы строк счёта без округления); экспортирует `buildHistory`, при запуске как скрипт пишет `gas/HistoryData.js` и печатает число строк по вкладкам.
- [ ] **Step 7: Запустить** `npm test` — PASS; `npm run history` — файл создан, напечатано `readings 17, bills 233, invoices 12, charges N`.
- [ ] **Step 8: Commit:** `git add app/gas/Rows.js app/gas/ReportModel.js app/data app/tools/build-history.mjs app/test && git commit -m "feat: sheet row mapping and history build"`

---

### Task 6: Вкладки, импорт истории, отчёт с диаграммами

**Files:**
- Create: `app/gas/Repo.js`, `app/gas/Report.js`, `app/gas/History.js`, `app/gas/Menu.js`
- Test: `app/test/reportLayout.test.mjs`

**Interfaces:**
- Consumes: `Rows.js`, `ReportModel.js`, `HISTORY_DATA`, `TAB`, `typicalMonthly`.
- Produces: `openBook(): Spreadsheet`; `ensureTabs(ss)` (создаёт вкладки с заголовками, закрепляет строку 1, форматы: месяц/ID — `@`, даты — `dd.mm.yyyy`, деньги — `#,##0.00`, вода — `0.000`, электричество — `0.00`; формат задаётся до записи); `loadState(ss): {readings, bills, invoices: InvoiceSummary[], lastInvoice, lastReadings, invoicedMonths, typical}`; `appendRecords(ss, {readingRow, billRows, invoiceRow, chargeRows})`; `reportLayout(months): {header1, header2, rows: [[…формулы]]}` (чистая, в `Report.js` вызывается для записи); `rebuildReport(ss)`; `reportSelfCheck(ss): string[]` (расхождения формул «Отчёта» с `monthlySummary` > 0,01; пусто — ок); `importHistory()`; `onOpen()` — меню «RKS»: «Открыть приложение», «Перестроить отчёт», «Импорт истории», «Самопроверка отчёта».

- [ ] **Step 1: Падающий тест `reportLayout`:** для месяцев `['2026-10','2026-11']` — строка заголовка содержит заголовки групп из `REPORT_GROUPS` и колонки `по ЕПД`/`арендатор`, итоговые `по ЕПД`, `арендатор`, `собственник`, `доля арендатора`; формула «по ЕПД / Отопление» строки `2026-11` = `=SUMIFS('ЕПД'!I:I,'ЕПД'!A:A,"2026-11",'ЕПД'!D:D,"Отопление")`; «арендатор / Перерасчёты» = `=SUMIFS('Начисления'!G:G,'Начисления'!B:B,"2026-11",'Начисления'!C:C,"Перерасчёты")`; «по ЕПД / Перерасчёты» = `=SUMIFS('ЕПД'!J:J,'ЕПД'!A:A,"2026-11",'ЕПД'!E:E,"<>страхование")`; доля = `=IF(<итог ЕПД>>0,<итог арендатор>/<итог ЕПД>,"")`.
- [ ] **Step 2: Запустить** — FAIL; **Step 3: реализовать** `reportLayout` и адаптеры (`Repo.js`, `Report.js` c двумя диаграммами: накопительные столбцы «арендатор/собственник» по месяцам и линия доли; итоги по годам — строки `ГГГГ` с `SUM` по месяцам года), `History.js` (отказ с сообщением, если любая из 4 вкладок данных непуста), `Menu.js`; **Step 4: запустить** — PASS.
- [ ] **Step 5: Выложить:** `npm run history && clasp push -f`.
- [ ] **Step 6: Проверить в таблице** (владелец или Chrome с его разрешения): меню «RKS → Импорт истории» → вкладки заполнены; «Самопроверка отчёта» → «Расхождений нет»; в «Отчёте» строка `2026-04`: по ЕПД 6 809,80, арендатор 4 455,15, доля 65,4 %; `2026-11`: 9 771,94 / 3 320,44 / 34,0 %. Повторный «Импорт истории» отказывается.
- [ ] **Step 7: Commit:** `git add app && git commit -m "feat: sheet tabs, history import, monthly report"`

---

### Task 7: Чтение фото Gemini и выбор модели

**Files:**
- Create: `app/gas/MeterAi.js`, `app/gas/Gemini.js`, `app/gas/Settings.js`, `app/tools/gemini-eval.mjs`, `app/test/fixtures/photo-labels.json`
- Modify: `app/gas/Config.js` (`DEFAULT_MODEL`)
- Test: `app/test/meterAi.test.mjs`

**Interfaces:**
- Consumes: `validateReadings`, `METERS`.
- Produces: `METER_PROMPT`, `METER_SCHEMA`, `buildGeminiRequest(images: [{mimeType, data}]): object`; `postprocessMeterResults(results, imageCount): {readings: {cold, hot, day, night}, byImage: [{imageIndex, meter, value, uncertain, note}], issues: string[]}`; `geminiReadMeters(images): results[]` (UrlFetchApp, `getSetting('GEMINI_API_KEY')`, модель `getSetting('MODEL_NAME') || DEFAULT_MODEL`); `getSetting(name): string|null` в `Settings.js` — Script Properties, иначе `BOOTSTRAP_SECRETS[name]` (если `Secrets.js` выложен) с переносом значения в Script Properties.

`METER_PROMPT` (точно):
```
You read utility meter photos for one apartment. There are exactly four meters:
- "cold": cold-water meter ITELMA, serial <COLD_METER_SERIAL>, BLUE stripe on the dial.
- "hot": hot-water meter ITELMA, serial <HOT_METER_SERIAL>, RED stripe on the dial.
- "day": electricity meter Mercury 200 (LCD), tariff indicator "T1" at the left of the display.
- "night": the same electricity meter showing tariff indicator "T2".
Water meters have 8 drums: 5 black (cubic metres) then 3 red (litres). value = black digits + "." + red digits, e.g. drums 00289303 -> 289.303. If a drum is between two digits take the LOWER digit (between 9 and 0 take 9).
The electricity LCD shows kWh with two decimals, e.g. "4983,49" -> 4983.49.
For every image (0-based index in the given order) return one object: image_index, meter (cold|hot|day|night|unknown), value (number or null if unreadable), digits_text (the digits exactly as seen), uncertain (true if any digit is ambiguous), note (short reason when uncertain or unknown).
```
`METER_SCHEMA`: массив объектов `{image_index: INTEGER, meter: STRING enum [cold,hot,day,night,unknown], value: NUMBER nullable, digits_text: STRING, uncertain: BOOLEAN, note: STRING}`, required — все кроме `note`. Запрос: `contents[0].parts = [{text: METER_PROMPT}, …images.map(i => ({inline_data:{mime_type:i.mimeType, data:i.data}}))]`, `generationConfig: {responseMimeType:'application/json', responseSchema: METER_SCHEMA}`; POST `https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`, заголовок `x-goog-api-key`.

- [ ] **Step 1: Фикстура `photo-labels.json`** — 15 комплектов `{set, files: {имя: [meter, value]}}` (эталоны сверены со старой таблицей и фото):
```json
[{"set":"2026-11-20","files":{"5188375254861031549.jpg":["cold",289.303],"5188375254861031550.jpg":["hot",95.028],"5188375254861031551.jpg":["night",1923.67],"5188375254861031552.jpg":["day",4983.49]}},
 {"set":"2026-08-19","files":{"5202214794834942730.jpg":["cold",261.49],"5202214794834942731.jpg":["hot",80.013],"5202214794834942732.jpg":["night",1770.55],"5202214794834942733.jpg":["day",4634.89]}},
 {"set":"2026-05-21","files":{"5217442378044611440.jpg":["night",1573.53],"5217442378044611441.jpg":["day",4200.28],"5217442378044611442.jpg":["hot",67.703],"5217442378044611443.jpg":["cold",232.966]}},
 {"set":"2026-02-21","files":{"5240150093476861317.jpg":["hot",53.368],"5240150093476861319.jpg":["cold",204.433],"5240150093476861320.jpg":["night",1392.84],"5240150093476861326.jpg":["day",3880.14]}},
 {"set":"2025-10-19","files":{"5256164995731492076.jpg":["hot",40.681],"5256164995731492077.jpg":["cold",180.703],"5256164995731492078.jpg":["night",1222.61],"5256164995731492079.jpg":["day",3575.04]}},
 {"set":"2026-09-20","files":{"5296563346448523431.jpg":["hot",84.34],"5296563346448523432.jpg":["cold",270.222],"5296563346448523433.jpg":["day",4730.22],"5296563346448523434.jpg":["night",1820.26]}},
 {"set":"2026-06-20","files":{"5321228424506449657.jpg":["cold",243.419],"5321228424506449658.jpg":["hot",71.801],"5321228424506449659.jpg":["night",1641.43],"5321228424506449660.jpg":["day",4369.89]}},
 {"set":"2026-03-21","files":{"5328019910262723976.jpg":["cold",213.249],"5328019910262723977.jpg":["hot",58.455],"5328019910262723978.jpg":["day",3984.05],"5328019910262723979.jpg":["night",1448.57]}},
 {"set":"2025-11-21","files":{"5348481495238119123.jpg":["hot",44.74],"5348481495238119124.jpg":["cold",188.707],"5348481495238119130.jpg":["night",1281.64],"5348481495238119156.jpg":["day",3662.08]}},
 {"set":"2025-08-18","files":{"5357170978578366417.jpg":["hot",29.873],"5357170978578366418.jpg":["cold",165.357],"5357170978578366419.jpg":["night",1105.47],"5357170978578366420.jpg":["day",3356.39]}},
 {"set":"2026-10-20","files":{"5381946222551180053.jpg":["cold",279.141],"5381946222551180054.jpg":["hot",88.831],"5381946222551180055.jpg":["night",1867.99],"5381946222551180056.jpg":["day",4856.21]}},
 {"set":"2026-07-20","files":{"5408889467227019796.jpg":["cold",253.108],"5408889467227019797.jpg":["hot",76.095],"5408889467227019798.jpg":["night",1702.32],"5408889467227019799.jpg":["day",4492.82]}},
 {"set":"2026-04-21","files":{"5418321348553021016.jpg":["hot",63.208],"5418321348553021017.jpg":["cold",223.86],"5418321348553021018.jpg":["day",4096.94],"5418321348553021019.jpg":["night",1517.61]}},
 {"set":"2026-01-21","files":{"5443062344452869295.jpg":["cold",196.96],"5443062344452869296.jpg":["day",3780.07],"5443062344452869297.jpg":["night",1340.02],"5443062344452869298.jpg":["hot",49.172]}},
 {"set":"2025-09-18","files":{"5449423332748428253.jpg":["cold",172.053],"5449423332748428254.jpg":["hot",34.299],"5449423332748428255.jpg":["night",1163.79],"5449423332748428256.jpg":["day",3457.65]}}]
```
- [ ] **Step 2: Падающие тесты `meterAi.test.mjs`:** 4 корректных объекта → `readings {cold:298.5, hot:99.5, day:5100, night:1980}`, `issues` пуст; два `cold` и нет `hot` → `issues` содержит `'Счётчик ХВС распознан на 2 фото'` и `'Не найден счётчик: ГВС'`; `meter:'unknown'` → `'Фото 3: счётчик не распознан'`; `uncertain:true` → `'Фото 1: ХВС — неуверенно (<note>)'`; 5 изображений → `'Фото больше четырёх'`; `buildGeminiRequest` содержит промпт первым элементом и `inline_data` для каждого фото.
- [ ] **Step 3: Запустить** — FAIL; **Step 4: реализовать** `MeterAi.js`, `Gemini.js` (не-200 → `Error('Gemini HTTP <код>: <message>')`, ключ не попадает в сообщение); **Step 5: запустить** — PASS.
- [ ] **Step 6: `tools/gemini-eval.mjs`:** читает `../.env` (снять BOM, `\r`), ключ не печатает; для моделей из аргументов (по умолчанию `gemini-3.5-flash gemini-3.1-flash-lite gemini-flash-latest gemini-3.1-flash-lite-preview`) — 15 запросов через `buildGeminiRequest` из vm-контекста (по комплекту из 4 фото; исходные JPEG ≤ 230 КБ отправляются как есть), пауза 4 с между запросами; верно, если метр совпал и |Δ| ≤ 0,005 (вода) / ≤ 0,011 (электричество). Печатает `модель: верно X/60, ошибки: …`.
- [ ] **Step 7: Запустить** `npm run eval`. Выбрать модель с наибольшим X (при равенстве — более лёгкую); требование `X ≥ 58`. Записать в `Config.js` `DEFAULT_MODEL`. Если ни одна не даёт 58 — сообщить владельцу результаты и оставить ручную сверку (сохранение без неё и так невозможно).
- [ ] **Step 8: Commit:** `git add app && git commit -m "feat: gemini meter reading with measured model choice"`

---

### Task 8: Счёт для арендатора — вью-модель и PDF

**Files:**
- Create: `app/gas/InvoiceView.js`, `app/gas/InvoiceTemplate.html`, `app/gas/Pdf.js`
- Test: `app/test/invoiceView.test.mjs`

**Interfaces:**
- Consumes: `Invoice`, `InvoiceSummary`, `formatMoney`, `formatQty`, `formatDateRu`, `monthNameRu`, `monthDiff`.
- Подписи строк счётчиков (точно, по порядку): `Холодная вода (ХВС), м³`, `Горячая вода (ГВС), м³`, `Водоотведение (ХВС + ГВС), м³`, `Электричество день (T1), кВт·ч`, `Электричество ночь (T2), кВт·ч`.
- Produces: `invoiceView(invoice, prev: InvoiceSummary|null, footer: string): View`, где `View = {title, subtitle, dateText, meterRows:[{label, prevText, currText, consumptionText, tariffText, amountText, prevConsumptionText, prevAmountText}], billTitle, billRows:[{label, amountText}], adjustmentRow|null, totalText, prevTotalText, notes:[…], footer}`; `renderInvoicePdf(view): Blob` (имя `Счёт ЖКУ <ID>.pdf`); `invoiceHtml(view): string` — тот же HTML для предпросмотра на странице.

- [ ] **Step 1: Падающий тест** для декабрьского счёта из Task 3 и `prev` = сводка исторического счёта `2026-11-20`: `title 'Счёт за коммунальные услуги'`; `subtitle 'Показания с 20.11.2026 по 20.12.2026'`; первая строка счётчиков `{label:'Холодная вода (ХВС), м³', prevText:'289,303', currText:'298,500', consumptionText:'9,197', tariffText:'65,21', amountText:'599,74', prevConsumptionText:'27,813 (≈9,271/мес)', prevAmountText:'1\u00A0813,69'}`; строка водоотведения `consumptionText '13,669'` с `prevText ''`; `billTitle 'По квитанции ЕПД за ноябрь 2026'`; `billRows` = `Отопление 1 267,34`, `Горячая вода — подогрев 1 001,04`, `Перерасчёт: ВОДООТВЕДЕНИЕ ОДН (Ежегодная корректировка согласно ПП №491) 22,48`, `… ХОЛОДНОЕ В/С ОДН … 34,22`; `totalText '5\u00A0239,82 ₽'`; `prevTotalText 'Прошлый счёт (19.08.2026–20.11.2026): 10\u00A0650,04 ₽'`; `notes` = `['Тарифы — по ЕПД за ноябрь 2026.', 'Водоотведение = ХВС + ГВС.']`. Счёт без показаний: `subtitle 'По ЕПД за ноябрь 2026'`, `meterRows` пуст.
- [ ] **Step 2: Запустить** — FAIL; **Step 3: реализовать** `InvoiceView.js`; **Step 4: запустить** — PASS.
- [ ] **Step 5: `InvoiceTemplate.html` + `Pdf.js`:** A4, таблицы «По счётчикам» (колонки: Услуга · Было · Стало · Расход · Тариф, ₽ · Сумма, ₽ · Прошлый период) и «По квитанции …», итог крупно, примечания, подвал; рендер способом, выбранным в Task 1 Step 8.
- [ ] **Step 6: Проверить:** временная функция меню «Пробный PDF» (удаляется в Task 9) на декабрьском примере → PDF открывается, кириллица и таблицы на месте, итог `5 239,82 ₽`.
- [ ] **Step 7: Commit:** `git add app && git commit -m "feat: tenant invoice view and pdf"`

---

### Task 9: Веб-приложение: API, страница, сохранение, архив, ключ

**Files:**
- Create: `app/gas/Api.js`, `app/gas/Store.js`, `app/gas/Index.html`, `app/gas/Client.html`, `app/gas/Styles.html`, `app/tools/make-secrets.mjs`
- Modify: `app/gas/Settings.js` (`setSettings`, `hasApiKey`)
- Delete: `app/gas/Spike.js`, `app/gas/SpikePage.html`, пробная функция из Task 8
- Test: `app/test/api.test.mjs`

**Interfaces:**
- Consumes: всё выше.
- Produces (чистое, в `Api.js`): `withUploadedBill(state, bill): state`; `assertNewInvoiceId(invoices, id)` (бросает `'Счёт <ID> уже сохранён'`); `buildSaveRecords(state, payload, invoice, refs: {folderUrl, pdfUrl, billFileUrl}): {readingRow|null, billRows, invoiceRow, chargeRows}`.
- Produces (сервер): `doGet()`, `include(name)`, `apiGetState()`, `apiParseBill(items)` (→ `{bill, stored: bool, invoiced: bool, billable: bool}`), `apiReadMeters({images, date})` (→ результат `postprocessMeterResults` + `validateReadings(lastReadings, {date, …readings}, typical)`; при сбое Gemini — `{error}` и пустые поля для ручного ввода), `apiPreviewInvoice(payload)` (→ `{invoice, html}`), `apiSaveInvoice(payload)` (→ `{id, pdfBase64, pdfName, folderUrl}`), `apiSaveSettings({apiKey?, model?, footer?})` (→ `setSettings`; пустое поле не затирает сохранённое значение).
- `payload = {bill|null, billFile: {name, base64}|null, photos: [{name, mimeType, base64}], readings|null, date, recalcOverrides, adjustment|null}`.

- [ ] **Step 1: Падающие тесты `api.test.mjs`:** `buildSaveRecords` для декабрьского сценария: `readingRow` (Источник `приложение`, Фото = `folderUrl`), `billRows` пуст, если ЕПД ноября уже в `state.bills`, и 18 строк, если нет; `invoiceRow[0] === '2026-12-20'`, «Итого ЖКУ» 5239.82, «ЕПД (месяцы)» `2026-11`, PDF = `pdfUrl`; `chargeRows` — 9 строк. `assertNewInvoiceId([{id:'2026-12-20'}], '2026-12-20')` → throws `'Счёт 2026-12-20 уже сохранён'`.
- [ ] **Step 2: Запустить** — FAIL; **Step 3: реализовать** `Api.js` (чистые функции + адаптеры), `Store.js` (папка `RKS` → `Счета/<ID>/`: ЕПД, фото, PDF; ID папки `RKS` — в `DRIVE_FOLDER_ID`), `Settings.js`; **Step 4: запустить** — PASS.
- [ ] **Step 5: Сохранение (`apiSaveInvoice`):** `LockService.getScriptLock().waitLock(20000)` → `loadState` → `withUploadedBill` → `computeInvoice` заново на сервере → `assertNewInvoiceId` → проверки показаний без ошибок → файлы в Drive и PDF → `appendRecords` → `rebuildReport` → ответ. Ошибки проверок возвращаются текстом, ничего не записав.
- [ ] **Step 6: Страница (`Index/Client/Styles.html`), один столбец, отступы 16 px, работает с телефона:**
  1. Шапка: последние показания (дата, 4 значения), невыставленные ЕПД, предупреждение «Нет ключа Gemini» со ссылкой на настройки.
  2. «Квитанция ЕПД»: выбор PDF → pdf.js (как в Task 1) → `apiParseBill` → месяц, статус (`новая` / `уже загружена` / `уже выставлена` / `раньше 2026-11 — только справочно`), проверки ✓/⚠, тарифы, отопление, ГВС-энергия, перерасчёты.
  3. «Показания»: дата (по умолчанию сегодня), выбор фото (`accept="image/*" multiple`) → миниатюры → уменьшение до 1600 px JPEG 0,85 в canvas → `apiReadMeters` → 4 поля (ХВС, ГВС, T1, T2) рядом со своими фото, принимают `,` и `.`; список проблем.
  4. «Счёт»: «Рассчитать» → `apiPreviewInvoice` → HTML счёта, флажки перерасчётов (пересчёт при изменении), поле корректировки (описание + сумма), ошибки и предупреждения; «Сохранить и скачать PDF» активна только без ошибок → `apiSaveInvoice` → скачивание и ссылка на папку Drive; кнопка блокируется на время запроса.
  5. «Настройки» (свёрнуто): ключ Gemini (поле-пароль, показывает «ключ сохранён»), модель, текст внизу счёта.
- [ ] **Step 7: Ключ:** `tools/make-secrets.mjs` пишет `gas/Secrets.js` (`var BOOTSTRAP_SECRETS = {"GEMINI_API_KEY":"…"}`; `MODEL_NAME` только если строка в `.env` не закомментирована), печатает лишь имена ключей. `npm run secrets && clasp push -f`; обновить развёртывание (`clasp update-deployment <id>`).
- [ ] **Step 8: Commit** (без `Secrets.js`): `git add app && git commit -m "feat: web app upload, preview, save and archive"`

---

### Task 10: Приёмка и передача

**Files:**
- Create: `app/README.md`
- Delete (после переноса ключа): `app/gas/Secrets.js`

- [ ] **Step 1: Сквозная проверка (владелец или Chrome с его разрешения), без сохранения:**
  - открыть приложение → шапка показывает показания 20.11.2026 и невыставленную ЕПД `2026-11`;
  - загрузить `ЕПД Мск_long.pdf` → статус `уже загружена`, проверки ✓;
  - «Рассчитать» без фото → итог `2 325,08 ₽` (отопление 1 267,34 + ГВС 1 001,04 + перерасчёты 56,70);
  - загрузить 4 фото `5188375254861031549–552` → значения `289,303 · 95,028 · 4983,49 · 1923,67`, ошибка «Дата показаний не позже прошлых (20.11.2026)» — сохранение недоступно.
- [ ] **Step 2: Ключ перенесён:** «Настройки» показывают «ключ сохранён»; удалить `gas/Secrets.js`, `clasp push -f`, обновить развёртывание; повторить чтение фото — работает.
- [ ] **Step 3: `README.md`:** ежемесячный порядок (3 шага), где лежат данные и файлы, как поменять модель/текст внизу счёта, как выложить изменения (`npm test`, `clasp push -f`, `clasp update-deployment`), напоминание закрыть доступ к таблице по ссылке.
- [ ] **Step 4: `npm test`** — все тесты PASS.
- [ ] **Step 5: Commit:** `git add app/README.md && git commit -m "docs: monthly flow and maintenance"`
