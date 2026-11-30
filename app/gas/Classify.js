// EPD service name -> report article and billing category (pure).

var SERVICE_RULES = [
  { re: /ОДН$/, article: 'ОДН', category: 'odn' },
  { re: /^ХОЛОДНОЕ В\/С$/, article: 'ХВС', category: 'tenant-meter' },
  { re: /^ГОРЯЧЕЕ В\/С \(НОСИТЕЛЬ\)$/, article: 'ГВС (носитель)', category: 'tenant-meter' },
  { re: /^ГОРЯЧЕЕ В\/С \(ЭНЕРГИЯ\)$/, article: 'ГВС (энергия)', category: 'tenant-bill' },
  { re: /^ВОДООТВЕДЕНИЕ$/, article: 'Водоотведение', category: 'tenant-meter' },
  { re: /^ЭЛЕКТРИЧЕСТВО ДЕНЬ/, article: 'Электричество день', category: 'tenant-meter' },
  { re: /^ЭЛЕКТРИЧЕСТВО НОЧЬ/, article: 'Электричество ночь', category: 'tenant-meter' },
  { re: /^ОТОПЛЕНИЕ$/, article: 'Отопление', category: 'tenant-bill' },
  { re: /КАПИТАЛЬН/, article: 'Капремонт', category: 'owner' },
  { re: /^СОДЕРЖАНИЕ/, article: 'Содержание', category: 'owner' },
  { re: /ТКО/, article: 'ТКО', category: 'owner' },
  { re: /ГАЗОВОГО/, article: 'ВДГО', category: 'owner' },
  { re: /СТРАХОВАНИЕ/, article: 'Страхование', category: 'insurance' },
];

function normalizeServiceName(name) {
  return String(name).toUpperCase().replace(/\s+/g, ' ').trim();
}

function classifyService(name) {
  var n = normalizeServiceName(name);
  for (var i = 0; i < SERVICE_RULES.length; i++) {
    if (SERVICE_RULES[i].re.test(n)) {
      return { article: SERVICE_RULES[i].article, category: SERVICE_RULES[i].category };
    }
  }
  return { article: 'Прочее', category: 'other' };
}
