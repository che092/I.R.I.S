#!/usr/bin/env node
// 命令列／AI 入口：和網頁使用同一套計算核心，讀取網頁同步出來的帳號 JSON。
import { readFileSync } from 'node:fs';
import { buildDb, FILES } from '../js/core/db.js';
import { sanitize, emptyState } from '../js/core/state.js';
import { agenda, formatLeft } from '../js/core/calendar.js';
import { computeAll } from '../js/core/plan.js';
import { report } from '../js/ui/build.js';

const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const db = buildDb(Object.fromEntries(FILES.map((f) => [f, read(new URL(`../data/${f}.json`, import.meta.url))])));
const [cmd, path, name] = process.argv.slice(2);
const now = Date.now();
try {
  if (cmd === 'plan' || cmd === 'json') {
    if (!path) throw new Error('請指定帳號 JSON 檔');
    const state = sanitize(read(path), db);
    const ids = state.order.filter((id) => !name || db.charById.get(id).name === name);
    if (!ids.length) throw new Error(name ? `帳號資料裡沒有「${name}」的養成目標` : '帳號資料裡沒有養成目標');
    const all = computeAll(db, state, now);
    if (cmd === 'plan') for (const id of ids) console.log(report(db, state, now, id) + '\n');
    else {
      const goals = all.goals.filter((g) => ids.includes(g.id)).map((g) => ({ character: db.charById.get(g.id).name, ...g, finish: g.finish === null ? null : new Date(g.finish).toISOString() }));
      console.log(JSON.stringify(name ? { goals, yields: all.yields } : { ...all, goals }));
    }
  } else if (cmd === 'calendar') {
    const state = path ? sanitize(read(path), db) : emptyState();
    const a = agenda([...db.events, ...state.calendar.custom], state.calendar.marks, now);
    for (const r of a.todo) console.log(`剩 ${formatLeft(r.left)}\t${r.ev.name}${r.ev.trust === 'third' ? '（時間待核）' : ''}`);
  } else {
    console.log('用法：\n  node bin/iris.mjs plan <帳號.json> [共鳴者]   文字報告\n  node bin/iris.mjs json <帳號.json> [共鳴者]   完整計算結果\n  node bin/iris.mjs calendar [帳號.json]        未完成的限時項目');
    process.exitCode = cmd ? 1 : 0;
  }
} catch (e) { console.error(`錯誤：${e.message}`); process.exitCode = 1; }
