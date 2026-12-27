// 多目標規劃：依優先序分配同一份庫存、換算場數，並逐場排出刷取順序與各目標完成日。純函式。
import { DAY, planSteps, totalNeeds, resolve, estimate, expToBottles, nextWeeklyReset } from './calc.js';

const TZ = 8 * 3600000, H4 = 4 * 3600000;
export const EXP_KINDS = ['roleExp', 'weaponExp'];
const TASK_ORDER = ['weekly', 'boss', 'roleExp', 'weaponExp', 'forgery', 'shell'];

// 遊戲日與週都以 UTC+8 04:00 換日
export const dayStart = (t) => Math.floor((t + TZ - H4) / DAY) * DAY - TZ + H4;
export const weekStart = (t) => nextWeeklyReset(t) - 7 * DAY;

// 週本剩餘次數的唯一來源：沒填用預設；填寫後過了週重置就自動回滿。
export function weeklyInfo(db, state, now) {
  const max = db.system.weeklyLimit, { weeklyLeft: v, weeklyAt } = state.wallet;
  if (v === null) return { left: max, max, source: 'default' };
  if ((weeklyAt || 0) < weekStart(now)) return { left: max, max, source: 'reset' };
  return { left: v, max, source: 'user' };
}

// 每場掉落：使用者自填優先，否則用社群統計的估算值（依聯覺等級對應索拉等階）。
export function yieldsOf(db, state) {
  const { phases } = db.drops, lv = state.profile.unionLevel;
  const phase = lv === null ? phases.at(-1) : phases.filter((p) => p.union <= lv).at(-1) || phases[0];
  const y = state.yields, custom = {}, out = { shell: phase.shell }, n = {};
  for (const k of ['roleExp', 'weaponExp', 'boss', 'weekly']) { custom[k] = y[k] > 0; out[k] = custom[k] ? y[k] : phase[k][0]; n[k] = phase[k][1]; }
  custom.forgery = y.forgery.some((v) => v > 0);
  out.forgery = custom.forgery ? y.forgery.map((v) => v || 0) : phase.forgery[0];
  n.forgery = phase.forgery[1];
  return { values: out, custom, samples: n, phase: phase.phase, assumed: lv === null };
}

const taskKey = (a) => `${a.kind}:${a.ids.join(',')}`;
const addTo = (o, more) => { for (const [k, v] of Object.entries(more)) o[k] = (o[k] || 0) + v; };

// 完成率：以需求量加權；合成鏈各階換算成最低階數量，經驗與貝幣數量級不同，不列入。
export function progressOf(db, rows) {
  const w = new Map(db.chains.flatMap((c) => c.map((id, i) => [id, 3 ** i])));
  let need = 0, gap = 0;
  for (const r of rows) if (r.need && r.kind !== 'shell') { const k = w.get(r.id) || 1; need += r.need * k; gap += Math.min(r.need, r.gap) * k; }
  return need ? 1 - gap / need : 1;
}
const lackOf = (rows, exp) => rows.filter((r) => r.gap).length + EXP_KINDS.filter((k) => exp[k].gap).length;
const kindsOf = (rows, exp) => rows.filter((r) => r.need).length + EXP_KINDS.filter((k) => exp[k].need).length;

export function computeAll(db, state, now) {
  const yields = yieldsOf(db, state), weekly = weeklyInfo(db, state, now);
  const stock = { ...state.inventory }, sum = { items: {}, zones: { role: {}, weapon: {}, skill: {} }, roleExp: 0, weaponExp: 0 };
  const gaps = {}, spent = {}, made = {}, expGap = { roleExp: 0, weaponExp: 0 }, before = new Map();
  const goals = state.order.map((id) => {
    const plan = state.plans[id], steps = planSteps(db, { charId: id, ...plan }), need = totalNeeds(steps);
    const r = resolve(db, need, stock);
    // 庫存依優先序扣除，下一個目標只能用剩下的
    for (const x of r.rows) { stock[x.id] = (stock[x.id] || 0) - x.spent; }
    for (const k of EXP_KINDS) { for (const b of r.exp[k].bottles) stock[b.id] = (stock[b.id] || 0) - b.spent; expGap[k] += r.exp[k].gap; sum[k] += need[k]; }
    addTo(sum.items, need.items);
    for (const z of Object.keys(sum.zones)) addTo(sum.zones[z], need.zones[z]);
    addTo(gaps, Object.fromEntries(r.rows.map((x) => [x.id, x.gap])));
    addTo(spent, Object.fromEntries(r.rows.map((x) => [x.id, x.spent])));
    addTo(made, Object.fromEntries(r.rows.map((x) => [x.id, x.made])));
    // 場數用「前 k 個目標合併」的差額，前一個目標多刷出來的會留給下一個
    const have = (i) => state.inventory[i] || 0;
    const row = (i) => ({ id: i, kind: db.itemById.get(i).kind, need: sum.items[i] || 0, have: have(i), gap: gaps[i] || 0 });
    const chains = db.chains.filter((c) => c.some((i) => sum.items[i])).map((ids) => ({ ids, kind: db.itemById.get(ids[0]).kind, rows: ids.map(row) }));
    const pooled = { rows: Object.keys(sum.items).map((k) => row(Number(k))), chains, exp: { roleExp: { gap: expGap.roleExp }, weaponExp: { gap: expGap.weaponExp } } };
    const tasks = [];
    for (const a of estimate(db, pooled, yields.values).activities) {
      const key = taskKey(a), runs = a.runs === null ? null : a.runs - (before.get(key) || 0);
      if (a.runs !== null) before.set(key, a.runs);
      if (runs !== 0) tasks.push({ ...a, goal: id, runs, plates: runs === null ? null : runs * db.system.cost[a.kind] });
    }
    tasks.sort((a, b) => TASK_ORDER.indexOf(a.kind) - TASK_ORDER.indexOf(b.kind));
    return { id, plan, steps, need, rows: r.rows, exp: r.exp, tasks, lack: lackOf(r.rows, r.exp), kinds: kindsOf(r.rows, r.exp), progress: progressOf(db, r.rows),
      plates: tasks.reduce((s, a) => s + (a.plates || 0), 0), unknown: tasks.filter((a) => a.runs === null), manual: r.rows.filter((x) => ['enemy', 'collect', 'special'].includes(x.kind) && x.gap > 0) };
  });
  const sim = simulate(db, goals, { now, plates: state.wallet.plates || 0, weeklyLeft: weekly.left });
  goals.forEach((g) => { g.finish = sim.finish.get(g.id) ?? null; });
  const all = resolve(db, sum, state.inventory);
  // 合計的缺口必須等於各目標相加（每個目標各自湊整瓶，合併計算可能少算一點溢出）
  for (const k of EXP_KINDS) {
    const m = expToBottles(db.items.filter((x) => x.kind === k), expGap[k]);
    Object.assign(all.exp[k], { gap: expGap[k], missWaste: m.waste, bottles: all.exp[k].bottles.map((b) => ({ ...b, miss: m.counts[b.id] })) });
  }
  const rows = all.rows.map((r) => ({ ...r, gap: gaps[r.id] || 0, spent: spent[r.id] || 0, made: made[r.id] || 0,
    shares: goals.map((g) => { const x = g.rows.find((y) => y.id === r.id); return x?.need ? { id: g.id, need: x.need, got: x.need - x.gap, gap: x.gap } : null; }).filter(Boolean) }));
  const total = { rows, exp: all.exp, need: sum, lack: lackOf(rows, all.exp), kinds: kindsOf(rows, all.exp), progress: progressOf(db, rows),
    plates: goals.reduce((s, g) => s + g.plates, 0), finish: goals.length && goals.every((g) => g.finish !== null) ? Math.max(...goals.map((g) => g.finish)) : null,
    weeklyRuns: goals.flatMap((g) => g.tasks).filter((t) => t.kind === 'weekly').reduce((s, t) => s + (t.runs || 0), 0) };
  return { goals, total, days: sim.days, weekly, yields };
}

// 逐場模擬。週本次數過期就沒了，所以有剩餘次數時先打（仍依目標優先序），其餘依目標優先序。
// 波片連續回復；全部卡在週本時，波片最多存到上限。
export function simulate(db, goals, { now, plates, weeklyLeft }) {
  const { plateMinutes, plateCap, weeklyLimit, cost } = db.system, per = plateMinutes * 60000;
  const finish = new Map(), days = [];
  const queue = goals.flatMap((g) => g.tasks.filter((t) => t.runs).map((t) => ({ ...t, left: t.runs })));
  const blocked = new Set(goals.filter((g) => g.unknown.length).map((g) => g.id));
  for (const g of goals) if (!g.tasks.length) finish.set(g.id, now);
  if (queue.reduce((s, t) => s + t.left, 0) > 50000) return { finish, days };
  const remain = new Map(goals.map((g) => [g.id, queue.filter((t) => t.goal === g.id).reduce((s, t) => s + t.left, 0)]));
  let t = now, p = plates, wk = weeklyLeft, reset = nextWeeklyReset(now);
  const roll = () => { while (t >= reset) { wk = weeklyLimit; reset += 7 * DAY; } };
  for (;;) {
    const open = queue.filter((x) => x.left > 0);
    if (!open.length) break;
    const next = (wk > 0 && open.find((x) => x.kind === 'weekly')) || open.find((x) => x.kind !== 'weekly');
    if (!next) { p = Math.max(p, Math.min(plateCap, p + (reset - t) / per)); t = reset; roll(); continue; }
    const c = cost[next.kind];
    if (p < c) {
      const at = t + (c - p) * per;
      if (at >= reset) { p += (reset - t) / per; t = reset; roll(); continue; } // 等波片時跨過重置，重新挑
      t = at; p = c;
    }
    p -= c; next.left--; if (next.kind === 'weekly') wk--;
    const start = dayStart(t);
    if (days.at(-1)?.start !== start) days.push({ start, runs: [] });
    const d = days.at(-1).runs, same = d.find((x) => x.goal === next.goal && taskKey(x) === taskKey(next));
    if (same) { same.runs++; same.plates += c; } else d.push({ goal: next.goal, kind: next.kind, ids: next.ids, runs: 1, plates: c });
    const n = remain.get(next.goal) - 1; remain.set(next.goal, n);
    if (!n && !blocked.has(next.goal)) finish.set(next.goal, t);
  }
  return { finish, days };
}

// 「已完成」：這個目標實際要從庫存扣掉多少（不受優先序影響，因為素材已經用在它身上）。
export function completion(db, state, id) {
  const r = resolve(db, totalNeeds(planSteps(db, { charId: id, ...state.plans[id] })), state.inventory), deduct = {};
  for (const x of r.rows) if (x.spent) deduct[x.id] = x.spent;
  for (const k of EXP_KINDS) for (const b of r.exp[k].bottles) if (b.spent) deduct[b.id] = b.spent;
  return { deduct, lack: lackOf(r.rows, r.exp), result: r };
}
