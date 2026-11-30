import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './gas-context.mjs';

const g = loadGas();
const cases = [
  ['ХОЛОДНОЕ В/С ОДН', 'ОДН', 'odn'],
  ['ХОЛОДНОЕ В/С', 'ХВС', 'tenant-meter'],
  ['ГОРЯЧЕЕ В/С (НОСИТЕЛЬ)', 'ГВС (носитель)', 'tenant-meter'],
  ['ГОРЯЧЕЕ В/С (ЭНЕРГИЯ)', 'ГВС (энергия)', 'tenant-bill'],
  ['ВОДООТВЕДЕНИЕ', 'Водоотведение', 'tenant-meter'],
  ['ЭЛЕКТРИЧЕСТВО ДЕНЬ ДВУХТАРИФНЫЙ ПУ (Д1)', 'Электричество день', 'tenant-meter'],
  ['ЭЛЕКТРОСНАБЖЕНИЕ НОЧЬ ОДН', 'ОДН', 'odn'],
  ['ОТОПЛЕНИЕ', 'Отопление', 'tenant-bill'],
  ['ВЗНОС НА КАПИТАЛЬНЫЙ РЕМОНТ', 'Капремонт', 'owner'],
  ['СОДЕРЖАНИЕ ЖИЛОГО ПОМЕЩЕНИЯ', 'Содержание', 'owner'],
  ['ОБРАЩЕНИЕ С ТКО', 'ТКО', 'owner'],
  ['ТО ГАЗОВОГО ОБОРУДОВАНИЯ', 'ВДГО', 'owner'],
  ['ДОБРОВОЛЬНОЕ СТРАХОВАНИЕ', 'Страхование', 'insurance'],
  ['ДОМОФОН', 'Прочее', 'other'],
];

for (const [name, article, category] of cases) {
  test(`classifyService: ${name}`, () => {
    const r = g.classifyService(name);
    assert.equal(r.article, article);
    assert.equal(r.category, category);
  });
}

test('classifyService normalizes case and spaces', () => {
  assert.equal(g.classifyService('  холодное   в/с  одн ').article, 'ОДН');
  assert.equal(g.classifyService('Электричество  ночь двухтарифный ПУ (Д1)').article, 'Электричество ночь');
});
