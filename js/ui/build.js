import { html, fmt, date, dateTime } from './dom.js';
import { KIND, SOURCES, srcTag, icon, charIcon, itemIcon, numInput, stepper, pill } from './parts.js';
import { normBuild, normLevel, expToBottles, bottlesToExp } from '../core/calc.js';
import { computeAll, dayStart, EXP_KINDS } from '../core/plan.js';

const ORDER = ['boss', 'weekly', 'special', 'forgery', 'enemy', 'collect', 'shell'];
const ZONES = { exp: '經驗與貨幣', role: '共鳴者等級／突破', weapon: '武器', skill: '技能升級' };
const EXP_NAME = { roleExp: '共鳴促劑', weaponExp: '能源核心' };
const pct = (v) => `${Math.floor(v * 100)}%`;
const itemName = (db, id) => db.itemById.get(id).name;
const tiersOf = (db, kind) => db.items.filter((m) => m.kind === kind).sort((a, b) => b.exp - a.exp);
const bottleText = (db, list, key) => list.filter((b) => b[key]).map((b) => `${itemName(db, b.id)} ${fmt(b[key])}`).join('、');
const actName = (db, a) => (a.kind === 'forgery' ? `${itemName(db, a.ids[3])}系列` : a.kind === 'boss' || a.kind === 'weekly' ? itemName(db, a.ids[0]) : KIND[a.kind]);
const place = (db, a) => (a.kind === 'boss' || a.kind === 'weekly' ? db.itemById.get(a.ids[0]).from[0]?.replace(/挑戰獲[得取]$/, '') : '');

// --- 文字報告（網頁複製與命令列共用）---
export function report(db, state, now, id = state.activeChar) {
  const all = computeAll(db, state, now), g = all.goals.find((x) => x.id === id), c = db.charById.get(id), w = db.weaponById.get(g.plan.weapon?.id);
  const L = [`I.R.I.S 養成報告：${c.name}${w ? `＋${w.name}` : ''}`, `資料版本 ${db.meta.gameVersion}，產生時間 ${dateTime(now)}，優先序第 ${all.goals.indexOf(g) + 1}／${all.goals.length}`, '', '【合成後缺口】（庫存已先分配給優先序較前的目標）'];
  for (const k of EXP_KINDS) if (g.exp[k].gap) L.push(`${KIND[k]}：${bottleText(db, g.exp[k].bottles, 'miss')}（還缺 ${fmt(g.exp[k].gap)} 點，需 ${fmt(g.exp[k].need)}）`);
  for (const x of g.rows) if (x.gap) L.push(`${itemName(db, x.id)} ${fmt(x.gap)}（需 ${fmt(x.need)}，可用 ${fmt(x.have)}${x.made ? `，合成 ${fmt(x.made)}` : ''}）`);
  if (L.length === 4) L.push('無，素材已足夠');
  L.push('', '【波片估算】（每場掉落為估算值）');
  for (const a of g.tasks) L.push(`${KIND[a.kind]}${a.ids.length && a.kind !== 'shell' ? `・${actName(db, a)}` : ''}：${a.runs === null ? '無法估算' : `${fmt(a.runs)} 場，${fmt(a.plates)} 波片`}`);
  L.push(`合計 ${fmt(g.plates)} 波片${g.finish !== null ? `，預計完成 ${dateTime(g.finish)}` : ''}`);
  return L.join('\n');
}

// --- 目標設定 ---
function editor(db, id, plan) {
  const c = db.charById.get(id), caps = db.system.phaseCaps;
  const cur = normBuild(plan.current, caps), tar = normBuild(plan.target, caps);
  const pair = (label, fn) => html`<tr><th scope="row">${label}</th><td>${fn('current', cur, '目前')}</td><td>${fn('target', tar, '目標')}</td></tr>`;
  const level = (path, v, label, cp) => { const k = cp.indexOf(v.level); return html`${stepper(`${path}.level`, v.level, 1, cp[cp.length - 1], label)}
    ${k >= 0 && k < cp.length - 1 ? html`<label class="asc"><input type="checkbox" data-act="ascend" data-path="${path}" data-phase="${k}" ${v.phase > k ? html`checked` : ''}>已突破</label>` : ''}`; };
  const w = db.weaponById.get(plan.weapon?.id);
  const wcaps = w ? caps.slice(0, w.breach.length + 1) : [];
  return html`<table class="edit"><thead><tr><td></td><th scope="col">目前</th><th scope="col">目標</th></tr></thead><tbody>
    ${pair('等級', (k, v, l) => level(`plan.${k}`, v, `${l}等級`, caps))}
    ${c.skills.map((s, i) => pair(html`${s.type}<small>${s.name}</small>`, (k, v, l) => stepper(`plan.${k}.skills.${i}`, v.skills[i], 1, 10, `${l}${s.type}`)))}
    ${pair('固有技能', (k, v, l) => stepper(`plan.${k}.inherent`, v.inherent, 0, 2, `${l}固有技能`))}
    ${pair(html`屬性節點<small>內圈</small>`, (k, v, l) => stepper(`plan.${k}.small`, v.small, 0, 4, `${l}內圈節點`))}
    ${pair(html`屬性節點<small>外圈</small>`, (k, v, l) => stepper(`plan.${k}.big`, v.big, 0, 4, `${l}外圈節點`))}
    </tbody></table>
    <div class="weap">${w ? html`${icon(db, 'weapon', w.id, w.name, w.rarity)}<b>${w.name}<small>${w.rarity} 星・${w.weaponType}</small></b>
      <span class="weap-btns"><button type="button" class="btn quiet sm" data-act="pick-weapon">更換武器</button><button type="button" class="btn danger sm" data-act="clear-weapon" aria-label="移除武器">移除</button></span>`
      : html`<button type="button" class="btn quiet wide" data-act="pick-weapon">加入武器（${c.weaponType}）</button>`}</div>
    ${w ? html`<table class="edit"><tbody><tr><th scope="row">武器等級</th>${['current', 'target'].map((k) => html`<td>${level(`plan.weapon.${k}`, normLevel(plan.weapon[k].level, plan.weapon[k].phase, wcaps), k === 'current' ? '目前武器等級' : '目標武器等級', wcaps)}</td>`)}</tr></tbody></table>` : ''}
    <div class="btns"><button type="button" class="btn quiet" data-act="preset" data-id="full">目標全滿</button><button type="button" class="btn quiet" data-act="preset" data-id="six">90 級＋技能 6</button></div>
    <button type="button" class="btn good wide" data-act="complete">已完成</button>`;
}

// --- 素材列。持有量一律綁同一個 inventory，不論出現在哪一區 ---
function matRow(db, state, r, { zone = 'x', zoneNeed = null, uses = 0 } = {}) {
  const m = db.itemById.get(r.id), inv = state.inventory[r.id] || 0, need = zoneNeed ?? r.need, taken = inv - r.have;
  return html`<li class="mat ${r.gap ? '' : 'ok'}" data-key="${zone}-${r.id}">${itemIcon(db, r.id)}
    <div class="m-name"><b>${m.name}</b><span class="tags">${m.src.map((k) => srcTag(k, k === 'weekly' ? `・每週 ${db.system.weeklyLimit} 次` : ''))}${uses > 1 ? html`<span class="shared">共用</span>` : ''}</span>
      <small>${m.from[0] || ''}</small></div>
    <span class="m-num"><i>需要</i>${fmt(need)}${zoneNeed !== null && uses > 1 ? html`<small>總 ${fmt(r.need)}</small>` : ''}</span>
    <label class="m-num"><i>持有</i>${numInput(`inventory.${r.id}`, inv || '', `${m.name} 持有量`)}${!r.shares && taken > 0 ? html`<small>前面目標用 ${fmt(taken)}</small>` : ''}</label>
    <span class="m-num made"><i>合成</i>${r.made ? `+${fmt(r.made)}` : '—'}</span>
    <span class="m-gap">${r.gap ? html`<i>還缺</i>${fmt(r.gap)}` : '足夠'}</span>
    ${r.shares?.length === 1 ? html`<p class="shares"><span>只有 ${db.charById.get(r.shares[0].id).name} 需要</span></p>` : r.shares?.length ? html`<p class="shares">${r.shares.map((s) => html`<span>${db.charById.get(s.id).name} 分到 ${fmt(s.got)}${s.gap ? html`，<b>缺 ${fmt(s.gap)}</b>` : ''}</span>`)}</p>` : ''}</li>`;
}
const matHead = html`<div class="mat-head" aria-hidden="true"><span>素材</span><span>需要</span><span>持有</span><span>合成</span><span>還缺</span></div>`;
function matList(db, state, rows, key) {
  const short = rows.filter((x) => x.r.gap), ok = rows.filter((x) => !x.r.gap);
  const list = (xs) => html`${matHead}<ul class="mats">${xs.map((x) => matRow(db, state, x.r, { zone: key, zoneNeed: x.need, uses: x.uses }))}</ul>`;
  return html`${short.length ? list(short) : ''}${ok.length ? html`<details class="fold" data-key="ok-${key}"><summary>已足夠（${ok.length}）</summary>${list(ok)}</details>` : ''}`;
}

function expBlock(db, state, kind, e) {
  if (!e.need) return '';
  const top = e.bottles[0];
  return html`<div class="exp ${e.gap ? '' : 'ok'}" data-key="exp-${kind}"><header><b>${KIND[kind]}</b>${srcTag('plate')}<strong>${e.gap ? html`還缺約 ${fmt(Math.ceil(e.gap / top.exp))} 瓶${itemName(db, top.id)}` : '足夠'}</strong></header>
    <ul class="bottles">${e.bottles.map((b) => html`<li data-key="b${b.id}">${itemIcon(db, b.id)}<b>${itemName(db, b.id)}<small>${fmt(b.exp)}／瓶</small></b>
      <label><i>持有</i>${numInput(`inventory.${b.id}`, state.inventory[b.id] || '', `${itemName(db, b.id)} 持有量`)}</label>
      <span><i>會用掉</i>${fmt(b.spent)}</span><span class="miss ${b.miss ? '' : 'zero'}"><i>還缺</i>${fmt(b.miss)}</span></li>`)}</ul>
    <p class="fine">${e.gap ? `還缺的換算由大到小取整，補滿後溢出 ${fmt(e.missWaste)} 點。` : `溢出 ${fmt(e.waste)} 點。`}點數：需要 ${fmt(e.need)}，可用 ${fmt(e.have)}，還缺 ${fmt(e.gap)}。</p></div>`;
}

export function converter(db, conv) {
  const tiers = tiersOf(db, conv.kind), a = expToBottles(tiers, conv.exp || 0), total = bottlesToExp(tiers, conv.counts);
  return html`<details class="fold" data-key="conv"><summary>經驗換算小工具</summary>
    <div class="pills">${EXP_KINDS.map((k) => pill('conv-kind', k, conv.kind === k, `${EXP_NAME[k]}（${KIND[k]}）`))}</div>
    <div class="conv"><section><h4>經驗值 → 瓶數</h4><label>經驗值${numInput('conv.exp', conv.exp || '', '要換算的經驗值')}</label>
      <ul>${tiers.map((b) => html`<li>${itemIcon(db, b.id)}<span>${b.name}</span><b>${fmt(a.counts[b.id])}</b></li>`)}</ul><p class="fine">溢出 ${fmt(a.waste)} 點</p></section>
    <section><h4>瓶數 → 經驗值</h4><ul>${tiers.map((b) => html`<li>${itemIcon(db, b.id)}<span>${b.name}</span>${numInput(`conv.counts.${b.id}`, conv.counts[b.id] || '', `${b.name} 瓶數`)}</li>`)}</ul>
      <p class="conv-sum">總經驗 <b>${fmt(total)}</b></p></section></div></details>`;
}

// --- 依用途分區 ---
function zones(db, state, res, ui, isTotal) {
  const { rows, need, exp } = res, by = new Map(rows.map((r) => [r.id, r]));
  const usesOf = (id) => Object.values(need.zones).filter((z) => z[id]).length;
  const pass = (id) => !ui.src || db.itemById.get(id).src.includes(ui.src);
  const sorted = (ids) => ids.map(Number).sort((a, b) => ORDER.indexOf(by.get(a).kind) - ORDER.indexOf(by.get(b).kind) || a - b);
  const zoneIds = (z) => sorted(Object.keys(need.zones[z]).filter((id) => Number(id) !== 2));
  const shell = by.get(2), expNeed = EXP_KINDS.filter((k) => exp[k].need);
  const lacks = Object.fromEntries(['role', 'weapon', 'skill'].map((z) => { const ids = zoneIds(z); return [z, [ids.filter((id) => by.get(id).gap).length, ids.length]]; }));
  lacks.exp = [expNeed.filter((k) => exp[k].gap).length + (shell?.gap ? 1 : 0), expNeed.length + (shell?.need ? 1 : 0)];
  const worst = Math.max(...Object.values(lacks).map((x) => x[0]));
  const sharedRows = sorted(Object.keys(need.items)).filter((id) => id !== 2 && usesOf(id) > 1 && pass(id)).map((id) => ({ r: by.get(id) }));
  const extra = rows.filter((r) => !r.need && pass(r.id)).map((r) => ({ r }));
  const section = (z, body) => (lacks[z][1] ? html`<section class="zone" id="zone-${z}" data-key="zone-${z}"><h3>${ZONES[z]}<small>${lacks[z][0] ? html`還缺 <b>${lacks[z][0]}</b>／${lacks[z][1]} 種` : `${lacks[z][1]} 種都足夠`}</small></h3>${body}</section>` : '');
  const empty = html`<p class="fine">這一區沒有符合篩選的素材。</p>`;
  const zoneBody = (z) => { const xs = zoneIds(z).filter(pass).map((id) => ({ r: by.get(id), need: need.zones[z][id], uses: usesOf(id) })); return xs.length ? matList(db, state, xs, `${z}${isTotal ? 't' : ''}`) : empty; };
  const shellBy = shell ? Object.entries(need.zones).filter(([, v]) => v[2]).map(([k, v]) => `${ZONES[k]} ${fmt(v[2])}`).join('、') : '';
  return html`<nav class="zone-nav" aria-label="各區缺口">${Object.keys(ZONES).filter((z) => lacks[z][1]).map((z) => html`<button type="button" data-act="goto" data-id="zone-${z}" class="${lacks[z][0] && lacks[z][0] === worst ? 'worst' : ''}"><span>${ZONES[z]}</span><b>${lacks[z][0] ? `缺 ${lacks[z][0]} 種` : '足夠'}</b></button>`)}</nav>
    <div class="pills" role="group" aria-label="依取得方式篩選">${pill('src', '', !ui.src, '全部來源')}${Object.keys(SOURCES).map((k) => pill('src', k, ui.src === k, html`${srcTag(k)}`))}</div>
    ${section('exp', !ui.src || ui.src === 'plate' ? html`${expNeed.map((k) => expBlock(db, state, k, exp[k]))}
      ${shell?.need ? html`${matHead}<ul class="mats">${matRow(db, state, shell, { zone: 'exp' })}</ul><p class="fine">貝幣用途：${shellBy}。</p>` : ''}${converter(db, ui.conv)}` : empty)}
    ${['role', 'weapon', 'skill'].map((z) => section(z, zoneBody(z)))}
    ${sharedRows.length ? html`<details class="fold" data-key="zone-shared"><summary>共用素材總計：還缺 ${sharedRows.filter((x) => x.r.gap).length}／${sharedRows.length} 種</summary><p class="fine">被兩區以上使用的素材，合併後的總需求、持有與缺口。</p>${matHead}<ul class="mats">${sharedRows.map((x) => matRow(db, state, x.r, { zone: 'sum' }))}</ul></details>` : ''}
    ${extra.length ? html`<details class="fold" data-key="extra"><summary>可用來合成的低階素材（${extra.length}）</summary>${matHead}<ul class="mats">${extra.map((x) => matRow(db, state, x.r, { zone: 'extra' }))}</ul></details>` : ''}`;
}

// --- 波片 ---
const PLATE_GROUPS = [['weekly', ['weekly']], ['boss', ['boss']], ['sim', ['roleExp', 'weaponExp', 'shell']], ['forgery', ['forgery']]];
const GROUP_NAME = { weekly: '戰歌重奏（週本）', boss: '討伐強敵', sim: '模擬訓練場', forgery: '凝素領域' };
function merge(tasks) {
  const m = new Map();
  for (const t of tasks) { const k = `${t.kind}:${t.ids}`, o = m.get(k); if (o) { o.runs = o.runs === null || t.runs === null ? null : o.runs + t.runs; o.plates = (o.plates || 0) + (t.plates || 0); } else m.set(k, { ...t }); }
  return [...m.values()];
}
function weeklyText(all) {
  const { left, max, source } = all.weekly;
  return source === 'default' ? `本週剩餘未填，以預設 ${max} 次估算` : source === 'reset' ? `已過週重置，本週剩 ${max} 次` : `本週剩 ${left} 次`;
}
function today(db, state, all, now, only) {
  const day = all.days.find((d) => d.start === dayStart(now)), runs = merge((day?.runs || []).filter((r) => !only || r.goal === only));
  const rest = all.goals.filter((g) => !only || g.id === only).flatMap((g) => g.tasks).filter((t) => t.kind === 'weekly').reduce((s, t) => s + (t.runs || 0), 0);
  return html`<div class="today"><section><h4>今天刷什麼<small>到明早 04:00</small></h4>${runs.length ? html`<ul>${runs.map((r) => html`<li>${r.ids.length ? itemIcon(db, r.ids.at(-1)) : itemIcon(db, tiersOf(db, r.kind)[0].id)}<span>${actName(db, r)}<small>${KIND[r.kind]}${place(db, r) ? `・${place(db, r)}` : ''}</small></span><b>${r.runs} 場<small>${r.plates} 波片</small></b></li>`)}</ul>` : html`<p class="fine">${all.total.plates ? '今天的波片排給優先序較前的目標，或還在等回復、等重置。' : '沒有需要花波片的項目。'}</p>`}${state.wallet.plates === null ? html`<p class="fine">還沒填目前的結晶波片，先從 0 點開始算。<a href="#/profile">在個人頁填寫</a></p>` : ''}</section>
    ${rest ? html`<section><h4>要等重置的</h4><p>${rest > all.weekly.left ? html`週本共需 <b>${rest}</b> 場，扣掉本週可打的，還有 <b>${rest - all.weekly.left}</b> 場要等每週一 04:00 重置。` : html`週本共需 <b>${rest}</b> 場，本週次數就夠。`}</p><p class="fine">${weeklyText(all)}</p></section>` : ''}</div>`;
}
function plates(db, state, all, tasks, now, only) {
  const y = all.yields, runs = merge(tasks);
  if (!runs.length) return html`<h3 class="big">波片估算</h3><p>不需要再花波片。</p>`;
  return html`<h3 class="big">波片估算<small>每場掉落為估算值</small></h3>${today(db, state, all, now, only)}
    <div class="acts">${PLATE_GROUPS.map(([g, kinds]) => { const xs = runs.filter((r) => kinds.includes(r.kind)); if (!xs.length) return ''; return html`<section data-key="g-${g}"><h4>${srcTag(g === 'weekly' ? 'weekly' : 'plate')}${GROUP_NAME[g]}<b>${fmt(xs.reduce((s, a) => s + (a.plates || 0), 0))} 波片</b></h4>
      <ul>${xs.map((a) => html`<li><span>${actName(db, a)}${place(db, a) ? html`<small>${place(db, a)}</small>` : ''}</span><span>${a.runs === null ? '無法估算' : `${fmt(a.runs)} 場`}</span><span>${a.runs === null ? '—' : fmt(a.plates)}</span></li>`)}</ul>
      ${g === 'weekly' ? html`<p class="fine">每週最多領 ${all.weekly.max} 次，週一 04:00 重置。${weeklyText(all)}，<a href="#/profile">在個人頁填寫</a>。</p>` : ''}</section>`; })}</div>
    ${yieldsForm(db, state, y)}`;
}
function yieldsForm(db, state, y) {
  const f = (k, l) => html`<label>${l}${numInput(`yields.${k}`, state.yields[k], `${l}每場平均`, { decimal: true, ph: String(db.drops.phases.find((p) => p.phase === y.phase)[k][0]) })}<small>${y.custom[k] ? '使用你的數字' : `估算，樣本 ${fmt(y.samples[k])} 場`}</small></label>`;
  const fd = db.drops.phases.find((p) => p.phase === y.phase).forgery[0];
  return html`<details class="fold yields" data-key="yields"><summary>每場平均掉落（估算依據）</summary>
    <p class="fine">預設採索拉等階 ${y.phase} 的社群統計${y.assumed ? '（個人頁還沒填聯覺等級，先以最高等階計）' : ''}，來源 <a href="${db.drops.meta.source.url}" target="_blank" rel="noopener">${db.drops.meta.source.name}</a>。${db.drops.meta.note}填入自己的實測平均就會改用你的數字。貝幣副本固定 ${fmt(y.values.shell)}，取自遊戲資料。</p>
    <div class="fields">${f('roleExp', '共鳴者經驗（點）')}${f('weaponExp', '武器經驗（點）')}${f('boss', '討伐強敵素材（個）')}${f('weekly', '週本素材（個）')}</div>
    <fieldset class="fields"><legend>凝素領域（個）<small>${y.custom.forgery ? '使用你的數字，沒填的階級以 0 計' : `估算，樣本 ${fmt(y.samples.forgery)} 場`}</small></legend>${['二星', '三星', '四星', '五星'].map((n, i) => html`<label>${n}${numInput(`yields.forgery.${i}`, state.yields.forgery[i], `凝素${n}每場平均`, { decimal: true, ph: String(fd[i]) })}</label>`)}</fieldset></details>`;
}
const method = (db) => html`<p class="fine">貝幣：角色經驗 ×${db.system.roleShellPerExp}、武器經驗 ×${db.system.weaponShellPerExp}。庫存依優先序扣給前面的目標。場數以期望值計，不計副本同時掉落的其他素材。排程逐場模擬：波片每 ${db.system.plateMinutes} 分鐘回復 1 點、隨到隨用；每週的週本次數優先打掉，其餘依目標優先序。完成率以需求量加權，合成鏈各階換算成最低階數量，不含經驗與貝幣。野外採集與敵人掉落不花波片，完成日沒有計入。</p>`;

// --- 頁面 ---
function summary(res, label) {
  const done = !res.lack;
  return html`<div class="sum" role="status"><span class="sum-who">${label}</span><span>${done ? html`<b class="ok">素材足夠</b>` : html`還缺 <b>${res.lack}</b> 種`}</span><span>波片 <b>${fmt(res.plates)}</b></span>
    <span>${done || !res.plates ? '' : html`完成 <b>${res.finish === null ? '無法估算' : date(res.finish)}</b>`}</span><span class="sum-bar" title="完成率"><i style="width:${pct(res.progress)}"></i><b>${pct(res.progress)}</b></span></div>`;
}
function overview(db, state, all, now, ui) {
  const week = all.days.slice(0, 7);
  return html`<section class="panel"><h2>優先序與完成日<small>拖曳或用箭頭調整</small></h2><ol class="goals">${all.goals.map((g, i) => { const c = db.charById.get(g.id), w = db.weaponById.get(g.plan.weapon?.id); return html`<li draggable="true" data-drag="${g.id}" data-key="g${g.id}">
      <span class="grip" aria-hidden="true">⠿</span><span class="rank">${i + 1}</span>${charIcon(db, g.id)}<button type="button" class="goal-name" data-act="activate" data-id="${g.id}"><b>${c.name}</b><small>${w ? w.name : '沒有武器目標'}</small></button>
      <span class="goal-nums"><span>${g.lack ? html`缺 <b>${g.lack}</b> 種` : '素材足夠'}</span><span>${fmt(g.plates)} 波片</span></span>
      <strong class="goal-date">${g.finish === null ? '無法估算' : g.plates ? html`${date(g.finish)}<small>刷完</small>` : html`<small>${g.lack ? '不需波片' : '可直接養成'}</small>`}</strong>
      <span class="move"><button type="button" class="btn quiet sq" data-act="move" data-id="${g.id}" data-by="-1" ${i ? '' : 'disabled'} aria-label="${c.name} 往前移">↑</button><button type="button" class="btn quiet sq" data-act="move" data-id="${g.id}" data-by="1" ${i < all.goals.length - 1 ? '' : 'disabled'} aria-label="${c.name} 往後移">↓</button></span></li>`; })}</ol>
    ${week.length ? html`<details class="fold" data-key="days"><summary>刷取順序（接下來 ${week.length} 天）</summary><ol class="days">${week.map((d) => html`<li><b>${date(d.start)}</b><span>${d.runs.map((r) => html`<span class="run">${itemIcon(db, r.ids.length ? r.ids.at(-1) : tiersOf(db, r.kind)[0].id)}<span>${actName(db, r)} ×${r.runs}<small>${db.charById.get(r.goal).name}</small></span></span>`)}</span></li>`)}</ol></details>` : ''}</section>
    <section class="result"><h2>全部目標合計<small>共需 ${all.total.kinds} 種</small></h2>${zones(db, state, all.total, ui, true)}
      ${plates(db, state, all, all.goals.flatMap((g) => g.tasks), now)}<details class="fold" data-key="how"><summary>計算方式</summary>${method(db)}</details></section>`;
}
function single(db, state, all, g, now, ui) {
  const c = db.charById.get(g.id);
  return html`<div class="build"><section class="panel who"><header>${charIcon(db, g.id)}<div><h2>${c.name}</h2><p>${c.rarity} 星・${c.element}・${c.weaponType}</p></div>
      <button type="button" class="btn danger" data-act="remove-plan" aria-label="移除目標 ${c.name}">移除</button></header>${editor(db, g.id, g.plan)}</section>
    <section class="result"><h2>${!g.kinds ? '目標與目前相同，沒有需要的素材' : g.lack ? html`還缺 <b>${g.lack}</b> 種素材<small>共需 ${g.kinds} 種，已計入合成</small>` : html`素材已足夠<small>共 ${g.kinds} 種</small>`}</h2>
      ${g.kinds ? html`${zones(db, state, g, ui)}${plates(db, state, all, g.tasks, now, g.id)}
      ${g.manual.length ? html`<p class="finish">另有 ${g.manual.length} 種素材靠野外採集、敵人掉落或活動取得，不計入波片與完成日。</p>` : ''}
      <details class="fold" data-key="steps"><summary>計算過程（${g.steps.length} 步）</summary><ul class="steps">${g.steps.map((s) => html`<li><b>${s.label}</b><span>${[s.roleExp && `共鳴者經驗 ${fmt(s.roleExp)}`, s.weaponExp && `武器經驗 ${fmt(s.weaponExp)}`, ...s.cost.map(([id, q]) => `${itemName(db, id)} ${fmt(q)}`)].filter(Boolean).join('、')}</span></li>`)}</ul>${method(db)}</details>
      <button type="button" class="btn quiet" data-act="copy-report">複製文字報告</button>` : ''}</section></div>`;
}

export function build({ db, state, now, ui }) {
  const ids = state.order, isAll = ui.view === 'all' && ids.length > 1;
  const strip = html`<div class="strip">${ids.length > 1 ? html`<button type="button" class="chip all ${isAll ? 'on' : ''}" aria-pressed="${isAll}" data-act="view-all">全部目標<small>${ids.length}</small></button>` : ''}
    ${ids.map((id, i) => html`<button type="button" class="chip ${!isAll && id === state.activeChar ? 'on' : ''}" aria-pressed="${!isAll && id === state.activeChar}" data-act="activate" data-id="${id}" data-key="p${id}">${charIcon(db, id)}<span>${ids.length > 1 ? html`<small>${i + 1}</small> ` : ''}${db.charById.get(id).name}</span></button>`)}
    <button type="button" class="btn" data-act="pick-char">${ids.length ? '加入共鳴者' : '選擇共鳴者'}</button></div>`;
  const page = (body, bar = '') => html`<div class="page"><div class="page-head"><h1>養成計算</h1></div>${strip}${bar}${body}</div>`;
  if (!ids.length) return page(html`<p class="empty">選一名共鳴者，設定目前與目標等級，就會列出素材缺口與所需波片。</p>`);
  const all = computeAll(db, state, now), g = all.goals.find((x) => x.id === state.activeChar);
  return isAll ? page(overview(db, state, all, now, ui), summary(all.total, '全部目標')) : page(single(db, state, all, g, now, ui), summary(g, db.charById.get(g.id).name));
}
