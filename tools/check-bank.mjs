// Checks that the game ships every bank question unchanged and that grading matches each answer key.
import { readFileSync } from 'node:fs';
import { BANK } from '../game/data/bank.js';
import { grade, answerKey, isComplete, buildQueue, filterPool, newRun, submit, advance, OBJ_TEXT, TYPE_LABEL } from '../game/sim.js';

const src = JSON.parse(readFileSync(new URL('../source/question-bank.json', import.meta.url), 'utf8')).questions;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const byId = Object.fromEntries(BANK.map((q) => [q.id, q]));

// 1. Every source ID is in the game data, unchanged.
ok(src.length === 233, 'source has ' + src.length + ' questions, expected 233');
ok(BANK.length === src.length, 'game has ' + BANK.length + ' questions');
ok(new Set(BANK.map((q) => q.id)).size === BANK.length, 'duplicate ids in game data');
for (const s of src) {
  const g = byId[s.id];
  ok(!!g, s.id + ' missing from game data');
  if (g) for (const k of Object.keys(s)) ok(JSON.stringify(s[k]) === JSON.stringify(g[k]), s.id + ' field ' + k + ' differs');
  ok(TYPE_LABEL[s.type], s.id + ' unknown type ' + s.type);
  ok(OBJ_TEXT[s.obj], s.id + ' unknown objective ' + s.obj);
}

// 2. Each answer key grades correct; plausible wrong answers grade wrong.
const perType = {};
for (const q of BANK) {
  perType[q.type] = (perType[q.type] || 0) + 1;
  const key = answerKey(q);
  ok(isComplete(q, key), q.id + ' key is not a complete response');
  ok(grade(q, key) === true, q.id + ' answer key does not grade correct');
  ok(grade(q, JSON.parse(JSON.stringify(key))) === true, q.id + ' key copy does not grade correct');
  const wrongs = [];
  if (q.type === 'mc') q.options.forEach((_, i) => { if (i !== q.answer) wrongs.push(i); });
  if (q.type === 'ms') { wrongs.push(key.slice(1)); const extra = q.options.findIndex((_, i) => !key.includes(i)); if (extra >= 0) wrongs.push([...key, extra], [...key.slice(1), extra]); }
  if (q.type === 'order') { const r = key.slice(); [r[0], r[1]] = [r[1], r[0]]; wrongs.push(r, key.slice().reverse(), key.slice(0, -1)); }
  if (q.type === 'match') { const r = key.slice(); [r[0], r[1]] = [r[1], r[0]]; wrongs.push(r); }
  if (q.type === 'dnd') { const i = 0; const other = q.categories.find((c) => c !== q.items[i][1]); const r = key.slice(); r[i] = other; wrongs.push(r); }
  if (q.type === 'hot') { const other = q.lines.findIndex((_, i) => !q.answer.includes(i)); wrongs.push([other]); if (q.answer.length > 1) wrongs.push(q.answer.slice(1)); else wrongs.push([...q.answer, other]); }
  if (q.type === 'point') q.screen.rows.flat().filter((l) => l !== q.answer).forEach((l) => wrongs.push(l));
  for (const w of wrongs) if (JSON.stringify(w) !== JSON.stringify(key) && !(q.type === 'order' && q.items.length < 2)) ok(grade(q, w) === false, q.id + ' wrong response graded correct: ' + JSON.stringify(w));
  ok(grade(q, null) === false, q.id + ' null graded correct');
  if (q.type === 'point') ok(q.screen.rows.flat().filter((l) => l === q.answer).length === 1, q.id + ' answer label not unique on screen');
  if (q.type === 'dnd') ok(q.items.every((it) => q.categories.includes(it[1])), q.id + ' item category missing');
  if (q.type === 'mc') ok(q.answer >= 0 && q.answer < q.options.length, q.id + ' mc answer out of range');
  if (q.type === 'ms') ok(q.answer.every((i) => i >= 0 && i < q.options.length) && q.answer.length >= 2, q.id + ' ms answer bad');
  if (q.type === 'hot') ok(q.answer.every((i) => i >= 0 && i < q.lines.length), q.id + ' hot answer out of range');
}

// 3. Reachability: full audit queues all 233; per-objective filters cover all 233; campaigns reach everything.
const audit = buildQueue(BANK, { mode: 'audit', seed: 3 });
ok(audit.length === 233 && new Set(audit.map((e) => e.id)).size === 233, 'full audit does not queue all 233');
const viaObj = new Set(Object.keys(OBJ_TEXT).flatMap((o) => buildQueue(BANK, { mode: 'audit', obj: o, seed: 1 }).map((e) => e.id)));
ok(viaObj.size === 233, 'objective filters cover ' + viaObj.size);
const progress = { q: {} };
let runs = 0;
while (Object.keys(progress.q).length < 233 && runs < 50) {
  runs++;
  const st = newRun(BANK, { mode: 'campaign', seed: runs, progress });
  // play every incident with the right answer, recording progress like the UI does
  while (st.phase !== 'over') { const q = byId[st.queue[st.i].id]; submit(st, q, answerKey(q)); progress.q[q.id] = { seen: 1, right: 1, last: true }; advance(st); }
}
ok(Object.keys(progress.q).length === 233, 'campaigns reached only ' + Object.keys(progress.q).length);
// postmortem only deals missed questions
const pm = buildQueue(BANK, { mode: 'postmortem', seed: 1, progress: { q: { Q001: { seen: 1, right: 0, last: false }, Q002: { seen: 1, right: 1, last: true } } } });
ok(pm.length === 1 && pm[0].id === 'Q001', 'postmortem queue wrong');
// a run of all wrong answers ends in an outage; all right is stable
const lose = newRun(BANK, { mode: 'campaign', seed: 9 });
while (lose.phase !== 'over') { const q = byId[lose.queue[lose.i].id]; submit(lose, q, q.type === 'point' ? '__none__' : null); advance(lose); }
ok(lose.outcome === 'outage' && lose.health === 0 && lose.log.length === 5, 'all-wrong run should end after 5 misses, got ' + lose.log.length);

console.log('questions in game data:', BANK.length, JSON.stringify(perType));
console.log('answer keys graded correct:', BANK.filter((q) => grade(q, answerKey(q))).length + '/' + BANK.length);
console.log('campaign runs to see all 233 (all-correct play):', runs);
console.log(fails.length ? 'FAIL ' + fails.length + '\n' + fails.slice(0, 40).join('\n') : 'PASS: all checks');
process.exit(fails.length ? 1 : 0);
