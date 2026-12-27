import test from 'node:test';
import assert from 'node:assert/strict';
import { planSteps, totalNeeds, resolve, resolveChain, settleChain, spendBottles, expToBottles, bottlesToExp } from '../js/core/calc.js';
import { computeAll, completion, simulate, weeklyInfo, yieldsOf, progressOf } from '../js/core/plan.js';
import { emptyState, sanitize, SCHEMA } from '../js/core/state.js';
import { weeklyEvents, eventClass, astriteOf, agenda } from '../js/core/calendar.js';
import { db, char, weapon, item } from './helpers.mjs';

const now = Date.parse('2026-12-28T12:00+08:00');
const MAX = { level: 90, phase: 6, skills: [10, 10, 10, 10, 10], inherent: 2, small: 4, big: 4 };
const tiers = db.items.filter((m) => m.kind === 'roleExp'), id = (n) => item(n).id;
const S = id('特級共鳴促劑'), H = id('高級共鳴促劑'), M = id('中級共鳴促劑'), B = id('初級共鳴促劑');
function make(names, inventory = {}) {
  const s = emptyState();
  s.inventory = inventory;
  for (const n of names) { const c = char(n).id; s.plans[c] = { current: {}, target: MAX, weapon: null }; s.order.push(c); }
  s.activeChar = s.order[0];
  return sanitize(s, db);
}

test('促劑：先扣持有、由大到小、顯示浪費量', () => {
  const r = spendBottles(tiers, 50500, { [S]: 1, [H]: 2, [B]: 3 });
  assert.deepEqual(r.bottles.map((b) => b.spent), [1, 2, 0, 3]);
  assert.equal(r.gap, 50500 - 20000 - 16000 - 3000);
  assert.deepEqual(r.bottles.map((b) => b.miss), [0, 1, 1, 1]); // 11,500 → 8,000＋3,000＋1,000
  assert.equal(r.missWaste, 500);
  const over = spendBottles(tiers, 500, { [S]: 1, [M]: 1 });
  assert.equal(over.gap, 0); assert.equal(over.waste, 2500); // 用最小的中級補餘數
});
test('促劑換算工具：兩個方向互相一致', () => {
  for (const e of [0, 1, 999, 1000, 19999, 20000, 123456, 2438000]) { const r = expToBottles(tiers, e); assert.equal(bottlesToExp(tiers, r.counts), e + r.waste); assert.ok(r.waste < 1000); }
  const need = 2438000, inv = { [S]: 30, [H]: 7 }, r = spendBottles(tiers, need, inv);
  assert.equal(r.gap, need - bottlesToExp(tiers, inv));
});
test('合成只動用需要的量，缺口與 resolveChain 相同', () => {
  for (let t = 0; t < 400; t++) {
    const r = (n) => (t * 7919 + n * 104729) % 40;
    const need = { 1: r(1), 2: r(2), 3: r(3), 4: r(4) }, have = { 1: r(5), 2: r(6), 3: r(7), 4: r(8) };
    const eager = resolveChain([1, 2, 3, 4], need, have), lazy = settleChain(eager);
    lazy.forEach((x, i) => {
      assert.equal(x.gap, eager[i].gap); assert.ok(x.spent <= x.have);
      assert.equal(x.spent + x.made, x.need - x.gap + x.used);
      if (i) assert.equal(x.made * 3, lazy[i - 1].used);
    });
  }
});
test('用途分區加總等於總需求', () => {
  const n = totalNeeds(planSteps(db, { charId: char('安娜').id, current: {}, target: MAX, weapon: { id: weapon('魘欲').id, current: {}, target: { level: 90, phase: 6 } } }));
  for (const [k, v] of Object.entries(n.items)) assert.equal(Object.values(n.zones).reduce((s, z) => s + (z[k] || 0), 0), v);
});
test('三個目標：庫存依優先序分配，各目標相加等於總量', () => {
  const inv = { 2: 4000000, [S]: 150, [id('敬明日')]: 30 }, s = make(['安娜', '愛彌斯', '莫寧'], inv), a = computeAll(db, s, now);
  assert.equal(a.goals.length, 3);
  for (const r of a.total.rows) {
    assert.equal(a.goals.reduce((x, g) => x + (g.rows.find((y) => y.id === r.id)?.gap || 0), 0), r.gap);
    assert.equal(a.goals.reduce((x, g) => x + (g.rows.find((y) => y.id === r.id)?.need || 0), 0), r.need);
    assert.ok(r.spent <= (inv[r.id] || 0));
  }
  assert.equal(a.goals[0].rows.find((r) => r.id === 2).gap, 0);
  assert.equal(a.goals[1].rows.find((r) => r.id === 2).have, 4000000 - a.goals[0].need.items[2]);
  assert.equal(a.total.exp.roleExp.gap, 3 * 2438000 - 150 * 20000 + a.goals[0].exp.roleExp.waste); // 整瓶使用，第 122 瓶溢出 2,000
  assert.ok(a.goals[0].finish < a.goals[1].finish && a.goals[1].finish < a.goals[2].finish);
  assert.equal(a.total.finish, a.goals[2].finish);
});
test('調整優先序：排前面的先完成，總波片不變', () => {
  const s = make(['安娜', '愛彌斯', '莫寧']), a = computeAll(db, s, now);
  const b = computeAll(db, { ...s, order: [...s.order].reverse() }, now);
  assert.equal(b.goals[0].id, s.order[2]);
  assert.ok(b.goals[0].finish < a.goals[2].finish);
  assert.equal(a.total.plates, b.total.plates);
});
test('排程：波片守恆、週本每週不超過 3 次', () => {
  const s = make(['安娜', '愛彌斯', '莫寧']), a = computeAll(db, s, now), runs = a.days.flatMap((d) => d.runs);
  assert.equal(runs.reduce((x, r) => x + r.plates, 0), a.total.plates);
  const wk = {};
  for (const d of a.days) for (const r of d.runs) if (r.kind === 'weekly') { const k = Math.floor((d.start - Date.parse('2026-12-28T04:00+08:00')) / (7 * 864e5)); wk[k] = (wk[k] || 0) + r.runs; }
  assert.ok(Object.values(wk).every((n) => n <= 3));
  assert.ok(a.total.finish >= now + a.total.plates * 6 * 60000 - 1);
});
test('只剩週本時等重置', () => {
  const g = [{ id: 1, unknown: [], tasks: [{ goal: 1, kind: 'weekly', ids: [9], runs: 7 }] }];
  const r = simulate(db, g, { now, plates: 240, weeklyLeft: 1 });
  assert.equal(r.finish.get(1), Date.parse('2027-01-11T04:00+08:00')); // 1 → 3 → 3，波片存滿即可連打
});
test('週本次數：未填用預設，跨週自動回滿', () => {
  const s = emptyState();
  assert.deepEqual(weeklyInfo(db, s, now), { left: 3, max: 3, source: 'default' });
  s.wallet.weeklyLeft = 1; s.wallet.weeklyAt = now;
  assert.equal(weeklyInfo(db, s, now + 1000).left, 1);
  assert.deepEqual(weeklyInfo(db, s, Date.parse('2027-01-04T04:00+08:00')), { left: 3, max: 3, source: 'reset' });
});
test('掉落估算：自填優先，否則依聯覺等級', () => {
  const s = emptyState();
  assert.equal(yieldsOf(db, s).phase, 8); assert.ok(yieldsOf(db, s).assumed);
  s.profile.unionLevel = 45; assert.equal(yieldsOf(db, s).phase, 5); assert.equal(yieldsOf(db, s).values.shell, 76000);
  s.yields.boss = 9; assert.equal(yieldsOf(db, s).values.boss, 9);
  for (const p of db.drops.phases) assert.ok(p.shell <= db.system.shellPerRun && p.forgery[0].length === 4);
});
test('已完成：扣除實際用量且不會變成負數', () => {
  const s = make(['安娜'], { 2: 999, [S]: 200, [id('雨滴蝕岩')]: 1000 }), c = completion(db, s, s.order[0]);
  for (const [k, n] of Object.entries(c.deduct)) assert.ok(n > 0 && n <= s.inventory[k]);
  assert.equal(c.deduct[2], 999); assert.equal(c.deduct[S], 122);
  assert.ok(c.lack > 0);
});
test('完成率以需求量加權', () => {
  const c = db.chains[0], rows = c.map((x) => ({ id: x, kind: 'forgery', need: 1, gap: 0 }));
  rows[3].gap = 1; assert.equal(progressOf(db, rows), 1 - 27 / 40);
  assert.equal(progressOf(db, []), 1);
});
test('舊版資料（schema 1）遷移後不遺失', () => {
  const a = char('安娜').id, b = char('愛彌斯').id;
  const old = { schema: 1, updatedAt: now, inventory: { 2: 100 }, owned: { [a]: { chain: 2 } }, plans: { [a]: { current: { level: 20 }, target: MAX, weapon: null }, [b]: { target: MAX } }, activeChar: a,
    wallet: { astrite: 5, weeklyLeft: 1 }, gacha: { charPity: 20, charGuaranteed: true }, yields: { boss: 4 }, calendar: { marks: { '40-dice': { done: true, hours: 2 } }, custom: [] } };
  const s = sanitize(old, db);
  assert.equal(s.schema, SCHEMA);
  assert.deepEqual([...s.order].sort(), [a, b].sort());
  assert.equal(s.plans[a].current.level, 20); assert.equal(s.owned[a].chain, 2); assert.equal(s.inventory[2], 100);
  assert.equal(s.wallet.weeklyLeft, 1); assert.equal(s.wallet.weeklyAt, now); assert.equal(s.yields.boss, 4);
  assert.deepEqual(s.calendar.marks['40-dice'], { done: true, hours: 2 }); assert.equal(s.gacha.charGuaranteed, true);
  assert.deepEqual(sanitize(JSON.parse(JSON.stringify(s)), db), s);
  assert.deepEqual(sanitize({ schema: 1 }, db), emptyState()); // 缺欄位補預設
});
test('優先序清理：未知、重複與缺漏', () => {
  const s = make(['安娜', '愛彌斯']);
  assert.deepEqual(sanitize({ ...s, order: [999, s.order[1], s.order[1]] }, db).order, [s.order[1], s.order[0]]);
});
test('活動分類、每週項目與星聲合計', () => {
  const wk = weeklyEvents(now);
  assert.equal(Date.parse(wk[0].start), Date.parse('2026-12-28T04:00+08:00')); assert.equal(Date.parse(wk[0].end), Date.parse('2027-01-04T04:00+08:00'));
  assert.notEqual(wk[0].id, weeklyEvents(now + 7 * 864e5)[0].id);
  assert.equal(eventClass(wk[0]), 'cycle');
  const cls = Object.fromEntries(db.events.map((e) => [e.id, eventClass(e)]));
  assert.equal(cls['tower-1207'], 'cycle'); assert.equal(cls['40-matrix'], 'cycle'); assert.equal(cls['40-dice'], 'limited'); assert.equal(cls['40-goldrush'], 'permanent');
  const a = agenda(db.events, {}, now); assert.equal(astriteOf(a.todo), 1500);
  assert.equal(astriteOf(agenda(db.events, { '40-dice': { done: true } }, now).todo), 300);
});
test('背包分類與取得方式齊全', () => {
  for (const m of db.items) { assert.ok(['貨幣', '武器', '資源', '素材'].includes(m.bag), m.name); assert.ok(m.src.length && m.type, m.name); }
  for (const m of db.items.filter((x) => x.kind === 'weekly')) assert.equal(m.src[0], 'weekly');
});
