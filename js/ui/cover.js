import { html, fmt, date } from './dom.js';
import { charIcon } from './parts.js';
import { formatLeft, astriteOf } from '../core/calendar.js';
import { computeAll } from '../core/plan.js';
import { agendaOf } from './calendar.js';
import { avatarId, displayName } from './profile.js';

export function cover({ db, state, now }) {
  const a = agendaOf(db, state, now), all = computeAll(db, state, now), n = state.order.length, p = state.profile;
  const next = a.todo[0], star = astriteOf(a.todo) + astriteOf(a.upcoming);
  return html`<section class="cover">
    <div class="cover-text">
      <h1>I.R.I.S</h1>
      <p class="lead">${next ? html`最近截止：<strong>${next.ev.name}</strong>，剩 ${formatLeft(next.left)}` : '目前沒有未完成的限時項目'}</p>
      <nav class="entries" aria-label="功能">
        <a href="#/build" data-glyph="build"><b>養成計算</b><span>${n ? `${n} 名共鳴者，還缺 ${all.total.lack} 種素材${all.total.finish && all.total.plates ? `，預計 ${date(all.total.finish)} 刷完` : ''}` : '選一名共鳴者，算出素材缺口'}</span></a>
        <a href="#/calendar" data-glyph="calendar"><b>活動日曆</b><span>${a.todo.length} 項待完成，限時活動還有 ${fmt(star)} 星聲</span></a>
      </nav>
      <a class="me-card" href="#/profile" data-glyph="rover">${charIcon(db, avatarId(db, state))}<span><b>${displayName(state)}</b><small>${[p.unionLevel && `聯覺等級 ${p.unionLevel}`, `持有 ${Object.keys(state.owned).length} 名共鳴者`, state.wallet.astrite !== null && `星聲 ${fmt(state.wallet.astrite)}`].filter(Boolean).join('・')}</small></span></a>
      <p class="fine">資料版本 ${db.meta.gameVersion}，活動核對於 ${db.eventsMeta.checkedAt}${db.missingIcons.size ? `，尚缺圖示 ${db.missingIcons.size} 張` : ''}</p>
    </div>
    <figure class="portrait"><button type="button" data-act="iris" aria-label="和 I.R.I.S. 互動"><canvas id="iris" width="150" height="166"></canvas></button>
      <figcaption>點點看她的頭、身體或腳。造型取自《鳴潮》I.R.I.S.，© KURO GAMES</figcaption></figure>
  </section>`;
}
