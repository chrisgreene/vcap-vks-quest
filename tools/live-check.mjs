// Opens the live Pages root, follows the redirect, and starts a run.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage(); const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(process.argv[2], { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ga, { timeout: 15000 });
const url = p.url(); const bank = await p.evaluate(() => window.__ga.bankSize);
await p.click('#start'); await new Promise((r) => setTimeout(r, 300));
const s = await p.evaluate(() => window.__ga.state());
await p.screenshot({ path: process.argv[3] });
console.log(JSON.stringify({ url, bank, screen: s.screen, phase: s.run.phase, current: s.run.current, type: s.run.type, errors: errs }));
await b.close();
