// Fills a DEV_MODE instance with three months of realistic demo data (Tashkent, sums).
// Usage: node scripts/seed-demo.mjs [http://localhost:8090]
const base = (process.argv[2] || 'http://localhost:8090') + '/api';

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

const cats = await call('GET', '/categories');
const id = (name) => cats.find((c) => c.name === name)?.id;

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const sum = (s) => s * 100; // whole sums → minor units
const amount = (min, max) => sum(Math.round((min + rnd() * (max - min)) / 1000) * 1000);

const coffee = await call('POST', '/categories', { kind: 'expense', name: 'Кофе', emoji: '☕️', color: '#A2845E' });

const plan = [
  { cat: id('Продукты'), p: 0.5, min: 40000, max: 450000, notes: ['Korzinka', 'Makro', 'Havas', 'Чорсу базар', ''] },
  { cat: coffee.id, p: 0.55, min: 22000, max: 48000, notes: ['Латте', 'Капучино', 'Флэт уайт', ''] },
  { cat: id('Кафе'), p: 0.22, min: 60000, max: 320000, notes: ['Плов', 'Evos', 'Обед с командой', 'Шашлык', ''] },
  { cat: id('Транспорт'), p: 0.4, min: 3000, max: 55000, notes: ['Метро', 'Yandex Go', 'Такси до дома', ''] },
  { cat: id('Развлечения'), p: 0.07, min: 50000, max: 300000, notes: ['Кино', 'Боулинг', 'Концерт'] },
  { cat: id('Здоровье'), p: 0.05, min: 30000, max: 350000, notes: ['Аптека', 'Витамины'] },
  { cat: id('Одежда'), p: 0.035, min: 200000, max: 900000, notes: ['Кроссовки', 'Худи', 'Футболка'] },
];

const now = new Date();
let n = 0;
const tx = (body) => (n++, call('POST', '/transactions', body));
for (let back = 2; back >= 0; back--) {
  const y = now.getFullYear();
  const m = now.getMonth() - back;
  const days = back === 0 ? now.getDate() : new Date(y, m + 1, 0).getDate();
  const at = (d, h) => new Date(y, m, d, h, Math.floor(rnd() * 60)).toISOString();

  await tx({ kind: 'income', amount: sum(9000000), category_id: id('Зарплата'), occurred_at: at(Math.min(5, days), 11) });
  if (days >= 20) await tx({ kind: 'income', amount: sum(6000000), category_id: id('Зарплата'), note: 'Аванс', occurred_at: at(20, 11) });
  if (back === 1) await tx({ kind: 'income', orig_amount: 30000, orig_currency: 'USD', category_id: id('Премия'), note: 'Квартальная', occurred_at: at(15, 12) });
  await tx({ kind: 'expense', amount: sum(5000000), category_id: id('Жильё'), note: 'Аренда', occurred_at: at(Math.min(3, days), 10) });
  await tx({ kind: 'expense', amount: sum(79000), category_id: id('Связь'), note: 'Мобильный', occurred_at: at(Math.min(10, days), 9) });
  // Paid in dollars, converted at the CBU rate on entry.
  await tx({ kind: 'expense', orig_amount: 1099, orig_currency: 'USD', category_id: id('Развлечения'), note: 'Spotify + iCloud', occurred_at: at(Math.min(7, days), 21) });

  for (let d = 1; d <= days; d++) {
    for (const p of plan) {
      if (rnd() < p.p) {
        await tx({
          kind: 'expense',
          amount: amount(p.min, p.max),
          category_id: p.cat,
          note: pick(p.notes),
          occurred_at: at(d, 8 + Math.floor(rnd() * 13)),
        });
      }
    }
  }
}

const due = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 18).toISOString().slice(0, 10);
const debt = await call('POST', '/debts', { direction: 'borrowed', counterparty: 'Саша', amount: sum(3000000), note: 'На ремонт', due_date: due, record_transaction: true });
await call('POST', `/debts/${debt.id}/payments`, { amount: sum(1200000) });
await call('POST', '/debts', { direction: 'lent', counterparty: 'Миша Котов', amount: sum(800000), record_transaction: true });
const old = await call('POST', '/debts', { direction: 'lent', counterparty: 'Лена', amount: sum(400000), record_transaction: true });
await call('POST', `/debts/${old.id}/payments`, { amount: sum(400000) });

console.log(`seeded ${n} transactions and 3 debts`);
