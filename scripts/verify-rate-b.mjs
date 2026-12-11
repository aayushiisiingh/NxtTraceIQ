/**
 * Standalone (Codex) browser verification for the Rate B token-comparison
 * extension. NOT part of the product test suite.
 *
 * Reuses the Phase 6 / Activity 3 harness topology: production build in
 * production mode behind a loopback HTTPS proxy, fresh Chromium profile
 * (temp user-data-dir only — never the personal profile), disposable
 * uniquely-named MongoDB database. Price entry uses real CDP key events
 * after programmatic focus (focus itself is set via JS; key entry and the
 * toggle Space-press are genuine CDP Input events — this is not claimed
 * as full keyboard-only navigation). Per-metric assertions compare each
 * displayed cost element against arithmetic from the displayed token
 * counts. No-API-write assertion runs after ALL price interactions.
 * DB safety: dropDatabase() executes only when the run reserved the
 * database (dbOwned) AND the name passes the regex guard.
 * Screenshots: docs/screenshots/rate-b-{before,after,mobile}.png
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createHttpServer } from 'node:net';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PASS = randomBytes(24).toString('hex');
const DB = `nxttraceiq_rateb_${randomBytes(8).toString('hex')}`;
if (!/^nxttraceiq_rateb_[a-f0-9]{16}$/.test(DB)) throw new Error(`Unsafe DB name: ${DB}`);
const DB_URI = `mongodb://127.0.0.1:27017/${DB}`;

let failures = 0;
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const shot = (n) => path.join(SHOTS, `rate-b-${n}.png`);
const freePort = () => new Promise((resolve, reject) => {
  const s = createHttpServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
async function waitFor(url, label, ms = 45000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return r; last = r.status; } catch (e) { last = e.message; }
    await delay(400);
  }
  throw new Error(`Timed out: ${label} (${url}): ${last}`);
}
async function waitForValue(fn, label, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    await delay(250);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

const work = await mkdtemp(path.join(tmpdir(), 'rateb-verify-'));
const procs = [];
const killAll = () => {
  for (const proc of procs.splice(0)) proc.kill('SIGTERM');
};
/* Ownership gate: set only after the generated DB is confirmed absent and
   reserved for this run. dropDatabase() requires dbOwned AND regex pass. */
let dbOwned = false;
const cleanupErrors = [];
let proxy, ws;
try {
  await mkdir(SHOTS, { recursive: true });
  {
    const { MongoClient } = await import('mongodb');
    const c = new MongoClient('mongodb://127.0.0.1:27017');
    try {
      await c.connect();
      const { databases } = await c.db().admin().command({ listDatabases: 1, nameOnly: true, filter: { name: DB } });
      if (databases.length) throw new Error(`DB ${DB} already exists — refusing to reuse.`);
      dbOwned = true; // reserved: this run created the (future) database namespace
      console.log(`DB ${DB} confirmed absent; reserved for this run`);
    } finally {
      await c.close().catch(() => {});
    }
  }

  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', path.join(work, 'key.pem'), '-out', path.join(work, 'cert.pem'),
    '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'pipe' });
  const [key, cert] = await Promise.all([readFile(path.join(work, 'key.pem')), readFile(path.join(work, 'cert.pem'))]);
  const [apiPort, proxyPort, cdpPort] = await Promise.all([freePort(), freePort(), freePort()]);
  const ORIGIN = `https://127.0.0.1:${proxyPort}`;
  const API = `http://127.0.0.1:${apiPort}`;

  const server = spawn('node', ['server/src/index.js'], {
    cwd: ROOT,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(apiPort), MONGODB_URI: DB_URI, JWT_SECRET: randomBytes(32).toString('hex'), NODE_ENV: 'production', PUBLIC_ORIGIN: ORIGIN },
    stdio: 'pipe',
  });
  procs.push(server);
  server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  await waitFor(`${API}/api/ready`, 'API readiness');

  proxy = createHttpsServer({ key, cert }, (req, res) => {
    fetch(`${API}${req.url}`, { method: req.method, headers: { ...req.headers, host: `127.0.0.1:${apiPort}` }, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req, duplex: 'half' })
      .then(async (up) => { res.writeHead(up.status, Object.fromEntries(up.headers.entries())); if (up.body) for await (const c of up.body) res.write(c); res.end(); })
      .catch(() => { res.writeHead(502); res.end(); });
  });
  await new Promise((r) => proxy.listen(proxyPort, '127.0.0.1', r));

  const call = async (m, p, { cookie, body } = {}) => {
    const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text();
    return { status: r.status, setCookie: r.headers.get('set-cookie'), body: t ? JSON.parse(t) : null };
  };
  const reg = await call('POST', '/api/auth/register', { body: { name: 'RateB Owner', email: 'rateb-owner@example.test', password: PASS } });
  if (reg.status !== 201) throw new Error(`register ${reg.status}`);
  const cookie = reg.setCookie.split(';')[0];
  const proj = (await call('POST', '/api/projects', { cookie, body: { name: 'Rate B Verification' } })).body.project;
  const api = `/api/projects/${proj.id}`;
  const page = `/workspace/projects/${proj.id}`;
  async function indexRepo(sample) {
    const r = (await call('POST', `${api}/repositories`, { cookie, body: { sourceType: 'sample', source: sample } })).body.repository;
    await call('POST', `${api}/repositories/${r.id}/index`, { cookie, body: {} });
    return r.id;
  }
  const p1 = await indexRepo('payments-api');
  const p2 = await indexRepo('storefront');
  const runRes = await call('POST', `${api}/context-runs`, { cookie, body: { prompt: 'Update the payment API response without breaking checkout', repositoryIds: [p1, p2], tokenBudget: 600, resultLimit: 8 } });
  if (runRes.status !== 201) throw new Error(`context run ${runRes.status}: ${JSON.stringify(runRes.body)}`);
  const run = runRes.body.run;
  console.log(`Seeded run ${run.id}: baseline=${run.baselineTokens} optimized=${run.optimizedTokens}`);

  const chrome = spawn(CHROME, ['--headless=new', '--disable-background-networking', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${path.join(work, 'profile')}`, '--ignore-certificate-errors', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,1100', 'about:blank'], { stdio: 'pipe' });
  procs.push(chrome);
  const targets = await (await waitFor(`http://127.0.0.1:${cdpPort}/json/list`, 'CDP')).json();
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  const writes = []; const consoleProblems = [];
  const send = (m, p = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Network.requestWillBeSent' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(msg.params.request.method)) {
      writes.push(`${msg.params.request.method} ${msg.params.request.url.split('/api/')[1] ?? msg.params.request.url}`);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(msg.params.type)) {
      consoleProblems.push(`console.${msg.params.type}: ${(msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200)}`);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      consoleProblems.push(`uncaught: ${msg.params.exceptionDetails?.text ?? 'exception'}`);
    }
    if (!pending.has(msg.id)) return;
    const { res, rej } = pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setCookies', { cookies: cookie.split('; ').map((pair) => { const [n, ...r] = pair.split('='); return { name: n.trim(), value: r.join('=').trim(), domain: '127.0.0.1', path: '/', httpOnly: true, secure: true }; }) });
  const nav = async (u) => { await send('Page.navigate', { url: u }); await delay(2800); };
  const ev = async (expr) => { const { result } = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); if (result.subtype === 'error') throw new Error(result.description); return result.value; };
  const snap = async (f) => {
    const clip = await ev(`(() => {
      const box = document.querySelector('.token-comparison').parentElement.getBoundingClientRect();
      return { x: box.left + scrollX, y: box.top + scrollY, width: box.width, height: box.height, scale: 1 };
    })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    await writeFile(f, Buffer.from(data, 'base64'));
    console.log(`SHOT  ${path.relative(ROOT, f)}`);
  };
  const typeText = async (text) => {
    for (const ch of text) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
      await delay(30);
    }
  };
  const focusInput = (which) => ev(`(() => {
    const el = [...document.querySelectorAll('.token-comparison input[type=text]')].find((i) => i.closest('label')?.textContent.includes('${which}'));
    if (!el) return false;
    el.focus(); el.select();
    return document.activeElement === el;
  })()`);
  const rateValue = (which) => ev(`Array.from(document.querySelectorAll('.token-comparison input[type=text]')).find((field) => field.closest('label')?.textContent.includes('${which}'))?.value`);
  const setRate = async (which, text) => {
    if (!await focusInput(which)) throw new Error(`Could not focus ${which}`);
    await ev(`(() => {
      const field = document.activeElement;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setValue.call(field, ${JSON.stringify(text)});
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitForValue(async () => await rateValue(which) === text, `${which} value ${text || '(blank)'}`);
  };
  const toggleRateB = () => ev(`document.querySelector('.token-comparison .compare-toggle input').click()`);
  const metrics = () => ev(`(() => {
    const out = {};
    document.querySelectorAll('.token-comparison dl.context-metrics div').forEach((d) => {
      out[d.querySelector('dt')?.textContent?.trim()] = d.querySelector('dd')?.textContent?.trim();
    });
    const bars = [...document.querySelectorAll('.token-bars li strong')].map((s) => s.textContent.trim());
    return { metrics: out, bars, barCount: document.querySelectorAll('.token-bars li').length };
  })()`);
  const locale = await ev('new Intl.NumberFormat().resolvedOptions().locale');
  const fmt$ = (v) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumSignificantDigits: 8 }).format(v);
  const contextUrl = `${ORIGIN}${page}/context?run=${run.id}`;
  const B = run.baselineTokens, O = run.optimizedTokens;

  /* BEFORE */
  await nav(contextUrl);
  const before = await metrics();
  check('before: token bars rendered once (2 bars)', before.barCount === 2, before.bars.join(' | '));
  check('before: displayed counts match seeded run', before.bars[0].includes(`${B}`) && before.bars[1].includes(`${O}`), before.bars.join(' | '));
  const beforeText = await ev(`document.querySelector('.token-comparison')?.innerText || ''`);
  check('before: Rate B input absent by default, toggle present', !beforeText.includes('Rate B (USD') && beforeText.includes('Compare a second price'));
  await snap(shot('before'));

  /* AFTER — real CDP keys after JS focus (not full keyboard-only nav) */
  writes.length = 0;
  const toggleFocused = await ev(`(() => { const t=[...document.querySelectorAll('input[type=checkbox]')].find((i)=>i.closest('label')?.textContent.includes('Rate B')); if(!t) return false; t.focus(); return document.activeElement===t; })()`);
  check('toggle focusable; Space via CDP key events', toggleFocused === true);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space' });
  await waitForValue(() => focusInput('Rate B'), 'Rate B input to render after toggle');
  check('Space toggled Rate B on; input rendered', true);
  check('Rate A input focused for CDP typing', await focusInput('Rate A'));
  await typeText('2.50');
  check('Rate B input focused for CDP typing', await focusInput('Rate B'));
  await typeText('5.00');
  await delay(500);
  const after = await metrics();
  check('after: token bars still rendered once', after.barCount === 2);
  check('after: Rate A full-context cost (per-metric)', after.metrics['Estimated full-context cost (Rate A)'] === fmt$(B * 2.5 / 1e6), `got ${after.metrics['Estimated full-context cost (Rate A)']} want ${fmt$(B * 2.5 / 1e6)}`);
  check('after: Rate A optimized cost', after.metrics['Estimated optimized cost (Rate A)'] === fmt$(O * 2.5 / 1e6));
  check('after: Rate A savings', after.metrics['Estimated cost savings (Rate A)'] === fmt$((B - O) * 2.5 / 1e6));
  check('after: Rate B full-context cost = 2× Rate A arithmetic', after.metrics['Estimated full-context cost (Rate B)'] === fmt$(B * 5 / 1e6), `got ${after.metrics['Estimated full-context cost (Rate B)']} want ${fmt$(B * 5 / 1e6)}`);
  check('after: Rate B optimized cost', after.metrics['Estimated optimized cost (Rate B)'] === fmt$(O * 5 / 1e6));
  check('after: Rate B savings', after.metrics['Estimated cost savings (Rate B)'] === fmt$((B - O) * 5 / 1e6));
  await snap(shot('after'));

  const amounts = (result, rate) => ['full-context cost', 'optimized cost', 'cost savings']
    .map((label) => result.metrics[`Estimated ${label} (${rate})`]);
  for (const [rate, input, otherRate, errorSuffix] of [
    ['Rate A', '2.50', 'Rate B', '-price-error'], ['Rate B', '5.00', 'Rate A', '-price-b-error'],
  ]) {
    for (const [label, value, expected, invalid] of [
      ['blank', '', 'N/A', false], ['invalid', 'abc', 'N/A', true], ['zero', '0', fmt$(0), false],
    ]) {
      await setRate(rate, value);
      const state = await metrics();
      const errorShown = await ev(`!!document.querySelector('[id$="${errorSuffix}"]')`);
      check(`${label} ${rate}: expected costs and validation`, amounts(state, rate).every((amount) => amount === expected) && errorShown === invalid);
      check(`${label} ${rate}: ${otherRate} estimates intact`, amounts(state, otherRate).every((amount, i) => amount === amounts(after, otherRate)[i]));
    }
    await setRate(rate, input);
  }

  /* Toggle off */
  await toggleRateB();
  await waitForValue(async () => await rateValue('Rate B') === undefined, 'Rate B input to disappear');
  const off = await metrics();
  check('Rate B off: Rate B estimates hidden, Rate A remains', amounts(off, 'Rate B').every((amount) => amount === undefined)
    && amounts(off, 'Rate A').every((amount, i) => amount === amounts(after, 'Rate A')[i]));

  /* Mobile 390px */
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await toggleRateB();
  await waitForValue(() => focusInput('Rate B'), 'Rate B input on mobile');
  check('toggle back on: Rate B entry retained in the current view', await rateValue('Rate B') === '5.00');
  const mobile = await ev(`({ overflow: document.documentElement.scrollWidth > window.innerWidth, w: window.innerWidth, sw: document.documentElement.scrollWidth })`);
  check('mobile 390px: no horizontal overflow', mobile.w === 390 && mobile.overflow === false, `inner=${mobile.w} scroll=${mobile.sw}`);
  await snap(shot('mobile'));

  /* Reload clears rates */
  await send('Emulation.clearDeviceMetricsOverride');
  await nav(contextUrl);
  check('reload: Rate B hidden by default', await rateValue('Rate B') === undefined);
  check('reload: Rate A input cleared', await rateValue('Rate A') === '');
  await toggleRateB();
  await waitForValue(() => focusInput('Rate B'), 'Rate B input after reload');
  check('reload: Rate B input cleared when reopened', await rateValue('Rate B') === '');
  check('no API write requests from any price interaction', writes.length === 0, writes.join(' | ') || 'none observed');

  check('browser console clean (no errors/warnings/exceptions)', consoleProblems.length === 0, consoleProblems.join(' | ').slice(0, 300));
  console.log(failures === 0 ? '\nALL RATE-B BROWSER CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
} catch (e) {
  console.error(`VERIFICATION ERROR: ${e.message}`);
  failures += 1;
} finally {
  try { ws?.close(); } catch (e) { cleanupErrors.push(`ws close: ${e.message}`); }
  try { proxy?.close(); } catch (e) { cleanupErrors.push(`proxy close: ${e.message}`); }
  killAll();
  await delay(500);
  try {
    if (dbOwned && /^nxttraceiq_rateb_[a-f0-9]{16}$/.test(DB)) {
      const { MongoClient } = await import('mongodb');
      const c = new MongoClient('mongodb://127.0.0.1:27017');
      try {
        await c.connect();
        await c.db(DB).dropDatabase();
      } finally {
        await c.close().catch(() => {});
      }
      console.log(`DROPPED ${DB} (owned + regex-verified)`);
    } else {
      console.log(`DROP SKIPPED: dbOwned=${dbOwned} (not reserved by this run)`);
    }
  } catch (e) { cleanupErrors.push(`db drop: ${e.message}`); }
  try { await rm(work, { recursive: true, force: true }); console.log(`REMOVED temp dir ${work}`); }
  catch (e) { cleanupErrors.push(`temp rm: ${e.message}`); }
  if (cleanupErrors.length) {
    console.log(`CLEANUP ISSUES: ${cleanupErrors.join(' | ')}`);
    failures += 1;
  }
}
process.exit(failures === 0 ? 0 : 1);
