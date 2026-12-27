// 養成計算核心：純函式，不碰畫面與儲存。同樣輸入永遠得到同樣輸出。

export const SHELL = 2;
export const DAY = 86400000;
const TZ = 8 * 3600000; // 伺服器時間以 UTC+8 計

const int = (v, lo, hi, dflt = lo) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

// 等級與突破階必須相容：20 級可以是未突破或已突破，21 級一定已突破。
export function normLevel(level, phase, caps) {
  const lv = int(level, 1, caps[caps.length - 1]);
  const min = caps.findIndex((c) => lv <= c);
  const max = lv === caps[min] && min < caps.length - 1 ? min + 1 : min;
  return { level: lv, phase: int(phase, min, max, min) };
}

export const EMPTY_BUILD = { level: 1, phase: 0, skills: [1, 1, 1, 1, 1], inherent: 0, small: 0, big: 0 };

export function normBuild(b, caps) {
  const s = { ...EMPTY_BUILD, ...(b || {}) };
  return {
    ...normLevel(s.level, s.phase, caps),
    skills: EMPTY_BUILD.skills.map((_, i) => int(s.skills?.[i], 1, 10)),
    inherent: int(s.inherent, 0, 2), small: int(s.small, 0, 4), big: int(s.big, 0, 4),
  };
}

// 目標不可低於目前
export function raiseTo(target, current) {
  const lower = target.level < current.level;
  return {
    level: Math.max(target.level, current.level),
    phase: lower ? current.phase : Math.max(target.phase, target.level === current.level ? current.phase : 0),
    skills: target.skills.map((v, i) => Math.max(v, current.skills[i])),
    inherent: Math.max(target.inherent, current.inherent),
    small: Math.max(target.small, current.small), big: Math.max(target.big, current.big),
  };
}

const sumRange = (arr, from, to) => { let s = 0; for (let l = from + 1; l <= to; l++) s += arr[l]; return s; };
const times = (cost, n) => cost.map(([id, q]) => [id, q * n]);

// 回傳逐項明細；總需求由明細加總，兩者不可能不一致。
export function planSteps(db, plan) {
  const caps = db.system.phaseCaps;
  const steps = [];
  let zone = 'role'; // 用途分區：role 等級與突破、skill 技能、weapon 武器
  const push = (label, cost, exp) => { if (cost.length || exp) steps.push({ zone, label, cost, ...(exp || {}) }); };
  const shellFor = (exp, rate) => [[SHELL, Math.ceil(exp * rate - 1e-6)]];

  const c = db.charById.get(plan.charId);
  if (c) {
    const a = normBuild(plan.current, caps);
    const b = raiseTo(normBuild(plan.target, caps), a);
    const exp = sumRange(db.levels.role, a.level, b.level);
    if (exp) push(`角色等級 ${a.level} → ${b.level}`, shellFor(exp, db.system.roleShellPerExp), { roleExp: exp });
    for (let p = a.phase; p < b.phase; p++) push(`角色突破 ${p} → ${p + 1} 階`, c.breach[p]);
    zone = 'skill';
    c.skills.forEach((s, i) => {
      for (let l = a.skills[i]; l < b.skills[i]; l++) push(`${s.type} ${l} → ${l + 1}`, s.costs[l - 1]);
    });
    for (let i = a.inherent; i < b.inherent; i++) push(`固有技能「${c.inherent[i].name}」`, c.inherent[i].cost);
    if (b.small > a.small) push(`屬性節點（內圈）×${b.small - a.small}`, times(c.nodeSmall, b.small - a.small));
    if (b.big > a.big) push(`屬性節點（外圈）×${b.big - a.big}`, times(c.nodeBig, b.big - a.big));
  }
  const w = db.weaponById.get(plan.weapon?.id);
  if (w) {
    zone = 'weapon';
    const wcaps = caps.slice(0, w.breach.length + 1);
    const a = normLevel(plan.weapon.current?.level, plan.weapon.current?.phase, wcaps);
    let b = normLevel(plan.weapon.target?.level, plan.weapon.target?.phase, wcaps);
    if (b.level < a.level || (b.level === a.level && b.phase < a.phase)) b = a;
    const exp = sumRange(db.levels.weapon[w.rarity], a.level, b.level);
    if (exp) push(`武器等級 ${a.level} → ${b.level}`, shellFor(exp, db.system.weaponShellPerExp), { weaponExp: exp });
    for (let p = a.phase; p < b.phase; p++) push(`武器突破 ${p} → ${p + 1} 階`, w.breach[p]);
  }
  return steps;
}

export function totalNeeds(steps) {
  const need = { items: {}, zones: { role: {}, weapon: {}, skill: {} }, roleExp: 0, weaponExp: 0 };
  for (const s of steps) {
    need.roleExp += s.roleExp || 0;
    need.weaponExp += s.weaponExp || 0;
    const z = need.zones[s.zone];
    for (const [id, q] of s.cost) { need.items[id] = (need.items[id] || 0) + q; z[id] = (z[id] || 0) + q; }
  }
  return need;
}

// 3 合 1：由低階往高階，只動用「扣掉自身需求後」的剩餘。
export function resolveChain(chain, need, have) {
  let made = 0;
  return chain.map((id, i) => {
    const n = need[id] || 0, h = have[id] || 0;
    const avail = h + made;
    const spare = Math.max(0, avail - n);
    const used = i < chain.length - 1 ? Math.floor(spare / 3) * 3 : 0;
    const row = { id, need: n, have: h, made, used, gap: Math.max(0, n - avail) };
    made = used / 3;
    return row;
  });
}

// 只合成真正用得到的量，算出每一階實際動用多少庫存（spent）。缺口與 resolveChain 相同。
export function settleChain(rows) {
  let out = 0; // 上一階合成要消耗的本階數量
  return rows.map((r) => r).reverse().map((r) => {
    const want = r.need + out;
    const made = Math.min(r.made, Math.max(0, want - r.have));
    const row = { ...r, made, used: out, spent: Math.min(r.have, want) };
    out = made * 3;
    return row;
  }).reverse();
}

// 經驗瓶：由大到小扣持有的瓶子；最後不足一瓶的餘數用最小的剩餘瓶補上，多出來的算浪費。
export function spendBottles(tiers, need, have) {
  const list = [...tiers].sort((a, b) => b.exp - a.exp);
  let rem = need, waste = 0;
  const spent = list.map((b) => { const n = Math.min(have[b.id] || 0, Math.floor(rem / b.exp)); rem -= n * b.exp; return n; });
  if (rem > 0) {
    for (let i = list.length - 1; i >= 0; i--) {
      if ((have[list[i].id] || 0) > spent[i]) { spent[i]++; waste = list[i].exp - rem; rem = 0; break; }
    }
  }
  const miss = expToBottles(tiers, rem);
  return { gap: rem, waste, missWaste: miss.waste,
    bottles: list.map((b, i) => ({ id: b.id, exp: b.exp, have: have[b.id] || 0, spent: spent[i], miss: miss.counts[b.id] })) };
}
export function expToBottles(tiers, exp) {
  const list = [...tiers].sort((a, b) => b.exp - a.exp), counts = {};
  let rem = Math.max(0, exp);
  list.forEach((b, i) => { counts[b.id] = i === list.length - 1 ? Math.ceil(rem / b.exp) : Math.floor(rem / b.exp); rem -= counts[b.id] * b.exp; });
  return { counts, waste: rem < 0 ? -rem : 0 };
}
export const bottlesToExp = (tiers, counts) => tiers.reduce((s, b) => s + b.exp * (counts[b.id] || 0), 0);

export function resolve(db, need, inventory) {
  const have = inventory || {};
  const rows = [];
  const chained = new Set();
  const chains = [];
  for (const ch of db.chains) {
    if (!ch.some((id) => need.items[id])) continue;
    const r = settleChain(resolveChain(ch, need.items, have));
    ch.forEach((id) => chained.add(id));
    chains.push({ ids: ch, kind: db.itemById.get(ch[0]).kind, rows: r });
    rows.push(...r);
  }
  for (const [k, n] of Object.entries(need.items)) {
    const id = Number(k);
    if (chained.has(id)) continue;
    const h = have[id] || 0;
    rows.push({ id, need: n, have: h, made: 0, used: 0, spent: Math.min(n, h), gap: Math.max(0, n - h) });
  }
  const exp = {};
  for (const kind of ['roleExp', 'weaponExp']) {
    const tiers = db.items.filter((m) => m.kind === kind);
    exp[kind] = { need: need[kind], have: bottlesToExp(tiers, have), ...spendBottles(tiers, need[kind], have) };
  }
  return { rows: rows.map((r) => ({ ...r, kind: db.itemById.get(r.id).kind })), chains, exp };
}

// 每場平均掉落 avg（四階）下，補滿整條鏈所需場數。以期望值計，合成按 3:1 連續換算。
export function chainRuns(rows, avg) {
  if (rows.every((r) => r.gap === 0)) return 0;
  if (!avg || avg.length !== 4 || !avg.some((v) => v > 0)) return null;
  const ok = (n) => {
    let carry = 0;
    for (let i = 0; i < rows.length; i++) {
      const left = rows[i].have + avg[i] * n + carry - rows[i].need;
      if (left < -1e-9) return false;
      carry = left / 3;
    }
    return true;
  };
  let hi = 1;
  while (!ok(hi)) { hi *= 2; if (hi > 1e6) return null; }
  let lo = 0;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ok(mid)) hi = mid; else lo = mid; }
  return hi;
}

const single = (gap, avg) => (gap === 0 ? 0 : avg > 0 ? Math.ceil(gap / avg - 1e-9) : null);

// yields：每場平均掉落，由使用者依實測填寫；沒填就回傳 runs:null，不猜。
export function estimate(db, result, yields = {}) {
  const { cost, shellPerRun } = db.system;
  const y = yields || {};
  const out = [];
  const add = (kind, ids, runs) => { if (runs !== 0) out.push({ kind, ids, runs, plates: runs === null ? null : runs * cost[kind] }); };
  add('roleExp', [], single(result.exp.roleExp.gap, y.roleExp));
  add('weaponExp', [], single(result.exp.weaponExp.gap, y.weaponExp));
  for (const r of result.rows) {
    if (r.kind === 'shell') add('shell', [r.id], single(r.gap, y.shell ?? shellPerRun));
    if (r.kind === 'boss') add('boss', [r.id], single(r.gap, y.boss));
    if (r.kind === 'weekly') add('weekly', [r.id], single(r.gap, y.weekly));
  }
  for (const c of result.chains) if (c.kind === 'forgery') add('forgery', c.ids, chainRuns(c.rows, y.forgery));
  const known = out.filter((a) => a.runs !== null);
  return {
    activities: out,
    plates: known.reduce((s, a) => s + a.plates, 0),
    weeklyRuns: known.filter((a) => a.kind === 'weekly').reduce((s, a) => s + a.runs, 0),
    unknown: out.filter((a) => a.runs === null),
    manual: result.rows.filter((r) => ['enemy', 'collect', 'special'].includes(r.kind) && r.gap > 0),
  };
}

// 下一個週一 04:00（UTC+8）
export function nextWeeklyReset(now) {
  const t = new Date(now + TZ - 4 * 3600000);
  const midnight = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  const add = ((8 - t.getUTCDay()) % 7) || 7;
  return midnight + add * DAY + 4 * 3600000 - TZ;
}

// 最早完成時間：波片回復與週本次數兩個限制取較晚者。有未知場數時不給日期。
export function finishDate(db, est, { now, platesNow = 0, weeklyLeft = db.system.weeklyLimit }) {
  if (est.unknown.length) return null;
  const wait = Math.max(0, est.plates - platesNow) * db.system.plateMinutes * 60000;
  const byPlates = now + wait;
  const over = est.weeklyRuns - weeklyLeft;
  const byWeekly = over > 0 ? nextWeeklyReset(now) + (Math.ceil(over / db.system.weeklyLimit) - 1) * 7 * DAY : now;
  return { at: Math.max(byPlates, byWeekly), byPlates, byWeekly, limit: byWeekly > byPlates ? 'weekly' : 'plates' };
}
