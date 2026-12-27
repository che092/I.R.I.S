import { html, fmt, dateTime } from './dom.js';
import { itemIcon, pill } from './parts.js';
import { agenda, formatLeft, weeklyEvents, isWeeklyBoss, astriteOf, CLASSES } from '../core/calendar.js';
import { DAY } from '../core/calc.js';
import { computeAll, weeklyInfo } from '../core/plan.js';

const CAT = { event: '活動', story: '劇情', login: '簽到', endgame: '週期挑戰', weekly: '每週', farm: '雙倍掉落', banner: '喚取', custom: '自訂' };
const URGENT = { high: '急', mid: '7 天內' };

export const allEvents = (db, state, now) => [...weeklyEvents(now), ...db.events, ...state.calendar.custom];
// 週本是否完成由「本週剩餘次數」決定，不另外存一份
export function agendaOf(db, state, now) {
  const evs = allEvents(db, state, now), boss = evs.find(isWeeklyBoss), main = new Set(db.mainline.map((m) => m.id));
  const marks = { ...state.calendar.marks, [boss.id]: { ...state.calendar.marks[boss.id], done: weeklyInfo(db, state, now).left === 0 } };
  return agenda(evs.filter((e) => !main.has(e.id)), marks, now);
}
const badge = (r) => (r.done ? '' : r.urgency === 'high' ? html`<span class="badge high" title="3 天內截止，或每天需要超過 2 小時">${URGENT.high}</span>` : r.urgency === 'mid' ? html`<span class="badge mid">${URGENT.mid}</span>` : '');
const hoursInput = (id, name, v) => html`<label class="hours">預估 <input class="num" type="text" inputmode="decimal" autocomplete="off" value="${v || ''}" placeholder="—" data-set="marks.${id}.hours" aria-label="${name} 預估時數"> 小時</label>`;

export function row(db, r, state, now) {
  const { ev } = r, src = db.eventsMeta.sources[ev.source], wk = isWeeklyBoss(ev) ? weeklyInfo(db, state, now) : null;
  const when = r.phase === 'upcoming' ? `${formatLeft(r.start - now)}後開始` : r.end === null ? '永久開放' : r.phase === 'ended' ? '已結束' : `剩 ${formatLeft(r.left)}`;
  return html`<li class="ev k-${r.cls} u-${r.urgency} ${r.done ? 'is-done' : ''}" data-key="${ev.id}">
    <label class="check"><input type="checkbox" data-act="done" data-id="${ev.id}" ${r.done ? html`checked` : ''}><span class="sr">完成 ${ev.name}</span></label>
    <div class="ev-main"><p class="ev-tags"><span class="cls k-${r.cls}">${CLASSES[r.cls]}</span><span class="cat">${CAT[ev.category]}</span>${badge(r)}</p><h3>${ev.name}</h3>
      <p>${dateTime(r.start)} 起${r.end ? html`，至 ${dateTime(r.end)}` : ''}</p>
      ${ev.astrite || ev.reward ? html`<p class="reward">${[ev.astrite && `星聲 ${fmt(ev.astrite)}`, ev.reward].filter(Boolean).join('、')}</p>` : ''}
      ${ev.cond ? html`<p>${ev.category === 'weekly' ? '' : '條件：'}${ev.cond}${wk ? `，本週剩 ${wk.left} 次${wk.source === 'default' ? '（未填，以預設計）' : ''}` : ''}</p>` : ''}
      ${src ? html`<p class="src"><a href="${src.url}" target="_blank" rel="noopener">${src.name}</a>${ev.trust === 'third' ? html`<span class="tag">時間待核</span>` : ''}${ev.note ? html`<span>${ev.note}</span>` : ''}</p>` : ''}
    </div>
    <div class="ev-side"><strong>${when}</strong>${hoursInput(ev.hoursId || ev.id, ev.name, r.hours)}
      ${ev.category === 'custom' ? html`<button type="button" class="btn danger sm" data-act="del-event" data-id="${ev.id}">刪除</button>` : ''}
    </div></li>`;
}

const WEEKS = 42;
function timeline(rows, now) {
  const from = now - 3 * DAY, to = now + WEEKS * DAY, pos = (t) => ((Math.min(to, Math.max(from, t)) - from) / (to - from)) * 100;
  const ticks = [], md = (t) => { const d = new Date(t + 8 * 3600000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  const first = Math.ceil((from + 8 * 3600000) / DAY) * DAY - 8 * 3600000;
  for (let t = first; t < to; t += DAY) if (new Date(t + 8 * 3600000).getUTCDay() === 1) ticks.push(t);
  const px = (v) => `${v.toFixed(2)}%`;
  // 名稱獨立一行，不疊在活動條上；「現在」與日期各佔一列，不會互相蓋住
  return html`<div class="tl" role="region" aria-label="未來六週時間軸"><div class="tl-top"><span style="left:${px(pos(now))}">現在 ${md(now)}</span></div>
    <div class="tl-head">${ticks.map((t) => html`<span style="left:${px(pos(t))}">${md(t)}</span>`)}</div>
    <div class="tl-body"><div class="tl-grid" aria-hidden="true">${ticks.map((t) => html`<i style="left:${px(pos(t))}"></i>`)}<i class="now" style="left:${px(pos(now))}"></i></div>
    ${rows.map((r) => html`<button type="button" class="tl-row k-${r.cls} u-${r.urgency} ${r.phase} ${r.done ? 'is-done' : ''}" data-act="event" data-id="${r.ev.id}" data-key="t-${r.ev.id}">
      <span class="tl-name"><span>${r.ev.name}</span>${badge(r)}</span><span class="tl-track"><span class="bar" style="left:${px(pos(r.start))};width:${px(Math.max(1, pos(r.end) - pos(r.start)))}"></span></span></button>`)}</div></div>`;
}

function week(db, state, a, now) {
  const reset = a.weeklyReset, wk = weeklyInfo(db, state, now), all = computeAll(db, state, now);
  const weekly = a.todo.concat(a.done).filter((r) => r.ev.category === 'weekly'), due = a.todo.filter((r) => r.ev.category !== 'weekly' && r.end <= reset + 60000);
  const runs = all.days.filter((d) => d.start < reset).flatMap((d) => d.runs), plates = runs.reduce((s, r) => s + r.plates, 0), boss = runs.filter((r) => r.kind === 'weekly');
  const need = [...new Set(boss.flatMap((r) => r.ids))], hours = [...weekly, ...due].filter((r) => !r.done).reduce((s, r) => s + r.hours, 0);
  return html`<section class="panel week"><h2>本週待辦<small>到 ${dateTime(reset)}，剩 ${formatLeft(reset - now)}</small></h2><ul>
    ${weekly.map((r) => html`<li class="${r.done ? 'is-done' : ''}" data-key="w-${r.ev.id}"><label><input type="checkbox" data-act="done" data-id="${r.ev.id}" ${r.done ? html`checked` : ''}><span>${r.ev.name}${isWeeklyBoss(r.ev) ? html`<small>剩 ${wk.left}／${wk.max} 次${wk.source === 'default' ? '（未填，以預設計）' : ''}</small>` : ''}</span></label>
      ${isWeeklyBoss(r.ev) && need.length && !r.done ? html`<span class="need">養成要打 ${boss.reduce((s, x) => s + x.runs, 0)} 場${need.map((id) => itemIcon(db, id))}</span>` : ''}</li>`)}
    ${due.map((r) => html`<li data-key="w-${r.ev.id}"><label><input type="checkbox" data-act="done" data-id="${r.ev.id}"><span>${r.ev.name}<small>${dateTime(r.end)} 截止</small></span></label></li>`)}
    ${plates ? html`<li><span>養成排程本週使用 <b>${fmt(plates)}</b> 波片</span><a class="btn quiet sm" href="#/build">看排程</a></li>` : ''}</ul>
    <p class="fine">${hours ? `已填時數合計 ${hours} 小時。` : '填寫預估時數後會在這裡合計。'}</p></section>`;
}
function mainline(db, state) {
  const { marks } = state.calendar, left = db.mainline.filter((m) => !marks[m.id]?.done);
  return html`<section class="panel"><h2>主線進度<small>${left.length ? `還有 ${left.length} 章` : '已跟上目前版本'}</small></h2><ul class="main">${db.mainline.map((m) => html`<li class="${marks[m.id]?.done ? 'is-done' : ''}" data-key="m-${m.id}"><label><input type="checkbox" data-act="done" data-id="${m.id}" ${marks[m.id]?.done ? html`checked` : ''}><span><small>${m.version} 版</small>${m.name}</span></label>${hoursInput(m.id, m.name, marks[m.id]?.hours)}</li>`)}</ul></section>`;
}

export function calendar({ db, state, now, ui }) {
  const a = agendaOf(db, state, now), pass = (r) => !ui.evClass || r.cls === ui.evClass;
  const bars = [...a.todo, ...a.done, ...a.upcoming].filter((r) => r.end !== null && r.start < now + WEEKS * DAY && r.ev.category !== 'weekly' && pass(r));
  const hours = a.todo.reduce((s, r) => s + r.hours, 0), unsure = [...a.todo, ...a.upcoming].some((r) => r.ev.astrite && r.ev.trust === 'third' && r.cls === 'limited');
  const list = (title, rows, note) => { const xs = rows.filter(pass); return xs.length ? html`<section><h2>${title}<small>${xs.length} 項</small></h2>${note ? html`<p class="fine">${note}</p>` : ''}<ul class="evs">${xs.map((r) => row(db, r, state, now))}</ul></section>` : ''; };
  const fold = (title, rows) => { const xs = rows.filter(pass); return xs.length ? html`<details class="fold" data-key="f-${title}"><summary>${title}（${xs.length}）</summary><ul class="evs">${xs.map((r) => row(db, r, state, now))}</ul></details>` : ''; };
  return html`<div class="page"><div class="page-head"><h1>活動日曆</h1></div>
    <div class="stats"><div><small>限時活動還能拿的星聲</small><b>${fmt(astriteOf(a.todo) + astriteOf(a.upcoming))}</b><span>進行中 ${fmt(astriteOf(a.todo))}，即將開始 ${fmt(astriteOf(a.upcoming))}${unsure ? '，含第三方資料' : ''}</span></div>
      <div><small>待完成</small><b>${a.todo.length}</b><span>${hours ? `已填時數合計 ${hours} 小時` : '還沒填預估時數'}</span></div></div>
    <div class="cal-cols top">${week(db, state, a, now)}${mainline(db, state)}</div>
    <div class="pills cls-filter" role="group" aria-label="依分類篩選">${pill('ev-class', '', !ui.evClass, '全部')}${Object.entries(CLASSES).map(([k, l]) => html`<button type="button" class="pill k-${k}" aria-pressed="${ui.evClass === k}" data-act="ev-class" data-id="${k}"><i class="sw"></i>${l}</button>`)}</div>
    ${bars.length ? timeline(bars, now) : html`<p class="fine">這個分類沒有會截止的項目，看下方清單。</p>`}
    <p class="legend"><span>底色是活動分類</span><span>${badge({ urgency: 'high' })}3 天內截止，或每天需要超過 2 小時</span><span>${badge({ urgency: 'mid' })}7 天內截止</span><span>淡色是還沒開始</span><span>點一列看完整內容</span></p>
    <div class="cal-cols"><div>${list('待完成', a.todo, '依截止時間排序')}${list('常駐', a.open)}</div>
    <div>${list('即將開始', a.upcoming)}
      <section><h2>新增項目</h2><form class="add" data-form="event">
        <label>名稱<input name="name" required maxlength="60"></label>
        <label>開始<input name="start" type="datetime-local" required></label>
        <label>截止<input name="end" type="datetime-local" required></label>
        <button class="btn">加入日曆</button></form><p class="fine">時間以 UTC+8 計。</p></section>
      ${fold('已完成', a.done)}${fold('已結束', a.ended)}</div></div>
    <p class="fine">${db.eventsMeta.note}星聲合計只算有標數量的限時活動，不含深塔、海墟等週期獎勵。</p></div>`;
}
