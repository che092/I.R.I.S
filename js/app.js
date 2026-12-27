import { buildDb, FILES } from './core/db.js';
import { normBuild, normLevel, raiseTo } from './core/calc.js';
import { computeAll, completion } from './core/plan.js';
import { isWeeklyBoss } from './core/calendar.js';
import * as store from './store.js';
import { html, render, fmt, plain, dateTime } from './ui/dom.js';
import { icon, charIcon, itemIcon, pill } from './ui/parts.js';
import { cover } from './ui/cover.js';
import { build, report } from './ui/build.js';
import { profile, itemSheet, bagItems, avatarId, displayName } from './ui/profile.js';
import { calendar, agendaOf, allEvents, row } from './ui/calendar.js';
import { mountStage, touchIris } from './ui/stage.js';

const $ = (id) => document.getElementById(id);
const PAGES = { '': ['I.R.I.S', cover], build: ['養成計算', build], calendar: ['活動日曆', calendar], profile: ['個人頁', profile] };
const ALIAS = { rover: 'profile' }; // 舊網址
// 只影響畫面、不保存的狀態
const ui = { view: 'one', src: '', evClass: '', bagTab: '資源', bagType: '', bagQ: '', conv: { kind: 'roleExp', exp: 0, counts: {} } };
let db, toastTimer, undo = null;
const route = () => { const r = location.hash.replace(/^#\/?/, ''), k = ALIAS[r] || r; return k in PAGES ? k : ''; };

// undoState：操作前的狀態，附上「復原」按鈕
function toast(msg, undoState = null) {
  undo = undoState;
  render($('toast'), html`<span>${msg}</span>${undo ? html`<button type="button" class="btn sm" data-act="undo">復原</button>` : ''}`);
  $('toast').classList.add('show'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').classList.remove('show'); undo = null; }, undo ? 9000 : 3500);
}

function draw() {
  const r = route(), [title, page] = PAGES[r], s = store.state(), now = Date.now();
  document.title = r ? `${title}｜I.R.I.S` : 'I.R.I.S';
  document.body.dataset.page = r || 'cover';
  render($('nav'), html`<div class="nav"><a class="brand" href="#/">I.R.I.S</a><nav aria-label="主要">${['build', 'calendar'].map((k) => html`<a href="#/${k}" ${k === r ? html`aria-current="page"` : ''}>${PAGES[k][0]}</a>`)}</nav>
    <a class="me" href="#/profile" aria-label="個人頁：${displayName(s)}" ${r === 'profile' ? html`aria-current="page"` : ''}>${charIcon(db, avatarId(db, s))}<span>${displayName(s)}</span></a></div>
    ${store.isTrial() ? html`<div class="banner">試算模式：修改不會保存<button type="button" class="btn sm" data-act="trial">結束並還原</button></div>` : ''}
    ${store.notice.text ? html`<div class="banner warn">${store.notice.text}</div>` : ''}
    ${store.file.status === 'error' || store.file.status === 'paused' ? html`<div class="banner warn">${store.file.status === 'paused' ? '本機檔案同步已暫停' : store.file.error}<button type="button" class="btn sm" data-act="file-resume">重新連線</button></div>` : ''}`);
  render($('app'), page({ db, state: s, now, trial: store.isTrial(), file: store.file, ui }));
  document.documentElement.style.setProperty('--nav', `${$('nav').offsetHeight}px`);
  if (sheet && $('sheet').open) drawSheet();
  mountStage();
}

// --- 小視窗：素材編輯、活動內容、確認、新目標 ---
let sheet = null;
function drawSheet() {
  const s = store.state(), now = Date.now();
  let body = '';
  if (sheet.kind === 'item') body = itemSheet(db, s, sheet.id, computeAll(db, s, now));
  else if (sheet.kind === 'event') {
    const a = agendaOf(db, s, now), r = [...a.todo, ...a.open, ...a.upcoming, ...a.done, ...a.ended].find((x) => x.ev.id === sheet.id);
    body = r ? html`<ul class="evs">${row(db, r, s, now)}</ul><div class="btns"><button type="button" class="btn" data-act="close-sheet">關閉</button></div>` : '';
  } else if (sheet.kind === 'preset') {
    const c = db.charById.get(sheet.id);
    body = html`<header class="sheet-item">${charIcon(db, c.id)}<div><h2>${c.name}</h2><p>要養到什麼程度？之後都能再調整。</p></div></header>
      <div class="choices">${Object.entries(PRESETS).map(([k, p]) => html`<button type="button" data-act="new-plan" data-id="${k}"><b>${p.name}</b><span>${p.note}</span></button>`)}</div>
      <div class="btns"><button type="button" class="btn quiet" data-act="close-sheet">取消</button></div>`;
  } else body = html`<h2>${sheet.title}</h2><div class="confirm">${sheet.body}</div>
      <div class="btns end"><button type="button" class="btn quiet" data-act="close-sheet">取消</button><button type="button" class="btn ${sheet.tone}" data-act="confirm">${sheet.ok}</button></div>`;
  render($('sheet'), html`<div class="sheet">${body}</div>`);
}
function openSheet(s) { sheet = s; $('sheet').replaceChildren(); drawSheet(); if (!$('sheet').open) $('sheet').showModal(); $('sheet').scrollTop = 0; if (s.kind === 'item' && matchMedia('(pointer:fine)').matches) $('sheet').querySelector('.num').select(); }
const closeSheet = () => { flushLive(); $('sheet').close(); };
const ask = (title, body, ok, tone, onOk) => openSheet({ kind: 'confirm', title, body, ok, tone, onOk });

// --- 修改狀態 ---
const caps = () => db.system.phaseCaps;
const val = (v) => { const t = plain(v); return t === '' ? null : Number(t); };
function normPlan(s) {
  const p = s.plans[s.activeChar]; if (!p) return;
  p.current = normBuild(p.current, caps()); p.target = normBuild(p.target, caps());
  const w = p.weapon && db.weaponById.get(p.weapon.id);
  if (w) for (const k of ['current', 'target']) p.weapon[k] = normLevel(p.weapon[k].level, p.weapon[k].phase, caps().slice(0, w.breach.length + 1));
}
// 目前值提高時目標跟著提高；目標不會被調到低於目前
function lift(s) {
  const p = s.plans[s.activeChar]; if (!p) return;
  normPlan(s); p.target = raiseTo(p.target, p.current);
  if (p.weapon) { const { current: a, target: b } = p.weapon; if (b.level < a.level || (b.level === a.level && b.phase < a.phase)) p.weapon.target = { ...a }; }
}
function set(path, raw) {
  const keys = path.split('.');
  if (keys[0] === 'profile' && keys[1] !== 'unionLevel') { store.update((s) => { s.profile[keys[1]] = keys[1] === 'uid' ? plain(raw).replace(/\D/g, '') : String(raw).trim(); }); return; }
  const v = val(raw);
  if (v !== null && !Number.isFinite(v)) return draw(); // 不是數字就還原成原本的值
  if (keys[0] === 'conv') { const n = Math.min(1e9, Math.max(0, Math.floor(v || 0))); if (keys[1] === 'exp') ui.conv.exp = n; else ui.conv.counts[keys[2]] = n; return draw(); }
  store.update((s) => {
    const whole = (max = 1e9) => (v === null || !Number.isFinite(v) ? null : Math.min(max, Math.max(0, Math.floor(v))));
    if (keys[0] === 'inventory') { const n = whole(); if (n) s.inventory[keys[1]] = n; else delete s.inventory[keys[1]]; return; }
    if (keys[0] === 'marks') { (s.calendar.marks[keys[1]] ??= { done: false, hours: null }).hours = v === null ? null : Math.min(999, Math.max(0, v)); return; }
    if (keys[0] === 'yields') { const o = keys[2] ? s.yields.forgery : s.yields; o[keys[2] ?? keys[1]] = v === null || !(v >= 0) ? null : v; return; }
    if (keys[0] === 'profile') { s.profile.unionLevel = whole(80) || null; return; }
    if (keys[0] === 'owned') { s.owned[keys[1]].chain = whole(6); return; }
    if (keys[0] === 'wallet') {
      s.wallet[keys[1]] = whole(keys[1] === 'weeklyLeft' ? db.system.weeklyLimit : 1e9);
      if (keys[1] === 'weeklyLeft') s.wallet.weeklyAt = s.wallet.weeklyLeft === null ? null : Date.now();
      return;
    }
    if (keys[0] === 'gacha') { s.gacha[keys[1]] = whole(79); return; }
    let o = s.plans[s.activeChar];
    for (const k of keys.slice(1, -1)) o = o[k];
    o[keys.at(-1)] = v ?? 0;
    lift(s);
  });
}

// 建立目標時的預設。欄位說明要和數值一致
const PRESETS = {
  full: { name: '全滿', note: '90 級、技能全 10、固有技能與屬性節點全開', target: { level: 90, phase: 6, skills: [10, 10, 10, 10, 10], inherent: 2, small: 4, big: 4 } },
  six: { name: '90 級＋技能 6', note: '技能全 6、固有技能全開，不點屬性節點', target: { level: 90, phase: 6, skills: [6, 6, 6, 6, 6], inherent: 2, small: 0, big: 0 } },
  custom: { name: '自訂', note: '從目前狀態開始，自己填要提高的項目', target: {} },
};
function setTarget(s, key) {
  const p = s.plans[s.activeChar];
  p.target = normBuild(structuredClone(PRESETS[key].target), caps());
  if (p.weapon) p.weapon.target = { level: 90, phase: 6 };
  lift(s);
}

// --- 選擇視窗 ---
let pick = null;
const PICK_TITLE = { char: '選擇共鳴者', owned: '持有的共鳴者', avatar: '選擇頭像' };
function drawPicker() {
  const { kind, q = '', f } = pick, s = store.state();
  const isW = kind === 'weapon', type = isW && db.charById.get(s.activeChar).weaponType;
  const pool = isW ? db.weapons.filter((w) => w.weaponType === type) : db.characters;
  const uniq = (k) => [...new Set(pool.map((c) => c[k]))];
  const list = pool.filter((x) => x.name.includes(q.trim()) && ['element', 'weaponType', 'rarity'].every((k) => !f[k] || String(x[k]) === f[k]) && (!f.owned || s.owned[x.id]));
  const on = (x) => (kind === 'owned' ? !!s.owned[x.id] : isW ? s.plans[s.activeChar].weapon?.id === x.id : kind === 'avatar' ? avatarId(db, s) === x.id : !!s.plans[x.id]);
  const group = (k, label, fmtName = (v) => v) => html`<div class="pills" role="group" aria-label="${label}">${uniq(k).map((v) => pill('filter', `${k}:${v}`, f[k] === String(v), fmtName(v)))}</div>`;
  render($('picker'), html`<div class="pick"><header><h2>${PICK_TITLE[kind] || `選擇${type}`}<small>${list.length}／${pool.length}</small></h2><button type="button" class="btn quiet" data-act="close">${kind === 'owned' ? '完成' : '關閉'}</button></header>
    <div class="pick-tools"><input type="search" placeholder="搜尋名稱" aria-label="搜尋名稱" value="${q}" data-search>
      ${isW ? group('rarity', '稀有度', (v) => `${v} 星`) : html`${group('element', '屬性')}${group('weaponType', '武器類型')}<div class="pills">${uniq('rarity').map((v) => pill('filter', `rarity:${v}`, f.rarity === String(v), `${v} 星`))}${kind === 'owned' ? '' : pill('filter', 'owned:1', f.owned, '只看持有')}</div>`}</div>
    <ul class="grid">${list.map((x) => html`<li data-key="k${x.id}"><button type="button" data-act="choose" data-id="${x.id}" class="${on(x) ? 'on' : ''}" aria-pressed="${on(x)}">${icon(db, isW ? 'weapon' : 'role', x.id, x.name, x.rarity)}<span>${x.name}</span></button></li>`)}</ul>
    ${list.length ? '' : html`<p class="empty">${f.owned && !Object.keys(s.owned).length ? '還沒有登記持有的共鳴者，可以在個人頁編輯。' : '沒有符合的結果。'}</p>`}</div>`);
}
function openPicker(kind) { pick = { kind, f: {} }; drawPicker(); $('picker').showModal(); $('picker').querySelector('[data-search]').value = ''; $('picker').scrollTop = 0; }
function choose(id) {
  if (pick.kind === 'owned') { store.update((s) => { if (s.owned[id]) delete s.owned[id]; else s.owned[id] = { chain: null }; }); drawPicker(); return; }
  $('picker').close();
  if (pick.kind === 'char' && !store.state().plans[id]) return openSheet({ kind: 'preset', id });
  ui.view = 'one';
  store.update((s) => {
    if (pick.kind === 'char') s.activeChar = id;
    else if (pick.kind === 'avatar') s.profile.avatar = id;
    else { const top = caps()[db.weaponById.get(id).breach.length]; s.plans[s.activeChar].weapon = { id, current: { level: 1, phase: 0 }, target: { level: top, phase: 6 } }; normPlan(s); }
  });
}
function reorder(id, to) { store.update((s) => { const o = s.order.filter((x) => x !== id); o.splice(Math.max(0, to), 0, id); s.order = o; }); }
const names = (o) => Object.entries(o).map(([id, n]) => html`<li>${itemIcon(db, Number(id))}<span>${db.itemById.get(Number(id)).name}</span><b>−${fmt(n)}</b></li>`);

const ACT = {
  iris: (e, ev) => touchIris(ev),
  step: (e) => set(e.dataset.path, e.dataset.to),
  activate: (e) => { ui.view = 'one'; store.update((s) => { s.activeChar = Number(e.dataset.id); }); scrollTo(0, 0); },
  'view-all': () => { ui.view = 'all'; draw(); },
  move: (e) => { const id = Number(e.dataset.id); reorder(id, store.state().order.indexOf(id) + Number(e.dataset.by)); },
  src: (e) => { ui.src = ui.src === e.dataset.id ? '' : e.dataset.id; draw(); },
  goto: (e) => { $(e.dataset.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  'conv-kind': (e) => { ui.conv.kind = e.dataset.id; draw(); },
  'ev-class': (e) => { ui.evClass = ui.evClass === e.dataset.id ? '' : e.dataset.id; draw(); },
  event: (e) => openSheet({ kind: 'event', id: e.dataset.id }),
  'bag-tab': (e) => { ui.bagTab = e.dataset.id; ui.bagType = ''; draw(); },
  'bag-type': (e) => { ui.bagType = e.dataset.id; draw(); },
  item: (e) => openSheet({ kind: 'item', id: Number(e.dataset.id) }),
  'item-step': (e) => { flushLive(); const ids = bagItems(db, ui).map((m) => m.id), i = ids.indexOf(sheet.id) + Number(e.dataset.by); openSheet({ kind: 'item', id: ids[(i + ids.length) % ids.length] }); },
  qty: (e) => { flushLive(); set(`inventory.${sheet.id}`, Math.max(0, (store.state().inventory[sheet.id] || 0) + Number(e.dataset.by))); },
  'close-sheet': () => closeSheet(),
  confirm: () => { const f = sheet.onOk; closeSheet(); f(); },
  undo: () => { if (undo) { const u = undo; undo = null; store.update((s) => { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, structuredClone(u)); }); toast('已復原'); } },
  'new-plan': (e) => { const { id } = sheet; closeSheet(); ui.view = 'one'; store.update((s) => { s.plans[id] = { current: normBuild({}, caps()), target: normBuild({}, caps()), weapon: null }; s.order.push(id); s.activeChar = id; setTarget(s, e.dataset.id); }); },
  'pick-char': () => openPicker('char'), 'pick-weapon': () => openPicker('weapon'), 'pick-owned': () => openPicker('owned'), 'pick-avatar': () => openPicker('avatar'),
  close: () => $('picker').close(),
  filter: (e) => { const [k, v] = e.dataset.id.split(':'); pick.f[k] = pick.f[k] === v ? '' : v; drawPicker(); },
  choose: (e) => choose(Number(e.dataset.id)),
  'clear-weapon': () => {
    const s = store.state(), w = db.weaponById.get(s.plans[s.activeChar].weapon.id);
    ask(`移除武器「${w.name}」？`, html`<p>只會移除這個目標的武器規劃，庫存不受影響。</p>`, '移除', 'danger', () => { const old = store.state(); store.update((d) => { d.plans[d.activeChar].weapon = null; }); toast('已移除武器', old); });
  },
  'remove-plan': () => {
    const { activeChar: id } = store.state(), { name } = db.charById.get(id);
    ask(`移除 ${name} 的養成目標？`, html`<p>等級、技能與武器的設定會一併移除，庫存不受影響。</p>`, '移除', 'danger', () => {
      const old = store.state();
      store.update((s) => { delete s.plans[id]; s.order = s.order.filter((x) => x !== id); s.activeChar = s.order[0] ?? null; }); toast(`已移除 ${name}`, old);
    });
  },
  preset: (e) => store.update((s) => setTarget(s, e.dataset.id)),
  complete: () => {
    const s = store.state(), id = s.activeChar, { name } = db.charById.get(id), { deduct, lack } = completion(db, s, id), list = Object.entries(deduct);
    ask(`${name} 已經養成到目標？`, html`<p>「目前」的等級、技能與武器會改成目標值${list.length ? '，並從庫存扣掉以下用量（含合成消耗）：' : '。庫存沒有可扣的素材。'}</p>
      ${lack ? html`<p class="warn-text">帳面上還缺 ${lack} 種素材。缺的部分不會扣成負數，若遊戲裡已經養完，代表庫存數字不是最新，確認後請再核對一次。</p>` : ''}${list.length ? html`<ul class="deduct">${names(deduct)}</ul>` : ''}`, '已完成', 'good', () => {
      const old = store.state();
      store.update((d) => {
        for (const [k, n] of list) { const left = (d.inventory[k] || 0) - n; if (left > 0) d.inventory[k] = left; else delete d.inventory[k]; }
        const p = d.plans[id]; p.current = structuredClone(p.target); if (p.weapon) p.weapon.current = { ...p.weapon.target };
      });
      toast(`${name} 已完成，庫存已更新`, old);
    });
  },
  'copy-report': async () => { try { await navigator.clipboard.writeText(report(db, store.state(), Date.now())); toast('已複製文字報告'); } catch { toast('瀏覽器不允許寫入剪貼簿'); } },
  trial: () => { flushLive(); store.setTrial(!store.isTrial()); },
  export: () => { flushLive(); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([store.exportText()], { type: 'application/json' })); a.download = `iris-account-${new Date(Date.now() + 288e5).toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
  'file-new': () => store.linkFile(false), 'file-open': () => store.linkFile(true), 'file-resume': () => store.resumeFile(), 'file-unlink': () => store.unlinkFile(),
  'del-event': (e) => {
    const { id } = e.dataset, ev = store.state().calendar.custom.find((x) => x.id === id);
    ask(`刪除「${ev.name}」？`, html`<p>只會刪除這個自訂項目。</p>`, '刪除', 'danger', () => { const old = store.state(); store.update((s) => { s.calendar.custom = s.calendar.custom.filter((x) => x.id !== id); delete s.calendar.marks[id]; }); toast('已刪除', old); });
  },
};
const CHANGE = {
  done: (e) => {
    const { id } = e.dataset, ev = allEvents(db, store.state(), Date.now()).find((x) => x.id === id);
    store.update((s) => {
      // 週本完成＝本週剩餘 0 次；取消勾選回到未填
      if (ev && isWeeklyBoss(ev)) { s.wallet.weeklyLeft = e.checked ? 0 : null; s.wallet.weeklyAt = e.checked ? Date.now() : null; return; }
      (s.calendar.marks[id] ??= { done: false, hours: null }).done = e.checked;
    });
  },
  ascend: (e) => store.update((s) => { let o = s.plans[s.activeChar]; for (const k of e.dataset.path.split('.').slice(1)) o = o[k]; o.phase = Number(e.dataset.phase) + (e.checked ? 1 : 0); lift(s); }),
  guaranteed: (e) => store.update((s) => { s.gacha.charGuaranteed = e.checked; }),
  import: async (e) => {
    const f = e.files[0]; e.value = ''; if (!f) return;
    try {
      const next = store.parseBackup(await f.text()), now = store.savedState();
      const count = { 養成目標: (s) => s.order.length, 持有共鳴者: (s) => Object.keys(s.owned).length, 有數量的素材: (s) => Object.keys(s.inventory).length,
        活動完成標記: (s) => Object.values(s.calendar.marks).filter((m) => m.done).length, 活動估時: (s) => Object.values(s.calendar.marks).filter((m) => m.hours).length, 自訂活動: (s) => s.calendar.custom.length };
      ask('用這份備份取代目前的資料？', html`<p>${f.name}${next.profile.nickname ? `，${next.profile.nickname}` : ''}${next.profile.uid ? `（UID ${next.profile.uid}）` : ''}</p>
        <table class="cmp"><thead><tr><th></th><th scope="col">目前</th><th scope="col">備份檔</th></tr></thead><tbody>
        <tr><th scope="row">保存時間</th><td>${now.updatedAt ? dateTime(now.updatedAt) : '—'}</td><td>${next.updatedAt ? dateTime(next.updatedAt) : '沒有記錄'}</td></tr>
        ${Object.entries(count).map(([k, fn]) => html`<tr><th scope="row">${k}</th><td>${fmt(fn(now))}</td><td>${fmt(fn(next))}</td></tr>`)}
        <tr><th scope="row">星聲</th><td>${now.wallet.astrite === null ? '—' : fmt(now.wallet.astrite)}</td><td>${next.wallet.astrite === null ? '—' : fmt(next.wallet.astrite)}</td></tr></tbody></table>
        <p>目前的資料會整份換掉，備份檔沒有的欄位用預設值。${store.isTrial() ? '試算模式也會結束。' : ''}</p>`, '匯入並取代', 'danger', () => { const old = structuredClone(now); store.replaceAll(next); toast('匯入完成', old); });
    } catch (err) { toast(`匯入失敗：${err instanceof SyntaxError ? '檔案不是有效的 JSON' : err.message}`); }
  },
};

// 持有量等整數欄輸入時即時重算（防抖），離開欄位時補上千分位
let live = null;
function flushLive() { if (!live) return; clearTimeout(live.timer); const { path, value } = live; live = null; set(path, value); }
document.addEventListener('click', (ev) => {
  const e = ev.target.closest('button[data-act]'); if (e) ACT[e.dataset.act]?.(e, ev);
  if (ev.target === $('picker')) $('picker').close();
  if (ev.target === $('sheet')) closeSheet();
});
$('sheet').addEventListener('close', () => { sheet = null; });
document.addEventListener('focusin', (ev) => { const e = ev.target; if (e.matches?.('input[data-live]')) { e.value = plain(e.value); e.select(); } });
document.addEventListener('focusout', (ev) => { const e = ev.target; if (e.matches?.('input[data-live]')) { flushLive(); e.value = e.getAttribute('value') ?? ''; } });
document.addEventListener('change', (ev) => {
  const e = ev.target;
  if (e.dataset.set) { if ('live' in e.dataset) return flushLive(); set(e.dataset.set, e.value); if (e.nodeName === 'INPUT') e.value = e.getAttribute('value') ?? ''; }
  else if (e.dataset.act) CHANGE[e.dataset.act]?.(e);
});
document.addEventListener('input', (ev) => {
  const e = ev.target;
  if ('search' in e.dataset) { pick.q = e.value; drawPicker(); }
  else if ('bagQ' in e.dataset) { ui.bagQ = e.value; draw(); }
  else if ('live' in e.dataset) { clearTimeout(live?.timer); live = { path: e.dataset.set, value: e.value, timer: setTimeout(flushLive, 250) }; }
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.dataset?.set) { if (sheet?.kind === 'item') { ev.preventDefault(); ACT['item-step']({ dataset: { by: 1 } }); } else ev.target.blur(); } });
document.addEventListener('wheel', () => { if (document.activeElement?.type === 'number') document.activeElement.blur(); }, { passive: true });
// 拖曳調整優先序
let drag = null;
const dropRow = (ev) => (drag ? ev.target.closest?.('[data-drag]') : null);
document.addEventListener('dragstart', (ev) => { const e = ev.target.closest?.('[data-drag]'); if (e) { drag = Number(e.dataset.drag); ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', ''); e.classList.add('dragging'); } });
// 剛進入新元素時只有 dragenter、沒有 dragover，兩個都要接受，快速放開才不會被取消
const clearDrop = () => document.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop', 'after'));
const dragOver = (ev) => {
  const e = dropRow(ev); if (!e) return;
  ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; clearDrop();
  const { order } = store.state(), to = Number(e.dataset.drag);
  if (to !== drag) { e.classList.add('drop'); e.classList.toggle('after', order.indexOf(to) > order.indexOf(drag)); }
};
document.addEventListener('dragenter', dragOver);
document.addEventListener('dragover', dragOver);
document.addEventListener('drop', (ev) => { const e = dropRow(ev); if (!e) return; ev.preventDefault(); reorder(drag, store.state().order.indexOf(Number(e.dataset.drag))); });
document.addEventListener('dragend', () => { drag = null; clearDrop(); document.querySelector('.dragging')?.classList.remove('dragging'); });
document.addEventListener('submit', (ev) => {
  const form = ev.target; if (form.dataset.form !== 'event') return;
  ev.preventDefault();
  const d = new FormData(form), start = Date.parse(`${d.get('start')}+08:00`), end = Date.parse(`${d.get('end')}+08:00`);
  if (!(end > start)) return toast('截止時間要晚於開始時間');
  store.update((s) => s.calendar.custom.push({ id: `c-${Date.now().toString(36)}`, name: d.get('name').trim() || '未命名', category: 'custom', start: new Date(start).toISOString(), end: new Date(end).toISOString() }));
  form.reset();
});

try {
  const raw = Object.fromEntries(await Promise.all(FILES.map(async (f) => { const r = await fetch(`data/${f}.json`, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${f}.json：HTTP ${r.status}`); return [f, await r.json()]; })));
  db = buildDb(raw);
  await store.init(db);
  addEventListener('pagehide', flushLive); addEventListener('resize', () => document.documentElement.style.setProperty('--nav', `${$('nav').offsetHeight}px`));
  store.subscribe(draw);
  addEventListener('hashchange', () => { flushLive(); for (const d of ['picker', 'sheet']) if ($(d).open) $(d).close(); draw(); scrollTo(0, 0); $('app').focus({ preventScroll: true }); });
  setInterval(() => { if (!document.hidden) draw(); }, 60000);
  draw();
} catch (e) {
  render($('app'), html`<p class="empty">資料載入失敗（${e.message}）。${location.protocol === 'file:' ? '請不要直接開啟 index.html，改用 python3 -m http.server 8080 後連到 http://localhost:8080。' : '請重新整理，若持續發生請檢查 data 資料夾。'}</p>`);
}
