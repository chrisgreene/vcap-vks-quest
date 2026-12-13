// Headless play-through: controls flow, every item type played natively, all 233 graded in the UI, mobile layout, screenshots.
// usage: node tools/play-verify.mjs [baseUrl] [outDir]
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { BANK } from '../game/data/bank.js';
import { answerKey } from '../game/sim.js';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(process.argv[3] || join(here, '../screenshots-final'));
mkdirSync(OUT, { recursive: true });
let base = process.argv[2];
let server;
if (!base) {
  const rootDir = resolve(here, '../game');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const f = join(rootDir, p); if (!f.startsWith(rootDir) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port + '/';
}
const byId = Object.fromEntries(BANK.map((q) => [q.id, q]));
const results = []; const errors = [];
const check = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.setViewport({ width: 1280, height: 860 });
const url = (q = '') => base + (base.includes('?') ? '&' : '?') + q;
const st = () => page.evaluate(() => window.__ga.state());
const shot = (name, full = true) => page.screenshot({ path: join(OUT, name + '.png'), fullPage: full });
async function clickSel(sel) { const el = await page.waitForSelector(sel, { visible: true, timeout: 5000 }); await el.click(); await sleep(60); }
async function dragTo(fromSel, toSel) {
  const a = await (await page.$(fromSel)).boundingBox(); const b = await (await page.$(toSel)).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(a.x + a.width / 2 + (b.x + b.width / 2 - a.x - a.width / 2) * k / 8, a.y + a.height / 2 + (b.y + b.height / 2 - a.y - a.height / 2) * k / 8);
  await page.mouse.up(); await sleep(80);
}
async function closeModalIfAny() { if (await page.$('#modal:not(.hidden)')) { await clickSel('#modalGo'); } }

// 1. Ready screen, start by keyboard, pause / resume, quit.
await page.goto(url('seed=5'), { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'networkidle0' });
check('ready screen shows goal, rules and start', await page.$eval('#ready', (n) => /Goal/.test(n.textContent) && /Rules that decide the run/.test(n.textContent)) && !!(await page.$('#start')));
check('campaign is shaped like the exam (60 incidents)', /\(60 incidents\)/.test(await page.$eval('#start', (n) => n.textContent)));
await shot('01-start-screen');
await page.keyboard.press('Enter'); await sleep(150);
let s = await st();
check('Enter starts a run', s.screen === 'play' && s.run.phase === 'incident', JSON.stringify({ screen: s.screen }));
await page.keyboard.press('p'); await sleep(80);
check('P pauses and hides the incident', (await st()).paused && await page.$eval('#play', (n) => n.style.visibility === 'hidden') && !!(await page.$('#pause:not(.hidden)')));
await shot('02-pause', false);
const before = await st();
await page.keyboard.press('1'); await page.keyboard.press('2'); await sleep(60);
check('nothing changes while paused', JSON.stringify((await st()).run) === JSON.stringify(before.run) && (await st()).paused);
await page.keyboard.press('Enter'); await sleep(60);
check('Enter on the focused Resume button resumes', !(await st()).paused);
await page.keyboard.press('Escape'); await sleep(40); await clickSel('#resumeBtn');
check('Esc pauses and the Resume button resumes', !(await st()).paused);
await clickSel('#pauseBtn'); await clickSel('#quitBtn');
check('Quit returns to the ready screen', (await st()).screen === 'ready');

// 2. One question of each type, played natively with clicks and drags.
const pick = {}; for (const q of BANK) if (!pick[q.type] && (q.type !== 'hot' || q.answer.length > 1)) pick[q.type] = q;
const order = ['mc', 'ms', 'order', 'match', 'dnd', 'hot', 'point'];
let n = 3;
for (const type of order) {
  const q = pick[type];
  await page.evaluate((id) => window.__ga.start({ mode: 'audit', ids: [id], seed: 11 }), q.id); await sleep(100); await closeModalIfAny();
  if (type === 'mc') await clickSel('.opt[data-i="' + q.answer + '"]');
  if (type === 'ms') for (const i of q.answer) await clickSel('.opt[data-i="' + i + '"]');
  if (type === 'hot') for (const i of q.answer) await clickSel('.line[data-i="' + i + '"]');
  if (type === 'point') { const labs = await page.$$('.lbl'); for (const l of labs) if ((await l.evaluate((x) => x.dataset.l)) === q.answer) { await l.click(); break; } }
  if (type === 'order') {
    await dragTo('[data-drag="pool:0"]', '[data-drop="ord:end"]');
    for (let i = 1; i < q.items.length; i++) await clickSel('[data-drag="pool:' + i + '"]');
    const k = q.items.length - 1; await clickSel('[data-act="up"][data-k="' + k + '"]'); await clickSel('[data-act="down"][data-k="' + (k - 1) + '"]');
  }
  if (type === 'match') {
    await dragTo('[data-drag="right:0"]', '[data-drop="slot:0"]');
    for (let i = 1; i < q.pairs.length; i++) { await clickSel('[data-drag="right:' + i + '"]'); await clickSel('[data-tap="slot:' + i + '"]'); }
  }
  if (type === 'dnd') {
    await dragTo('[data-drag="item:0"]', '[data-drop="cat:' + q.categories.indexOf(q.items[0][1]) + '"]');
    for (let i = 1; i < q.items.length; i++) { await clickSel('[data-drag="item:' + i + '"]'); await clickSel('[data-tap="cat:' + q.categories.indexOf(q.items[i][1]) + '"]'); }
  }
  s = await st();
  check(type + ' (' + q.id + ') native input fills a complete answer', s.run && s.run.current === q.id && !(await page.$eval('#submitBtn', (b) => b.disabled)), JSON.stringify(s.run && s.run.resp));
  await shot(String(n++).padStart(2, '0') + '-' + type + '-answering');
  await clickSel('#submitBtn');
  const verdict = await page.$eval('.feedback .verdict', (x) => x.textContent);
  const fb = await page.$eval('.feedback', (x) => x.textContent);
  check(type + ' graded correct and shows answer, explanation and source', /Correct/.test(verdict) && !/Incorrect/.test(verdict) && /Correct answer/.test(fb) && /Explanation/.test(fb) && fb.includes('Source: ' + q.ref));
  await shot(String(n++).padStart(2, '0') + '-' + type + '-feedback');
}

// 3. Wrong answers cost health; five misses end the run in an outage; results and Play again.
await page.goto(url('debug=1&seed=21'), { waitUntil: 'networkidle0' });
await page.evaluate(() => window.__ga.start({ mode: 'campaign', seed: 21 })); await sleep(80);
function wrongFor(q) {
  const k = answerKey(q);
  switch (q.type) {
    case 'mc': return (q.answer + 1) % q.options.length;
    case 'ms': return k.slice(1);
    case 'order': { const r = k.slice(); [r[0], r[1]] = [r[1], r[0]]; return r; }
    case 'match': { const r = k.slice(); [r[0], r[1]] = [r[1], r[0]]; return r; }
    case 'dnd': { const r = k.slice(); r[0] = q.categories.find((c) => c !== r[0]); return r; }
    case 'hot': return [q.lines.findIndex((_, i) => !q.answer.includes(i))];
    case 'point': return q.screen.rows.flat().find((l) => l !== q.answer);
  }
}
const healthTrail = [];
for (let k = 0; k < 10; k++) {
  await closeModalIfAny();
  s = await st(); if (s.screen !== 'play') break;
  const q = byId[s.run.current];
  await page.evaluate((r) => window.__ga.fill(r), wrongFor(q)); await clickSel('#submitBtn');
  healthTrail.push((await st()).run.health);
  if (k === 0) await shot(String(n++).padStart(2, '0') + '-wrong-answer-feedback');
  await clickSel('#nextBtn');
}
s = await st();
// shift 1 of a campaign has 5 incidents: 3 regular (−20 each) then a 2-incident boss (−30 each)
check('wrong answers drain health (−20 incident, −30 boss) until an outage', JSON.stringify(healthTrail) === JSON.stringify([80, 60, 40, 10, 0]), JSON.stringify(healthTrail));
check('outage ends on the results screen', s.screen === 'results' && /Outage/.test(await page.$eval('#results h1', (x) => x.textContent)));
await shot(String(n++).padStart(2, '0') + '-results-outage');
await clickSel('#again');
check('Play again starts a fresh run', (await st()).screen === 'play' && (await st()).run.health === 100 && (await st()).run.i === 0);
await page.keyboard.press('Escape'); await clickSel('#quitBtn');

// 4. Every one of the 233 incidents graded correct by the UI with its answer key (full audit, gentle).
await page.evaluate(() => { localStorage.removeItem('vcap-vks-quest-progress-v1'); });
await page.goto(url('debug=1&seed=33'), { waitUntil: 'networkidle0' });
await page.evaluate(() => window.__ga.start({ mode: 'audit', gentle: true, seed: 33 })); await sleep(80);
const seenIds = new Set(); const uiWrong = []; let bossShot = false;
for (let k = 0; k < 400; k++) {
  await closeModalIfAny();
  s = await st(); if (s.screen !== 'play') break;
  seenIds.add(s.run.current);
  await page.evaluate(() => window.__ga.fill()); await page.click('#submitBtn');
  const ok = await page.$eval('.feedback .verdict', (x) => x.classList.contains('ok'));
  if (!ok) uiWrong.push(s.run.current);
  if (!bossShot && await page.$('.boss-banner')) { bossShot = true; await shot(String(n++).padStart(2, '0') + '-boss-round'); }
  await page.click('#nextBtn');
}
s = await st();
check('full audit reaches all 233 incidents', seenIds.size === 233, String(seenIds.size));
check('UI grades every answer key correct (233/233)', uiWrong.length === 0, uiWrong.join(','));
check('clean full audit ends "Fleet stable"', s.screen === 'results' && /Fleet stable/.test(await page.$eval('#results h1', (x) => x.textContent)));
await shot(String(n++).padStart(2, '0') + '-results-stable');
const prog = await page.evaluate(() => window.__ga.progress());
check('progress saved: 233 seen, 233 right', Object.keys(prog.q).length === 233 && Object.values(prog.q).every((p) => p.last === true));
await page.goto(url(), { waitUntil: 'networkidle0' });
check('progress survives a reload and shows on the start screen', /233\/233/.test(await page.$eval('#ready', (x) => x.textContent)));
await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('vcap-vks-quest-progress-v1')); p.q.Q037.last = false; p.q.Q093.last = false; localStorage.setItem('vcap-vks-quest-progress-v1', JSON.stringify(p)); });
await page.reload({ waitUntil: 'networkidle0' });
await clickSel('[data-mode="postmortem"]');
check('postmortem mode deals only missed incidents', /\(2 incidents\)/.test(await page.$eval('#start', (x) => x.textContent)));
await shot(String(n++).padStart(2, '0') + '-start-postmortem-with-progress');
await clickSel('[data-mode="audit"]');
await page.select('#fSection', '4'); await sleep(50); await page.select('#fObj', '4.13'); await sleep(50);
check('section/objective filters work (4.13 → 13 incidents)', /\(13 incidents\)/.test(await page.$eval('#start', (x) => x.textContent)) && (await page.$eval('#fObj', (x) => x.options[x.selectedIndex].text)).startsWith('Objective 4.13 - Implement backup and restore'));
await page.select('#fSection', 'all'); await sleep(50); await clickSel('[data-mode="campaign"]');

// 5. Mobile.
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(url('seed=8'), { waitUntil: 'networkidle0' });
const noOverflow = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
check('mobile start screen has no horizontal overflow', await noOverflow());
await shot(String(n++).padStart(2, '0') + '-mobile-start');
for (const type of ['dnd', 'order', 'match', 'hot']) {
  await page.evaluate((id) => window.__ga.start({ mode: 'audit', ids: [id], seed: 4 }), pick[type].id); await sleep(80); await closeModalIfAny();
  if (type === 'dnd') { const q = pick.dnd; await page.tap('[data-drag="item:0"]'); await sleep(50); await page.tap('[data-tap="cat:' + q.categories.indexOf(q.items[0][1]) + '"]'); await sleep(50); const r = (await st()).run.resp; check('mobile tap-to-place works (dnd)', r && r[0] === q.items[0][1], JSON.stringify(r)); }
  check('mobile ' + type + ' has no horizontal overflow', await noOverflow());
  await shot(String(n++).padStart(2, '0') + '-mobile-' + type);
}
await browser.close(); if (server) server.close();
check('no page errors or console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
const failed = results.filter((r) => !r.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed; screenshots in ' + OUT);
process.exit(failed.length ? 1 : 0);
