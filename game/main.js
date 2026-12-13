// VKS On-Call — browser UI. Rules live in sim.js.
import { BANK } from './data/bank.js';
import {
  TYPE_LABEL, SECTION_NAME, SHIFT_NAME, BOSS_NAME, OBJ_TEXT, objLabel, objShort, RULES,
  shuffle, rng, grade, answerKey, isComplete, describe, filterPool, missedIds, buildQueue,
  newRun, current, shiftInfo, useHint, submit, advance, hintFor, tierOf,
} from './sim.js';

const BY_ID = Object.fromEntries(BANK.map((q) => [q.id, q]));
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const STORE_KEY = 'vcap-vks-quest-progress-v1';
const SETTINGS_KEY = 'vcap-vks-quest-settings-v1';
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- persistence ----------
function load(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked: no-op */ } }
let progress = load(STORE_KEY, null) || { q: {}, history: [], best: 0 };
progress.q ||= {}; progress.history ||= []; progress.best ||= 0;
let settings = Object.assign({ mode: 'campaign', section: 'all', obj: 'all', type: 'all', gentle: false }, load(SETTINGS_KEY, {}));

// ---------- app state ----------
let screen = 'ready';
let paused = false;
let run = null;          // sim state
let runOpts = null;      // options used to build the run (for Play again)
let ui = null;           // per-incident view state
let bossIntroShown = {};

function show(name) {
  screen = name;
  for (const id of ['ready', 'play', 'results']) $('#' + id).classList.toggle('hidden', id !== name);
  $('#pauseBtn').classList.toggle('hidden', name !== 'play');
  window.scrollTo({ top: 0 });
}

// ---------- READY SCREEN ----------
function counts() {
  const ids = BANK.map((q) => q.id);
  let seen = 0, ok = 0, bad = 0;
  for (const id of ids) { const t = tierOf(id, progress); if (t > 0) seen++; if (t === 2) ok++; if (t === 1) bad++; }
  return { seen, ok, bad, total: ids.length };
}
function previewQueue() {
  return buildQueue(BANK, { ...settings, seed: 7, progress });
}
function renderReady() {
  const c = counts();
  const secObjs = Object.keys(OBJ_TEXT).filter((o) => settings.section === 'all' || o.startsWith(settings.section + '.'));
  if (settings.obj !== 'all' && !secObjs.includes(settings.obj)) settings.obj = 'all';
  const q = previewQueue();
  const missedN = missedIds(progress).length;
  const modeHelp = {
    campaign: 'Five shifts, one per exam section, sized like the real exam: 60 incidents split 5/11/9/26/9, each shift ending in a boss. Unseen incidents are dealt first, then ones you missed, so repeated runs cover the whole bank.',
    audit: 'Every incident that matches the filters, shift by shift, with a boss at the end of each shift. Use filters to drill one section or objective.',
    postmortem: 'Only incidents you got wrong last time you saw them. Answer one right and it leaves the missed list.',
  }[settings.mode];
  const startLabel = settings.mode === 'postmortem' ? 'Start postmortem' : settings.mode === 'audit' ? 'Start full audit' : 'Start on-call shift';
  const tiles = ['1', '2', '3', '4', '5'].map((s) => {
    const qs = BANK.filter((x) => x.section === s);
    const t = qs.map((x) => { const tr = tierOf(x.id, progress); return '<i class="tile ' + (tr === 2 ? 'ok' : tr === 1 ? 'bad' : '') + '" title="' + esc(x.id + ' · ' + TYPE_LABEL[x.type] + ' · Objective ' + x.obj + (tr === 2 ? ' · correct' : tr === 1 ? ' · missed' : ' · unseen')) + '"></i>'; }).join('');
    const seen = qs.filter((x) => tierOf(x.id, progress) > 0).length, ok = qs.filter((x) => tierOf(x.id, progress) === 2).length;
    return '<div class="secrow"><b>' + s + '</b><div><div class="small">' + esc(SECTION_NAME[s]) + ' · ' + ok + ' correct, ' + seen + ' seen of ' + qs.length + '</div><div class="tiles">' + t + '</div></div><span></span></div>';
  }).join('');
  const hist = progress.history.slice(-5).reverse();
  $('#ready').innerHTML = `
    <h1 id="readyTitle">Keep the fleet alive.</h1>
    <p class="lede">You are the on-call platform engineer for a VMware Cloud Foundation fleet running vSphere Supervisor and VKS. Every page you get is a real 3V0-24.25 practice item. Resolve it correctly or the cluster takes damage.</p>
    <div class="grid2">
      <div class="card">
        <h2>Goal</h2>
        <p>Clear every shift with cluster health above zero, and beat each shift's boss outage.</p>
        <h3 style="margin-top:12px">Rules that decide the run</h3>
        <ul class="rules">
          <li>Wrong answer: cluster health −${RULES.damage.standard.incident} (boss incident −${RULES.damage.standard.boss}). Health 0 = outage, run over.</li>
          <li>Right answers in a row raise the score multiplier: ×2 at 3, ×3 at 6, ×4 at 9. Every ${RULES.streakHealEvery} in a row restores ${RULES.streakHeal} health.</li>
          <li>Each shift ends in a <b>boss</b>: up to ${RULES.bossIncidents} hard multi-step incidents. Get all of them right to defeat it for +${RULES.bossClearHeal} health and +${RULES.bossClearBonus} points.</li>
          <li>${RULES.hintsPerRun} <b>Run diagnostics</b> tokens per run strike out wrong choices or place one piece. A hinted answer scores half.</li>
          <li>After every answer you see the correct answer, the explanation and its course source.</li>
        </ul>
        <p class="small" style="margin-top:10px">Keys: <kbd>Enter</kbd> start / submit / next · <kbd>1</kbd>–<kbd>9</kbd> pick a choice · <kbd>P</kbd> or <kbd>Esc</kbd> pause. Everything also works by tap or drag.</p>
      </div>
      <div class="card">
        <h2>Shift setup</h2>
        <div class="seg" role="group" aria-label="Mode">
          <button data-mode="campaign" aria-pressed="${settings.mode === 'campaign'}">Campaign</button>
          <button data-mode="audit" aria-pressed="${settings.mode === 'audit'}">Full audit</button>
          <button data-mode="postmortem" aria-pressed="${settings.mode === 'postmortem'}">Postmortem (${missedN})</button>
        </div>
        <p class="small">${modeHelp}</p>
        <label class="field"><span>Section</span><select id="fSection">
          <option value="all">All sections</option>
          ${['1', '2', '3', '4', '5'].map((s) => '<option value="' + s + '"' + (settings.section === s ? ' selected' : '') + '>' + s + '. ' + esc(SECTION_NAME[s]) + '</option>').join('')}
        </select></label>
        <label class="field"><span>Objective</span><select id="fObj">
          <option value="all">All objectives</option>
          ${secObjs.map((o) => '<option value="' + o + '"' + (settings.obj === o ? ' selected' : '') + '>' + esc(objLabel(o)) + '</option>').join('')}
        </select></label>
        <label class="field"><span>Item type</span><select id="fType">
          <option value="all">All item types</option>
          ${Object.entries(TYPE_LABEL).map(([k, v]) => '<option value="' + k + '"' + (settings.type === k ? ' selected' : '') + '>' + v + '</option>').join('')}
        </select></label>
        <label class="check"><input type="checkbox" id="fGentle" ${settings.gentle ? 'checked' : ''}> Gentle mode (half damage)</label>
        <div class="row"><button id="start" class="primary" ${q.length ? '' : 'disabled'}>${startLabel} (${q.length} incident${q.length === 1 ? '' : 's'})</button></div>
        ${q.length ? '' : '<p class="small">No incidents match. ' + (settings.mode === 'postmortem' ? 'Your missed list is empty for these filters.' : 'Loosen the filters.') + '</p>'}
      </div>
    </div>
    <div class="grid2">
      <div class="card">
        <h2>Coverage across runs</h2>
        <div class="stat"><div><b>${c.seen}/${c.total}</b><span>incidents seen</span></div><div><b>${c.ok}</b><span>right last time</span></div><div><b>${c.bad}</b><span>missed last time</span></div></div>
        ${tiles}
        <div class="row"><span class="small">Green: right last time · red: missed · grey: unseen. Saved in this browser.</span><span class="spacer"></span><button id="resetProgress" class="ghost">Reset progress</button></div>
      </div>
      <div class="card">
        <h2>Your last five results</h2>
        ${hist.length ? '<table class="hist"><tr><th>When</th><th>Mode</th><th>Result</th><th>Right</th><th>Score</th></tr>' + hist.map((h) => '<tr><td>' + esc(new Date(h.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</td><td>' + esc(h.mode) + '</td><td>' + esc(h.result) + '</td><td>' + h.correct + '/' + h.answered + '</td><td class="mono">' + h.score + '</td></tr>').join('') + '</table><p class="small">Best score: <b class="mono">' + progress.best + '</b></p>' : '<p class="small">No runs yet. Your last five results appear here.</p>'}
      </div>
    </div>`;
  $('#ready').querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { settings.mode = b.dataset.mode; saveSettings(); renderReady(); });
  $('#fSection').onchange = (e) => { settings.section = e.target.value; settings.obj = 'all'; saveSettings(); renderReady(); };
  $('#fObj').onchange = (e) => { settings.obj = e.target.value; saveSettings(); renderReady(); };
  $('#fType').onchange = (e) => { settings.type = e.target.value; saveSettings(); renderReady(); };
  $('#fGentle').onchange = (e) => { settings.gentle = e.target.checked; saveSettings(); };
  $('#start').onclick = () => startRun();
  $('#resetProgress').onclick = () => { if (confirm('Clear seen, correct and missed history in this browser?')) { progress = { q: {}, history: [], best: 0 }; save(STORE_KEY, progress); renderReady(); } };
}
function saveSettings() { save(SETTINGS_KEY, settings); }

// ---------- RUN ----------
function startRun(opts) {
  runOpts = opts || { ...settings, seed: params.has('seed') ? Number(params.get('seed')) : (Date.now() % 2147483647) };
  run = newRun(BANK, { ...runOpts, progress });
  if (run.phase === 'empty') return;
  bossIntroShown = {};
  paused = false;
  show('play');
  beginIncident();
}
function beginIncident() {
  const e = current(run);
  const q = BY_ID[e.id];
  const rand = rng(run.seed + run.i * 7919);
  ui = { q, resp: null, sel: null, hint: null, perm: null, locked: false };
  if (q.type === 'mc' || q.type === 'ms') ui.perm = shuffle(q.options.map((_, i) => i), rand);
  if (q.type === 'order') { ui.perm = shuffle(q.items.map((_, i) => i), rand); ui.resp = []; }
  if (q.type === 'match') { ui.perm = shuffle(q.pairs.map((_, i) => i), rand); ui.resp = q.pairs.map(() => null); }
  if (q.type === 'dnd') { ui.perm = shuffle(q.items.map((_, i) => i), rand); ui.resp = q.items.map(() => null); }
  if (q.type === 'hot') ui.resp = [];
  renderPlay();
  if (e.boss && !bossIntroShown[e.section]) { bossIntroShown[e.section] = true; bossIntro(e.section); }
}
function bossIntro(s) {
  const info = shiftInfo(run);
  openModal('<h2 class="outcome-bad">⚠ SEV-1: ' + esc(BOSS_NAME[s]) + '</h2><p>Boss round for shift ' + info.n + '. ' + info.bossTotal + ' multi-step incident' + (info.bossTotal === 1 ? '' : 's') + ' in a row. Each miss costs ' + RULES.damage[run.gentle ? 'gentle' : 'standard'].boss + ' health. Resolve all of them to defeat the boss for +' + RULES.bossClearHeal + ' health and +' + RULES.bossClearBonus + ' points.</p><div class="row center"><button class="primary" id="modalGo">Take the page</button></div>');
}
function openModal(html) { $('#modalPanel').innerHTML = html; $('#modal').classList.remove('hidden'); const b = $('#modalGo'); b.onclick = closeModalAndGo; b.focus(); }
let modalNext = null;
function closeModalAndGo() { $('#modal').classList.add('hidden'); const f = modalNext; modalNext = null; if (f) f(); }
const modalOpen = () => !$('#modal').classList.contains('hidden');

function hudHtml() {
  const info = shiftInfo(run);
  const nodes = Array.from({ length: 10 }, (_, k) => { const thr = (k + 1) * 10; const cls = run.health >= thr ? (run.health <= 30 ? 'warn' : '') : 'down'; return '<i class="node ' + cls + '"></i>'; }).join('');
  const shiftQueue = run.queue.filter((x) => x.section === info.section);
  const pips = shiftQueue.map((x) => { const idx = run.queue.indexOf(x); const log = run.log[idx]; const cls = idx === run.i && run.phase === 'incident' ? 'cur' : log ? (log.correct ? 'done' : 'miss') : ''; return '<i class="pip ' + cls + (x.boss ? ' boss' : '') + '"></i>'; }).join('');
  return '<div class="hud">' +
    '<div class="box ' + (run.health <= 30 ? 'health-low' : '') + '"><div class="k">Cluster health</div><div class="v" id="hpVal">' + run.health + '<span class="small">/' + RULES.maxHealth + '</span></div><div class="nodes" aria-hidden="true">' + nodes + '</div></div>' +
    '<div class="box"><div class="k">Score</div><div class="v" id="scoreVal">' + run.score + '</div></div>' +
    '<div class="box"><div class="k">Streak</div><div class="v">' + run.streak + ' <span style="color:var(--amber)">×' + run.mult + '</span></div></div>' +
    '<div class="box"><div class="k">Diagnostics</div><div class="v">' + '◆'.repeat(run.hints) + '<span style="color:#33415f">' + '◆'.repeat(RULES.hintsPerRun - run.hints) + '</span></div></div>' +
    '</div>' +
    '<div class="shiftbar"><b style="color:var(--ink)">Shift ' + info.n + '/' + info.of + ' · ' + esc(SHIFT_NAME[info.section]) + '</b><span>Section ' + info.section + ': ' + esc(SECTION_NAME[info.section]) + '</span><span class="spacer"></span><span>Incident ' + info.pos + '/' + info.total + '</span><span class="pips">' + pips + '</span></div>';
}
function bossBannerHtml() {
  const info = shiftInfo(run);
  if (!info.boss) return '';
  const hits = run.phase === 'feedback' ? run.log.filter((l, i) => run.queue[i].section === info.section && run.queue[i].boss && l.correct).length : run.bossHits;
  const misses = run.phase === 'feedback' ? run.log.filter((l, i) => run.queue[i].section === info.section && run.queue[i].boss && !l.correct).length : run.bossMisses;
  const bars = Array.from({ length: info.bossTotal }, (_, k) => '<i class="' + (k < hits ? 'hit' : '') + '"></i>').join('');
  return '<div class="boss-banner"><b>SEV-1 BOSS</b><span>' + esc(BOSS_NAME[info.section]) + '</span><span class="spacer"></span><span class="small">' + (misses ? 'Boss survives this shift: a boss incident was missed' : 'Flawless so far') + '</span><span class="bosshp" aria-label="boss health">' + bars + '</span></div>';
}
const INSTR = {
  mc: () => 'Select one answer.',
  ms: (q) => 'Select ' + q.answer.length + ' answers.',
  order: () => 'Drag the steps into “Your order” in the correct sequence (or tap a step to add it). Use the arrows to reorder.',
  match: () => 'Drag each answer onto the item it matches (or tap an answer, then tap the target slot).',
  dnd: () => 'Drag each item into the correct category (or tap an item, then tap a category).',
  hot: (q) => 'Click ' + q.answer.length + ' line' + (q.answer.length === 1 ? '' : 's') + ' in the exhibit.',
  point: () => 'Click the correct element in the exhibit.',
};
function renderPlay() {
  const e = current(run); const q = ui.q;
  const locked = run.phase === 'feedback';
  ui.locked = locked;
  const hintOk = !locked && run.hints > 0 && !run.hinted;
  $('#play').innerHTML = hudHtml() + bossBannerHtml() +
    '<article class="qcard ' + (e.boss ? 'boss' : '') + '" id="qcard" data-type="' + q.type + '" data-qid="' + q.id + '">' +
    '<div class="qhead" title="' + esc(objLabel(q.obj)) + '"><span class="tag">' + q.id + '</span><span>' + TYPE_LABEL[q.type] + ' · ' + esc(objShort(q.obj, 90)) + ' · Section ' + q.section + '</span></div>' +
    '<div class="stem">' + esc(q.q) + '</div><div class="instr">' + INSTR[q.type](q) + '</div>' +
    '<div id="widget"></div>' +
    '<div class="actions">' +
    (locked ? '<button id="nextBtn" class="primary">' + nextLabel() + '</button>'
      : '<button id="submitBtn" class="primary" ' + (isComplete(q, ui.resp) ? '' : 'disabled') + '>Resolve incident</button>' +
        '<button id="hintBtn" class="ghost" ' + (hintOk ? '' : 'disabled') + '>Run diagnostics (' + run.hints + ')</button>' +
        (q.type === 'order' || q.type === 'match' || q.type === 'dnd' || q.type === 'ms' || q.type === 'hot' ? '<button id="clearBtn" class="ghost">Clear</button>' : '')) +
    (DEBUG && !locked ? '<button id="solveBtn" class="ghost">debug: fill key</button>' : '') +
    '</div>' + (locked ? feedbackHtml() : '') + '</article>';
  renderWidget();
  if (locked) { $('#nextBtn').onclick = next; }
  else {
    $('#submitBtn').onclick = doSubmit;
    $('#hintBtn').onclick = doHint;
    const cb = $('#clearBtn'); if (cb) cb.onclick = () => { resetResp(); renderWidget(); syncSubmit(); };
    const sb = $('#solveBtn'); if (sb) sb.onclick = () => { ui.resp = answerKey(q); renderWidget(); syncSubmit(); };
  }
}
function resetResp() { const q = ui.q; ui.sel = null; ui.resp = q.type === 'order' || q.type === 'hot' ? [] : q.type === 'match' ? q.pairs.map(() => null) : q.type === 'dnd' ? q.items.map(() => null) : null; applyHintPlacement(); }
function syncSubmit() { const b = $('#submitBtn'); if (b) b.disabled = !isComplete(ui.q, ui.resp); }
function nextLabel() {
  if (run.outcome) return 'See results';
  const o = run.lastOutcome; return o && o.shiftEnd ? 'End shift' : 'Next incident';
}

// ---------- widgets ----------
function renderWidget() {
  const q = ui.q, w = $('#widget'), L = ui.locked, key = L ? answerKey(q) : null, h = ui.hint || {};
  const strike = new Set(h.strike || []), strikeL = new Set(h.strikeLabels || []);
  if (q.type === 'mc' || q.type === 'ms') {
    w.innerHTML = '<div class="opts">' + ui.perm.map((i, pos) => {
      const on = q.type === 'mc' ? ui.resp === i : (ui.resp || []).includes(i);
      let cls = strike.has(i) ? ' struck' : '';
      if (L) { const good = q.type === 'mc' ? i === q.answer : q.answer.includes(i); if (good) cls = ' right'; else if (on) cls = ' wrong'; }
      return '<button class="opt' + cls + '" data-i="' + i + '" aria-pressed="' + on + '" ' + (L ? 'disabled' : '') + '><span class="l">' + String.fromCharCode(65 + pos) + '</span><span>' + esc(q.options[i]) + '</span></button>';
    }).join('') + '</div>';
    if (!L) w.querySelectorAll('.opt').forEach((b) => b.onclick = () => pickOption(Number(b.dataset.i)));
  } else if (q.type === 'hot') {
    w.innerHTML = '<div class="exhibit" role="group" aria-label="exhibit">' + q.lines.map((ln, i) => {
      const on = ui.resp.includes(i);
      let cls = strike.has(i) ? ' struck' : '';
      if (L) { if (q.answer.includes(i)) cls = ' right'; else if (on) cls = ' wrong'; }
      return '<button class="line' + cls + '" data-i="' + i + '" aria-pressed="' + on + '" ' + (L ? 'disabled' : '') + '><span class="ln">' + (i + 1) + '</span><span>' + esc(ln) + '</span></button>';
    }).join('') + '</div>';
    if (!L) w.querySelectorAll('.line').forEach((b) => b.onclick = () => pickLine(Number(b.dataset.i)));
  } else if (q.type === 'point') {
    w.innerHTML = '<div class="screenmock"><div class="titlebar"><i></i><i></i><i></i><span>' + esc(q.screen.title) + '</span></div>' + q.screen.rows.map((row) => '<div class="srow">' + row.map((lab) => {
      const on = ui.resp === lab; let cls = strikeL.has(lab) ? ' struck' : '';
      if (L) { if (lab === q.answer) cls = ' right'; else if (on) cls = ' wrong'; }
      return '<button class="lbl' + cls + '" data-l="' + esc(lab) + '" aria-pressed="' + on + '" ' + (L ? 'disabled' : '') + '>' + esc(lab) + '</button>';
    }).join('') + '</div>').join('') + '</div>';
    if (!L) w.querySelectorAll('.lbl').forEach((b) => b.onclick = () => { ui.resp = b.dataset.l; renderWidget(); syncSubmit(); });
  } else if (q.type === 'order') {
    const pool = ui.perm.filter((i) => !ui.resp.includes(i));
    const ordHtml = ui.resp.map((i, k) => {
      const cls = L ? (q.items[i] === q.items[k] ? ' right' : ' wrong') : '';
      return '<div class="chip' + cls + (L ? ' locked' : '') + '" ' + (L ? '' : 'data-drag="ord:' + k + '" data-drop="ord:' + k + '"') + '><span class="n">' + (k + 1) + '</span><span class="t">' + esc(q.items[i]) + '</span>' +
        (L ? '' : '<span class="acts"><button data-act="up" data-k="' + k + '" aria-label="Move up">↑</button><button data-act="down" data-k="' + k + '" aria-label="Move down">↓</button><button data-act="del" data-k="' + k + '" aria-label="Remove">✕</button></span>') + '</div>';
    }).join('');
    w.innerHTML = '<div class="cols"><div class="zone" data-drop="pool"><h4>Steps</h4>' + (pool.length ? pool.map((i) => '<div class="chip" data-drag="pool:' + i + '"><span class="t">' + esc(q.items[i]) + '</span></div>').join('') : '<div class="empty">All steps placed.</div>') + '</div>' +
      '<div class="zone" data-drop="ord:end"><h4>Your order</h4>' + (ordHtml || '<div class="empty">Drop steps here.</div>') + '</div></div>' +
      (L && !grade(q, ui.resp) ? '<p class="small">Correct order: ' + q.items.map((t, k) => (k + 1) + '. ' + esc(t)).join(' → ') + '</p>' : '');
    if (!L) w.querySelectorAll('[data-act]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); orderAct(b.dataset.act, Number(b.dataset.k)); });
  } else if (q.type === 'match') {
    const used = new Set(ui.resp.filter((x) => x !== null));
    const rows = q.pairs.map((p, i) => {
      const v = ui.resp[i]; let cls = v !== null ? ' filled' : '';
      if (L) cls += q.pairs[v] && q.pairs[v][1] === p[1] ? ' right' : ' wrong';
      return '<div class="mrow"><div class="mleft">' + esc(p[0]) + '</div><div class="slot' + cls + '" ' + (L ? '' : 'data-drop="slot:' + i + '"' + (v !== null ? ' data-drag="slot:' + i + '"' : '') + ' data-tap="slot:' + i + '"') + '>' + (v !== null ? esc(q.pairs[v][1]) : (L ? '(empty)' : 'Drop answer here')) + (L && !(q.pairs[v] && q.pairs[v][1] === p[1]) ? '<div class="small">Correct: ' + esc(p[1]) + '</div>' : '') + '</div></div>';
    }).join('');
    const pool = L ? '' : '<div class="zone" data-drop="rpool"><h4>Answers</h4>' + ui.perm.map((j) => '<div class="chip' + (used.has(j) ? ' used' : '') + (ui.sel === j ? ' sel' : '') + '" data-drag="right:' + j + '"><span class="t">' + esc(q.pairs[j][1]) + '</span></div>').join('') + '</div>';
    w.innerHTML = '<div class="cols"><div>' + rows + '</div>' + pool + '</div>';
  } else if (q.type === 'dnd') {
    const chip = (i) => {
      const cls = L ? (ui.resp[i] === q.items[i][1] ? ' right' : ' wrong') : '';
      return '<div class="chip' + cls + (ui.sel === i ? ' sel' : '') + (L ? ' locked' : '') + '" ' + (L ? '' : 'data-drag="item:' + i + '"') + '><span class="t">' + esc(q.items[i][0]) + (L && ui.resp[i] !== q.items[i][1] ? '<div class="small">Belongs in: ' + esc(q.items[i][1]) + '</div>' : '') + '</span></div>';
    };
    const pool = ui.perm.filter((i) => !ui.resp[i]);
    w.innerHTML = (L ? '' : '<div class="zone" data-drop="dpool" style="margin-bottom:10px"><h4>Items</h4>' + (pool.length ? pool.map(chip).join('') : '<div class="empty">All items placed.</div>') + '</div>') +
      '<div class="cats">' + q.categories.map((c, ci) => '<div class="zone" ' + (L ? '' : 'data-drop="cat:' + ci + '" data-tap="cat:' + ci + '"') + '><h4>' + esc(c) + '</h4>' + ui.perm.filter((i) => ui.resp[i] === c).map(chip).join('') + '</div>').join('') + '</div>';
  }
}
function pickOption(i) {
  const q = ui.q;
  if (q.type === 'mc') ui.resp = i;
  else { const s = new Set(ui.resp || []); s.has(i) ? s.delete(i) : s.add(i); ui.resp = [...s]; if (!ui.resp.length) ui.resp = null; }
  renderWidget(); syncSubmit();
}
function pickLine(i) {
  const q = ui.q; const s = ui.resp;
  if (s.includes(i)) ui.resp = s.filter((x) => x !== i);
  else ui.resp = q.answer.length === 1 ? [i] : [...s, i];
  renderWidget(); syncSubmit();
}
function orderAct(act, k) {
  const r = ui.resp.slice();
  if (act === 'up' && k > 0) [r[k - 1], r[k]] = [r[k], r[k - 1]];
  if (act === 'down' && k < r.length - 1) [r[k + 1], r[k]] = [r[k], r[k + 1]];
  if (act === 'del') r.splice(k, 1);
  ui.resp = r; renderWidget(); syncSubmit();
}
// tap and drop handlers for pairing widgets
function onTap(key) {
  if (ui.locked) return;
  const [kind, n] = key.split(':'); const idx = Number(n); const q = ui.q;
  if (q.type === 'order' && kind === 'pool') ui.resp = [...ui.resp, idx];
  if (q.type === 'match') {
    if (kind === 'right') ui.sel = ui.sel === idx ? null : idx;
    if (kind === 'slot') {
      if (ui.sel !== null) { placeMatch(ui.sel, idx); ui.sel = null; }
      else if (ui.resp[idx] !== null) { const r = ui.resp.slice(); r[idx] = null; ui.resp = r; }
    }
  }
  if (q.type === 'dnd') {
    if (kind === 'item') {
      if (ui.resp[idx] && ui.sel !== null && ui.sel !== idx) { const r = ui.resp.slice(); r[ui.sel] = ui.resp[idx]; ui.resp = r; ui.sel = null; } // tapped inside a category: place the selected item there
      else if (ui.resp[idx]) { const r = ui.resp.slice(); r[idx] = null; ui.resp = r; ui.sel = null; }
      else ui.sel = ui.sel === idx ? null : idx;
    }
    if (kind === 'cat' && ui.sel !== null) { const r = ui.resp.slice(); r[ui.sel] = q.categories[idx]; ui.resp = r; ui.sel = null; }
  }
  renderWidget(); syncSubmit();
}
function placeMatch(j, slot) { const r = ui.resp.map((v) => (v === j ? null : v)); r[slot] = j; ui.resp = r; }
function onDrop(dragKey, dropKey) {
  if (ui.locked) return;
  const [dk, dn] = dragKey.split(':'); const [pk, pn] = dropKey.split(':'); const q = ui.q;
  if (q.type === 'order') {
    let r = ui.resp.slice(); let item;
    if (dk === 'pool') item = Number(dn); else { item = r[Number(dn)]; r.splice(Number(dn), 1); }
    if (pk === 'pool') { ui.resp = r; }
    else { let at = pn === 'end' ? r.length : Number(pn); if (dk === 'ord' && Number(dn) < at && pn !== 'end') at -= 0; r.splice(Math.min(at, r.length), 0, item); ui.resp = r; }
  }
  if (q.type === 'match') {
    if (dk === 'right' && pk === 'slot') placeMatch(Number(dn), Number(pn));
    if (dk === 'slot') { const j = ui.resp[Number(dn)]; const r = ui.resp.slice(); r[Number(dn)] = null; ui.resp = r; if (pk === 'slot' && j !== null) placeMatch(j, Number(pn)); }
    ui.sel = null;
  }
  if (q.type === 'dnd' && dk === 'item') {
    const r = ui.resp.slice(); r[Number(dn)] = pk === 'cat' ? q.categories[Number(pn)] : null; ui.resp = r; ui.sel = null;
  }
  renderWidget(); syncSubmit();
}

// Pointer-event drag with a 6px threshold; a short press is a tap.
let drag = null;
document.addEventListener('pointerdown', (ev) => {
  if (screen !== 'play' || paused || !ui || ui.locked || ev.button !== 0) return;
  if (ev.target.closest('button[data-act]')) return;
  const src = ev.target.closest('[data-drag],[data-tap]');
  if (!src || !$('#widget').contains(src)) return;
  drag = { el: src, key: src.dataset.drag || null, tap: src.dataset.tap || src.dataset.drag, x: ev.clientX, y: ev.clientY, moved: false, id: ev.pointerId };
});
document.addEventListener('pointermove', (ev) => {
  if (!drag || ev.pointerId !== drag.id) return;
  if (!drag.moved && drag.key && Math.abs(ev.clientX - drag.x) + Math.abs(ev.clientY - drag.y) > 6) {
    drag.moved = true; const g = $('#ghost'); g.textContent = drag.el.querySelector('.t')?.textContent || drag.el.textContent; g.classList.remove('hidden');
  }
  if (drag.moved) {
    ev.preventDefault();
    const g = $('#ghost'); g.style.left = ev.clientX + 'px'; g.style.top = ev.clientY + 'px';
    document.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
    const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-drop]'); if (t) t.classList.add('over');
  }
}, { passive: false });
function endDrag(ev, cancel) {
  if (!drag || ev.pointerId !== drag.id) return;
  const d = drag; drag = null; $('#ghost').classList.add('hidden');
  document.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
  if (cancel) return;
  if (!d.moved) { if (d.tap) onTap(d.tap); return; }
  const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-drop]');
  if (t) onDrop(d.key, t.dataset.drop);
}
document.addEventListener('pointerup', (ev) => endDrag(ev, false));
document.addEventListener('pointercancel', (ev) => endDrag(ev, true));

// ---------- hints ----------
function doHint() {
  if (!useHint(run)) return;
  ui.hint = hintFor(ui.q, run.seed + run.i);
  if (ui.q.type === 'mc' && ui.hint.strike.includes(ui.resp)) ui.resp = null;
  if (ui.q.type === 'ms' && ui.resp) { ui.resp = ui.resp.filter((i) => !ui.hint.strike.includes(i)); if (!ui.resp.length) ui.resp = null; }
  if (ui.q.type === 'hot') ui.resp = ui.resp.filter((i) => !ui.hint.strike.includes(i));
  if (ui.q.type === 'point' && ui.hint.strikeLabels.includes(ui.resp)) ui.resp = null;
  applyHintPlacement();
  renderPlay();
}
function applyHintPlacement() {
  const p = ui.hint && ui.hint.place; if (!p) return; const q = ui.q;
  if (p.kind === 'first') { ui.resp = [0, ...(ui.resp || []).filter((i) => i !== 0)]; }
  if (p.kind === 'pair') placeMatch(p.index, p.index);
  if (p.kind === 'item') { const r = ui.resp.slice(); r[p.index] = q.items[p.index][1]; ui.resp = r; }
}

// ---------- submit / feedback ----------
function doSubmit() {
  if (run.phase !== 'incident' || !isComplete(ui.q, ui.resp)) return;
  const out = submit(run, ui.q, ui.resp);
  const rec = progress.q[ui.q.id] || { seen: 0, right: 0, last: null };
  rec.seen += 1; if (out.correct) rec.right += 1; rec.last = out.correct; progress.q[ui.q.id] = rec;
  save(STORE_KEY, progress);
  renderPlay();
  const card = $('#qcard'); card.classList.add(out.correct ? 'flash-ok' : 'shake');
  $('#nextBtn').focus({ preventScroll: true });
  $('.feedback').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function feedbackHtml() {
  const o = run.lastOutcome; const q = ui.q;
  const eff = [];
  if (o.points) eff.push('<span class="pos">+' + o.points + ' pts' + (o.hinted ? ' (hint: half)' : '') + '</span>');
  if (o.damage) eff.push('<span class="neg">−' + o.damage + ' health</span>');
  if (o.heal) eff.push('<span class="pos">+' + o.heal + ' health</span>');
  if (o.correct && run.mult > 1) eff.push('<span class="gold">streak ' + run.streak + ' · ×' + run.mult + '</span>');
  if (!o.correct) eff.push('<span class="neg">streak reset</span>');
  if (o.bossDefeated) eff.push('<span class="gold">BOSS DEFEATED +' + RULES.bossClearBonus + '</span>');
  return '<div class="feedback" role="status"><div class="verdict ' + (o.correct ? 'ok">✔ Correct — incident resolved' : 'bad">✖ Incorrect — the cluster took a hit') + '</div>' +
    '<div class="effects">' + eff.join('') + '</div>' +
    (o.correct ? '' : '<b>Your answer</b><ul>' + describe(q, o.resp).map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>') +
    '<b>Correct answer</b><ul>' + describe(q, answerKey(q)).map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>' +
    '<b>Explanation</b><p>' + esc(q.exp) + '</p>' +
    '<div class="source">Source: ' + esc(q.ref) + ' · ' + esc(objLabel(q.obj)) + '</div></div>';
}
function next() {
  const o = run.lastOutcome;
  if (run.outcome) { advance(run); finishRun(); return; }
  if (o.shiftEnd) {
    const sec = current(run).section;
    const idxs = run.queue.map((x, i) => i).filter((i) => run.queue[i].section === sec);
    const right = idxs.filter((i) => run.log[i] && run.log[i].correct).length;
    const hadBoss = idxs.some((i) => run.queue[i].boss);
    advance(run);
    modalNext = beginIncident;
    openModal('<h2>Shift ' + (run.shifts.indexOf(sec) + 1) + ' complete</h2><p><b>' + esc(SHIFT_NAME[sec]) + '</b>: ' + right + ' of ' + idxs.length + ' incidents resolved.</p>' +
      (hadBoss ? (o.bossDefeated ? '<p class="outcome-ok">Boss defeated: ' + esc(BOSS_NAME[sec]) + '. +' + RULES.bossClearHeal + ' health.</p>' : '<p class="outcome-bad">The boss got away this time. No clear bonus.</p>') : '') +
      '<p>Cluster health ' + run.health + ' · score ' + run.score + '</p><div class="row center"><button class="primary" id="modalGo">Start next shift</button></div>');
    return;
  }
  advance(run); beginIncident();
}
let lastRunMissed = [];
function finishRun(abandoned) {
  const answered = run.log.length, correct = run.log.filter((l) => l.correct).length;
  const result = abandoned ? 'Quit' : run.outcome === 'stable' ? 'Fleet stable' : 'Outage';
  progress.history.push({ at: Date.now(), mode: { campaign: 'Campaign', audit: 'Full audit', postmortem: 'Postmortem' }[run.mode] || run.mode, result, answered, correct, score: run.score });
  progress.history = progress.history.slice(-20);
  if (!abandoned) progress.best = Math.max(progress.best, run.score);
  save(STORE_KEY, progress);
  if (abandoned) { show('ready'); renderReady(); return; }
  lastRunMissed = run.log.filter((l) => !l.correct).map((l) => l.id);
  const unplayed = run.queue.length - answered;
  const bySec = ['1', '2', '3', '4', '5'].map((s) => { const ls = run.log.filter((l) => l.section === s); return ls.length ? '<div class="secrow"><b>' + s + '</b><div><div class="small">' + esc(SECTION_NAME[s]) + '</div><div class="bar"><i style="width:' + Math.round(100 * ls.filter((l) => l.correct).length / ls.length) + '%"></i></div></div><span class="mono">' + ls.filter((l) => l.correct).length + '/' + ls.length + '</span></div>' : ''; }).join('');
  const hist = progress.history.slice(-5).reverse();
  show('results');
  $('#results').innerHTML = '<h1 class="' + (run.outcome === 'stable' ? 'outcome-ok' : 'outcome-bad') + '">' + (run.outcome === 'stable' ? 'Fleet stable — every shift cleared' : 'Outage — cluster health hit zero') + '</h1>' +
    '<p class="lede">' + (run.outcome === 'stable' ? 'You kept the platform up through ' + run.shifts.length + ' shift' + (run.shifts.length === 1 ? '' : 's') + '.' : 'The run ended with ' + unplayed + ' incident' + (unplayed === 1 ? '' : 's') + ' still in the queue. Review the misses and go again.') + '</p>' +
    '<div class="grid2"><div class="card"><div class="bigscore" id="finalScore">' + run.score + '</div><div class="small">points' + (run.score >= progress.best && run.score > 0 ? ' · new best' : ' · best ' + progress.best) + '</div>' +
    '<div class="stat"><div><b>' + correct + '/' + answered + '</b><span>resolved (' + (answered ? Math.round(100 * correct / answered) : 0) + '%)</span></div><div><b>' + run.bossesDefeated + '/' + run.bossesFaced + '</b><span>bosses defeated</span></div><div><b>' + run.bestStreak + '</b><span>best streak</span></div></div>' +
    '<h3 style="margin-top:12px">By section</h3>' + bySec +
    '<div class="row" style="margin-top:14px"><button id="again" class="primary">Play again</button><button id="replayMissed" class="ghost" ' + (lastRunMissed.length ? '' : 'disabled') + '>Replay this run\'s misses (' + lastRunMissed.length + ')</button><button id="toStart" class="ghost">Back to start</button></div></div>' +
    '<div class="card"><h2>Missed this run</h2>' + (lastRunMissed.length ? '<ol class="missed-list">' + lastRunMissed.map((id) => '<li><span class="mono">' + id + '</span> · ' + TYPE_LABEL[BY_ID[id].type] + ' · ' + esc(BY_ID[id].q.slice(0, 110)) + (BY_ID[id].q.length > 110 ? '…' : '') + '</li>').join('') + '</ol>' : '<p class="small">Nothing missed. Clean run.</p>') +
    '<h2 style="margin-top:14px">Your last five results</h2><table class="hist"><tr><th>Mode</th><th>Result</th><th>Right</th><th>Score</th></tr>' + hist.map((h) => '<tr><td>' + esc(h.mode) + '</td><td>' + esc(h.result) + '</td><td>' + h.correct + '/' + h.answered + '</td><td class="mono">' + h.score + '</td></tr>').join('') + '</table></div></div>';
  $('#again').onclick = () => startRun({ ...runOpts, seed: (runOpts.seed * 48271 + 11) % 2147483647 });
  $('#replayMissed').onclick = () => startRun({ ...runOpts, mode: 'audit', ids: lastRunMissed, seed: runOpts.seed + 1 });
  $('#toStart').onclick = () => { show('ready'); renderReady(); };
  $('#again').focus();
}

// ---------- pause ----------
function setPaused(p) {
  if (screen !== 'play') return;
  paused = p;
  $('#pause').classList.toggle('hidden', !p);
  $('#play').style.visibility = p ? 'hidden' : '';
  if (p) $('#resumeBtn').focus();
}
$('#pauseBtn').onclick = () => setPaused(true);
$('#resumeBtn').onclick = () => setPaused(false);
$('#quitBtn').onclick = () => { setPaused(false); $('#modal').classList.add('hidden'); if (run.log.length) finishRun(true); else { show('ready'); renderReady(); } };
document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'play' && !paused) setPaused(true); });

// ---------- keyboard ----------
document.addEventListener('keydown', (ev) => {
  const tag = (ev.target.tagName || '').toLowerCase();
  if (tag === 'select' || tag === 'input') return;
  if ((ev.key === 'p' || ev.key === 'P' || ev.key === 'Escape') && screen === 'play') { ev.preventDefault(); setPaused(!paused); return; }
  if (paused) return;
  if (modalOpen()) { if (ev.key === 'Enter') { ev.preventDefault(); closeModalAndGo(); } return; }
  if (ev.key === 'Enter') {
    if (tag === 'button' && !['start', 'submitBtn', 'nextBtn', 'again'].includes(ev.target.id)) return; // let focused buttons act
    ev.preventDefault();
    if (screen === 'ready') { const b = $('#start'); if (b && !b.disabled) startRun(); }
    else if (screen === 'play') { if (run.phase === 'incident') doSubmit(); else next(); }
    else if (screen === 'results') $('#again').click();
    return;
  }
  if (screen === 'play' && run.phase === 'incident' && /^[1-9]$/.test(ev.key)) {
    const n = Number(ev.key) - 1, q = ui.q;
    if ((q.type === 'mc' || q.type === 'ms') && ui.perm[n] !== undefined) pickOption(ui.perm[n]);
    if (q.type === 'hot' && n < q.lines.length) pickLine(n);
    if (q.type === 'point') { const labs = q.screen.rows.flat(); if (labs[n] !== undefined) { ui.resp = labs[n]; renderWidget(); syncSubmit(); } }
  }
});

// ---------- agent / test hooks (mirrors the Game-Anything state convention) ----------
window.__ga = {
  version: 1,
  state: () => ({ screen, paused, run: run && { phase: run.phase, mode: run.mode, i: run.i, total: run.queue.length, health: run.health, score: run.score, streak: run.streak, mult: run.mult, hints: run.hints, outcome: run.outcome, current: current(run) && current(run).id, type: ui && ui.q.type, resp: ui && ui.resp } }),
  progress: () => progress,
  bankSize: BANK.length,
  start: (opts) => startRun(Object.assign({ mode: 'campaign', section: 'all', obj: 'all', type: 'all', gentle: false, seed: 1 }, opts || {})),
  ...(DEBUG ? { fill: (r) => { ui.resp = r === undefined ? answerKey(ui.q) : r; renderWidget(); syncSubmit(); } } : {}),
};

renderReady();
