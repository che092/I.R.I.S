// 共用元件
import { html, fmt } from './dom.js';
export const KIND = {
  shell: '貝幣', roleExp: '共鳴者經驗', weaponExp: '武器經驗', boss: '討伐強敵', weekly: '戰歌重奏',
  forgery: '凝素領域', enemy: '敵人掉落', collect: '野外採集', special: '活動／商店',
};
// 取得方式。圖示為 16×16 線條圖
export const SOURCES = {
  plate: ['波片刷取', 'M8 1.5 14 8l-6 6.5L2 8zM8 5v6M5.5 8h5'],
  weekly: ['週本', 'M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3M6 10.2l1.5 1.5L10.5 9'],
  gather: ['野外採集', 'M13.5 2.5C6 2.5 3 6 3 9.5c0 2 1 3 3 3 4 0 7.5-3 7.5-10zM2 14.5 9 7'],
  enemy: ['敵人掉落', 'M3 2.5 12 11.5M10 13.5l3.5-3.5M13 2.5 4 11.5M6 13.5 2.5 10'],
  shop: ['活動／商店', 'M3 5.5h10l1 8.5H2zM5.5 7.5V4a2.5 2.5 0 0 1 5 0v3.5'],
  craft: ['合成', 'M3 2.5v3L8 9l5-3.5v-3M8 9v5M5.5 12 8 14.5l2.5-2.5'],
};
export const srcTag = (k, extra = '') => html`<span class="src-tag s-${k}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${SOURCES[k][1]}"/></svg>${SOURCES[k][0]}${extra}</span>`;
export const icon = (db, kind, id, name, rarity) => {
  const key = `${kind}/${id}`;
  return db.missingIcons.has(key)
    ? html`<span class="ico r${rarity} none" title="${name}（來源尚無圖片）"></span>`
    : html`<span class="ico r${rarity}"><img src="assets/img/${key}.webp" alt="" width="64" height="64" loading="lazy" decoding="async"></span>`;
};
export const itemIcon = (db, id) => { const m = db.itemById.get(id); return icon(db, 'item', id, m.name, m.rarity); };
export const charIcon = (db, id) => { const c = db.charById.get(id); return icon(db, 'role', id, c.name, c.rarity); };
// 數字欄用文字型輸入，才能顯示千分位；整數欄輸入時即時重算（見 app.js）
export const numInput = (path, value, label, opt = {}) => html`<input class="num" type="text" autocomplete="off" inputmode="${opt.decimal ? 'decimal' : 'numeric'}" value="${value === null || value === undefined || value === '' ? '' : opt.decimal ? value : fmt(value)}" placeholder="${opt.ph ?? '0'}" aria-label="${label}" data-set="${path}" ${opt.decimal ? '' : html`data-live`}>`;
export const stepper = (path, value, lo, hi, label) => html`<span class="step">
  <button type="button" data-act="step" data-path="${path}" data-to="${value - 1}" ${value <= lo ? 'disabled' : ''} aria-label="${label}減一">−</button>
  <input type="number" inputmode="numeric" min="${lo}" max="${hi}" value="${value}" aria-label="${label}" data-set="${path}">
  <button type="button" data-act="step" data-path="${path}" data-to="${value + 1}" ${value >= hi ? 'disabled' : ''} aria-label="${label}加一">＋</button></span>`;
export const pill = (act, id, on, label) => html`<button type="button" class="pill" aria-pressed="${!!on}" data-act="${act}" data-id="${id}">${label}</button>`;
