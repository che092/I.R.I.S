// 活動日曆計算：狀態、剩餘時間與排序。
import { DAY, nextWeeklyReset } from './calc.js';

// 活動性質：limited 限時、permanent 常駐、cycle 週期重置。與子類（卡池、簽到…）分開。
export const CLASSES = { limited: '限時活動', permanent: '常駐活動', cycle: '週期活動' };
export const eventClass = (ev) => (ev.category === 'endgame' || ev.category === 'weekly' ? 'cycle' : ev.end ? 'limited' : 'permanent');

// 每週一 04:00 重置的固定項目。id 帶週起始日，換週後自然回到未完成；預估時數沿用同一個 hoursId。
export function weeklyEvents(now) {
  const end = nextWeeklyReset(now), start = end - 7 * DAY, tag = new Date(start + 8 * 3600000).toISOString().slice(0, 10).replaceAll('-', '');
  const at = { start: new Date(start).toISOString(), end: new Date(end).toISOString(), category: 'weekly', trust: 'official', source: 'game' };
  return [
    { ...at, id: `wk-boss-${tag}`, hoursId: 'wk-boss', name: '戰歌重奏（週本）', cond: '每週領獎 3 次，每次 60 波片' },
    { ...at, id: `wk-tour-${tag}`, hoursId: 'wk-tour', name: '週度遊歷', cond: '累計 6,000 遊歷值領滿週獎勵' },
  ];
}
export const isWeeklyBoss = (ev) => ev.hoursId === 'wk-boss';

// 還能拿的星聲：只算有標數量、還沒勾完成的限時項目
export const astriteOf = (rows) => rows.filter((r) => !r.done && eventClass(r.ev) === 'limited').reduce((s, r) => s + (r.ev.astrite || 0), 0);

export function eventStatus(ev, now) {
  const start = Date.parse(ev.start), end = ev.end ? Date.parse(ev.end) : null;
  const phase = now < start ? 'upcoming' : end !== null && now >= end ? 'ended' : 'active';
  return {
    start, end, phase,
    left: end === null ? null : end - now,
    progress: end === null || phase === 'upcoming' ? 0 : Math.min(1, (now - start) / (end - start)),
  };
}

// 緊急度：以「剩餘天數」與「自填所需時數」判斷，不替使用者評價活動價值。
export function urgency(left, hours) {
  if (left === null) return 'none';
  const days = left / DAY;
  if (days <= 3 || (hours > 0 && hours / Math.max(days, 0.01) >= 2)) return 'high';
  return days <= 7 ? 'mid' : 'low';
}

export function agenda(events, marks, now) {
  const rows = events.map((ev) => {
    const m = marks?.[ev.id] || {}, hours = Number((marks?.[ev.hoursId] || m).hours) || 0;
    const s = eventStatus(ev, now);
    return { ev, ...s, done: !!m.done, cls: eventClass(ev), hours, urgency: urgency(s.phase === 'active' ? s.left : null, hours) };
  });
  const byEnd = (a, b) => (a.end ?? Infinity) - (b.end ?? Infinity) || a.start - b.start;
  const byStart = (a, b) => a.start - b.start || byEnd(a, b);
  return {
    todo: rows.filter((r) => r.phase === 'active' && !r.done && r.end !== null).sort(byEnd),
    open: rows.filter((r) => r.phase === 'active' && !r.done && r.end === null).sort(byStart),
    upcoming: rows.filter((r) => r.phase === 'upcoming').sort(byStart),
    done: rows.filter((r) => r.phase === 'active' && r.done).sort(byEnd),
    ended: rows.filter((r) => r.phase === 'ended').sort((a, b) => b.end - a.end),
    weeklyReset: nextWeeklyReset(now),
  };
}

export function formatLeft(ms) {
  if (ms <= 0) return '已結束';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / 3600000);
  if (d >= 1) return `${d} 天 ${h} 小時`;
  const m = Math.floor((ms % 3600000) / 60000);
  return h >= 1 ? `${h} 小時 ${m} 分` : `${m} 分`;
}
