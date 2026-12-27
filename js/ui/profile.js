import { html, fmt, dateTime } from './dom.js';
import { srcTag, charIcon, itemIcon, numInput, pill } from './parts.js';
import { SERVERS } from '../core/state.js';
import { weeklyInfo } from '../core/plan.js';

export const avatarId = (db, state) => state.profile.avatar ?? db.characters.find((c) => c.name.startsWith('漂泊者')).id;
export const displayName = (state) => state.profile.nickname || '漂泊者';

// 背包頁籤與類型都取自遊戲資料表（見 README）。頁籤順序同遊戲，只列出有養成素材的頁籤。
const TABS = ['武器', '資源', '素材'];
export function bagItems(db, ui) {
  const q = ui.bagQ.trim(), chainAt = new Map(db.chains.flatMap((c, i) => c.map((id, j) => [id, i * 10 + j])));
  const kinds = ['roleExp', 'weaponExp', 'boss', 'special', 'weekly', 'forgery', 'enemy', 'collect'];
  return db.items.filter((m) => m.bag !== '貨幣' && (q ? m.name.includes(q) : m.bag === ui.bagTab && (!ui.bagType || m.type === ui.bagType)))
    .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || (chainAt.get(a.id) ?? a.id) - (chainAt.get(b.id) ?? b.id));
}
function bag(db, state, ui) {
  const list = bagItems(db, ui), types = [...new Set(db.items.filter((m) => m.bag === ui.bagTab).map((m) => m.type))], shell = db.itemById.get(2);
  return html`<section class="panel bag"><h2>素材庫存<small>點格子編輯數量</small></h2>
    <div class="bag-top"><label class="shell">${itemIcon(db, 2)}<span>${shell.name}</span>${numInput('inventory.2', state.inventory[2] || '', '貝幣 持有量')}</label>
      <input type="search" placeholder="搜尋全部素材" aria-label="搜尋素材" value="${ui.bagQ}" data-bag-q></div>
    ${ui.bagQ.trim() ? html`<p class="fine">搜尋結果 ${list.length} 種（跨全部頁籤）</p>` : html`<div class="tabs" role="tablist">${TABS.map((t) => html`<button type="button" role="tab" aria-selected="${t === ui.bagTab}" data-act="bag-tab" data-id="${t}">${t}<small>${db.items.filter((m) => m.bag === t && state.inventory[m.id]).length}／${db.items.filter((m) => m.bag === t).length}</small></button>`)}</div>
      ${types.length > 1 ? html`<div class="pills">${pill('bag-type', '', !ui.bagType, '全部')}${types.map((t) => pill('bag-type', t, ui.bagType === t, t))}</div>` : ''}`}
    ${list.length ? html`<ul class="cells">${list.map((m) => { const n = state.inventory[m.id] || 0; return html`<li data-key="c${m.id}"><button type="button" class="cell r${m.rarity} ${n ? '' : 'zero'}" data-act="item" data-id="${m.id}" aria-label="${m.name}，持有 ${fmt(n)}">${itemIcon(db, m.id)}<b>${fmt(n)}</b></button><span>${m.name}</span></li>`; })}</ul>` : html`<p class="empty">沒有符合的素材。</p>`}</section>`;
}
// 點格子後的編輯面板
export function itemSheet(db, state, id, all, now) {
  const m = db.itemById.get(id), n = state.inventory[id] || 0;
  const users = all.goals.map((g) => [g, g.rows.find((r) => r.id === id && r.need)]).filter(([, r]) => r);
  return html`<header class="sheet-item">${itemIcon(db, id)}<div><h2>${m.name}</h2><p>${m.rarity} 星・${m.type}</p></div></header>
    <div class="qty"><button type="button" class="btn quiet sq" data-act="qty" data-by="-10">−10</button><button type="button" class="btn quiet sq" data-act="qty" data-by="-1">−1</button>
      ${numInput(`inventory.${id}`, n || '', `${m.name} 持有量`)}<button type="button" class="btn quiet sq" data-act="qty" data-by="1">＋1</button><button type="button" class="btn quiet sq" data-act="qty" data-by="10">＋10</button></div>
    <p class="tags">${m.src.map((k) => srcTag(k))}</p><p class="fine">${m.from.join('、')}</p>
    ${users.length ? html`<ul class="users">${users.map(([g, r]) => html`<li>${charIcon(db, g.id)}<span>${db.charById.get(g.id).name}</span><span>需要 ${fmt(r.need)}</span><b class="${r.gap ? 'gap' : 'ok'}">${r.gap ? `缺 ${fmt(r.gap)}` : '足夠'}</b></li>`)}</ul>` : ''}
    <div class="btns"><button type="button" class="btn quiet" data-act="item-step" data-by="-1">上一格</button><button type="button" class="btn quiet" data-act="item-step" data-by="1">下一格</button><button type="button" class="btn" data-act="close-sheet">完成</button></div>`;
}

export function saveText(state, trial) {
  return trial ? '試算中，目前的修改不會保存' : state.updatedAt ? `最後保存 ${dateTime(state.updatedAt)}` : '還沒有保存過資料';
}
export function profile({ db, state, trial, file, now, ui }) {
  const { wallet: w, gacha: g, profile: p } = state, wk = weeklyInfo(db, state, now);
  const owned = db.characters.filter((c) => state.owned[c.id]);
  const f = (path, v, label, note = '') => html`<label>${label}${numInput(path, v, label, { ph: '—' })}${note ? html`<small>${note}</small>` : ''}</label>`;
  const wkNote = wk.source === 'default' ? `未填，以預設 ${wk.max} 次估算` : wk.source === 'reset' ? `已過週重置，回到 ${wk.max} 次` : '養成計算使用同一個數字';
  return html`<div class="page"><header class="me-head"><button type="button" class="avatar" data-act="pick-avatar" aria-label="更換頭像">${charIcon(db, avatarId(db, state))}<small>更換</small></button>
      <div><h1>${displayName(state)}</h1><p>${[p.uid && `UID ${p.uid}`, p.server, p.unionLevel && `聯覺等級 ${p.unionLevel}`].filter(Boolean).join('・') || '帳號資訊還沒填寫'}</p><p class="fine">${saveText(state, trial)}</p></div></header>
    <div class="rover"><div>
      <section class="panel"><h2>帳號資訊</h2><div class="fields">
        <label>暱稱<input type="text" maxlength="30" autocomplete="off" value="${p.nickname}" data-set="profile.nickname"></label>
        <label>UID<input type="text" inputmode="numeric" maxlength="20" autocomplete="off" value="${p.uid}" data-set="profile.uid"></label>
        <label>伺服器<select data-set="profile.server">${SERVERS.map((s) => html`<option value="${s}" ${s === p.server ? html`selected` : ''}>${s || '未選擇'}</option>`)}</select></label>
        <label>聯覺等級${numInput('profile.unionLevel', p.unionLevel, '聯覺等級', { ph: '—' })}<small>用來選擇每場掉落的估算值</small></label></div>
        ${['亞洲', '美洲', '歐洲'].includes(p.server) ? html`<p class="fine">日曆與重置時間以 UTC+8 顯示，${p.server}伺服器的換日時間不同，請自行換算。</p>` : ''}</section>
      <section class="panel"><h2>資源與喚取</h2><div class="fields">
        ${f('wallet.astrite', w.astrite, '星聲')}${f('wallet.radiant', w.radiant, '浮金波紋（限定角色）')}${f('wallet.forging', w.forging, '鑄潮波紋（限定武器）')}${f('wallet.lustrous', w.lustrous, '喚聲渦紋（常駐）')}
        ${f('wallet.plates', w.plates, '目前結晶波片')}${f('wallet.weeklyLeft', wk.source === 'user' ? wk.left : null, '本週週本剩餘次數', wkNote)}
        ${f('gacha.charPity', g.charPity, '限定角色已墊抽數')}${f('gacha.weaponPity', g.weaponPity, '限定武器已墊抽數')}</div>
        <label class="line"><input type="checkbox" data-act="guaranteed" ${g.charGuaranteed ? html`checked` : ''}>限定角色下次五星為大保底</label></section>
      <section class="panel"><h2>持有共鳴者<small>${owned.length} 名</small></h2>
        ${owned.length ? html`<ul class="owned">${owned.map((c) => html`<li data-key="o${c.id}">${charIcon(db, c.id)}<b>${c.name}</b>
          <label>共鳴鏈 ${numInput(`owned.${c.id}.chain`, state.owned[c.id].chain, `${c.name}共鳴鏈`, { ph: '—' })}</label></li>`)}</ul>` : html`<p>還沒有登記共鳴者。</p>`}
        <button type="button" class="btn" data-act="pick-owned">編輯持有名單</button></section></div>
    <div>${bag(db, state, ui)}
      <section class="panel"><h2>備份與還原</h2><p>資料只存在這個瀏覽器。換裝置或清除瀏覽資料前，先匯出備份。備份檔包含 UID 等帳號資訊，不要公開張貼。</p>
        <div class="btns"><button type="button" class="btn" data-act="export">匯出備份檔</button><label class="btn quiet">匯入備份檔<input class="sr" type="file" accept="application/json,.json" data-act="import"></label></div>
        ${file.supported ? html`<h3>自動同步到本機檔案</h3><p class="file ${file.status}">${{ none: '連結後每次變更都會寫入檔案，AI 也能直接讀取。', linked: `已同步到 ${file.name}`, paused: `${file.name} 需要重新授權才能同步`, error: file.error }[file.status]}</p>
          <div class="btns">${file.status === 'none' ? html`<button type="button" class="btn quiet" data-act="file-new">建立同步檔案</button><button type="button" class="btn quiet" data-act="file-open">連結既有檔案</button>`
            : html`${file.status !== 'linked' ? html`<button type="button" class="btn" data-act="file-resume">重新連線</button>` : ''}<button type="button" class="btn quiet" data-act="file-unlink">解除連結</button>`}</div>` : ''}</section>
      <section class="panel"><h2>試算模式</h2><p>${trial ? '試算中：任何修改都不會寫回帳號，結束後全部還原。' : '想試改庫存或目標又不想影響帳號時開啟。'}</p>
        <button type="button" class="btn ${trial ? 'danger' : 'quiet'}" data-act="trial">${trial ? '結束試算並還原' : '開始試算'}</button></section>
    </div></div>
    <p class="fine">素材與角色資料：遊戲版本 ${db.meta.gameVersion}，建置於 ${db.meta.builtAt.slice(0, 10)}。來源：${db.meta.sources.map((s, i) => html`${i ? '；' : ''}<a href="${s.url}" target="_blank" rel="noopener">${s.name}</a>（${s.what}）`)}。遊戲圖像與名稱版權屬庫洛遊戲，本站為玩家自用的非官方工具。${db.missingIcons.size ? `尚缺圖示 ${fmt(db.missingIcons.size)} 張，以空框顯示。` : ''}</p></div>`;
}
