#!/usr/bin/env node
/**
 * e2e -- drive an INSTALLED Rumi the way a person would, and check each step.
 *
 * Runs the real app (the .exe's install, or the .deb's /opt/Rumi) with
 * Chromium's remote-debugging port open, so it can see which page the app's
 * window is showing, and talks to the setup wizard over its own HTTP API, the
 * same calls the wizard's page makes.
 *
 *   node scripts/e2e.js <app binary> <phase>
 *
 * Phases (run in this order on a clean machine; see desktop-e2e.yml):
 *   fresh    first start: wizard window, Soniox/ElevenLabs cards, WhatsApp QR,
 *            Launch -> console, quit cleanly
 *   reopen   later start: straight to the console, settings kept, quit cleanly
 *   setup    an older version's first start, up to Launch (no pairing check),
 *            so the next install can be tested as an update over it
 *
 * Exit code 0 only when every check passed. Every check prints one line.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const [binary, phase = 'fresh'] = process.argv.slice(2);
const CDP_PORT = 9339;
const HEADER = { 'X-Rumi-Onboarding': '1', 'Content-Type': 'application/json' };
const userData = process.platform === 'win32'
  ? path.join(process.env.APPDATA, 'Rumi')
  : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Rumi');

let failures = 0;
function ok(msg) { console.log(`e2e: ok   ${msg}`); }
function bad(msg) { failures += 1; console.log(`e2e: FAIL ${msg}`); }
function check(cond, msg, detail = '') { if (cond) ok(msg); else bad(detail ? `${msg} (${detail})` : msg); return cond; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, fn, ms) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = null; }
    await sleep(1500);
  }
  throw new Error(`timed out after ${ms / 1000}s waiting for ${what}`);
}

// ── The app window, over the remote-debugging port ──────────────────────────

async function pages() {
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
  return (await res.json()).filter((p) => p.type === 'page');
}

/** Evaluate an expression in the app's window. */
async function evaluate(page, expression) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const answer = new Promise((resolve) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) resolve(d.result); };
  });
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  const result = await answer;
  ws.close();
  return result && result.result ? result.result.value : undefined;
}

async function screenshot(page, name) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const answer = new Promise((resolve) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) resolve(d.result); };
  });
  ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'png' } }));
  const result = await answer;
  ws.close();
  if (result && result.data) fs.writeFileSync(path.join(dir, `${name}.png`), Buffer.from(result.data, 'base64'));
}

// ── Processes ────────────────────────────────────────────────────────────────

/** Rumi's processes still running from the install or the user folder. */
function leftovers() {
  const installDir = path.dirname(path.resolve(binary));
  if (process.platform === 'win32') {
    const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath.StartsWith('${installDir}', 'OrdinalIgnoreCase') -or $_.ExecutablePath.StartsWith('${userData}', 'OrdinalIgnoreCase')) } | ForEach-Object { "$($_.ProcessId) $($_.ExecutablePath)" }`;
    return execFileSync('powershell', ['-NoProfile', '-Command', ps]).toString().split(/\r?\n/).filter(Boolean);
  }
  return execFileSync('ps', ['-eo', 'pid=,args=']).toString().split('\n')
    .filter((l) => l.includes(installDir) || l.includes(userData))
    .filter((l) => !l.includes('e2e.js'));
}

function readEnv() {
  try { return fs.readFileSync(path.join(userData, '.env'), 'utf8'); } catch { return ''; }
}

function logText(name) {
  try { return fs.readFileSync(path.join(userData, 'logs', `${name}.log`), 'utf8'); } catch { return ''; }
}

// ── Start and quit ───────────────────────────────────────────────────────────

let app;
function startApp() {
  // E2E_APP_ARGS: extra switches, e.g. --no-sandbox for an unpacked .deb whose
  // chrome-sandbox was not made setuid by dpkg.
  const extra = (process.env.E2E_APP_ARGS || '').split(' ').filter(Boolean);
  app = spawn(binary, [`--remote-debugging-port=${CDP_PORT}`, ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', (d) => process.stdout.write(`  [app] ${d}`));
  app.stderr.on('data', (d) => process.stdout.write(`  [app] ${d}`));
  app.exited = new Promise((resolve) => app.on('exit', resolve));
}

/** Close the window, as a person would; the app then stops Rumi and quits. */
async function quitApp() {
  const [page] = await pages();
  const started = Date.now();
  await evaluate(page, 'window.close()').catch(() => {});
  const exited = await Promise.race([app.exited.then(() => true), sleep(90000).then(() => false)]);
  if (!check(exited, `app quits when its window is closed (${Math.round((Date.now() - started) / 1000)}s)`)) {
    app.kill();
    await app.exited;
  }
  await sleep(3000);
  const left = leftovers();
  check(left.length === 0, 'no Rumi process left running after quit', left.join(' | '));
}

// ── Checks ───────────────────────────────────────────────────────────────────

/** Every ability in the catalog, wherever it sits. */
function abilities(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => abilities(n, out));
  else if (node && typeof node === 'object') {
    if (Array.isArray(node.keys) && node.title && node.rows) out.push(node);
    Object.values(node).forEach((v) => abilities(v, out));
  }
  return out;
}

async function wizardChecks(wizard, { pairing }) {
  const api = (p, body) => fetch(`${wizard}${p}`, body ? { method: 'POST', headers: HEADER, body: JSON.stringify(body) } : {})
    .then((r) => r.json());

  const save = async (updates) => {
    const r = await api('/api/env', { updates });
    return check(!r.errors || !Object.keys(r.errors).length, `wizard saves ${Object.keys(updates).join(', ')}`, JSON.stringify(r.errors));
  };
  const reply = async () => abilities((await api('/api/state')).catalog).find((a) => a.keys[0] === 'ELEVENLABS_API_KEY');
  const soniox = async () => abilities((await api('/api/state')).catalog).find((a) => a.keys[0] === 'SONIOX_API_KEY');

  const state = await api('/api/state');
  check(state.capabilities && state.capabilities.credentials, 'wizard can read and write settings');
  check(state.capabilities && state.capabilities.whatsapp, 'wizard offers WhatsApp pairing');

  // The ElevenLabs key is asked for once, on Reply out loud.
  const elevenRows = abilities(state.catalog).flatMap((a) => a.rows).filter((r) => r.key === 'ELEVENLABS_API_KEY');
  check(elevenRows.length === 1, 'ElevenLabs key is asked for in one place', `${elevenRows.length} places`);

  if (await save({ SONIOX_API_KEY: 'e2e-soniox-placeholder', TTS_PROVIDER: 'soniox' })) {
    const r = await reply();
    check(r && r.optional === true, 'Soniox speaking: Reply out loud is OPTIONAL', JSON.stringify(r && { optional: r.optional }));
  }
  if (await save({ TTS_PROVIDER: 'legacy' })) {
    const r = await reply();
    check(r && !r.optional, 'Soniox voice off: Reply out loud asks for its key');
    const s = await soniox();
    const fallback = s && s.voice && s.voice.fallback;
    check(fallback && fallback.card === 'Reply out loud', 'Soniox switch points to the Reply out loud card', JSON.stringify(fallback && fallback.card));
  }
  await save({ TTS_PROVIDER: 'soniox' });

  if (pairing) {
    // The wizard's Link WhatsApp button: an event stream that ends in a QR code.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 120000);
    let verdict = 'no answer';
    try {
      const res = await fetch(`${wizard}/api/whatsapp/pair`, { signal: ctl.signal });
      const reader = res.body.getReader();
      let text = '';
      while (verdict === 'no answer') {
        const { value, done } = await reader.read();
        if (done) break;
        text += Buffer.from(value).toString();
        if (/event: qr/.test(text)) verdict = 'qr';
        const failed = /event: failed\s*\ndata: (.*)/.exec(text);
        if (failed) verdict = `failed: ${failed[1]}`;
      }
    } catch (e) {
      verdict = `error: ${e.message}`;
    } finally {
      clearTimeout(timer);
      ctl.abort();
    }
    check(verdict === 'qr', 'Link WhatsApp shows a QR code', verdict);
    await api('/api/whatsapp/cancel', {});
    check(!/pino-pretty/.test(logText('wizard')), 'no pino-pretty error in the wizard log');
  }
}

async function main() {
  if (!binary || !fs.existsSync(binary)) throw new Error(`no app at ${binary}`);
  console.log(`e2e: ${phase} — ${binary}\ne2e: user folder ${userData}`);
  startApp();

  const firstPage = await until('the app window', async () => (await pages())[0], 120000);
  check(Boolean(firstPage), 'app opens a window');

  if (phase === 'fresh' || phase === 'setup') {
    const page = await until('the setup wizard in the window', async () => {
      const p = (await pages()).find((x) => /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(x.url));
      return p && (await evaluate(p, 'document.readyState')) === 'complete' ? p : null;
    }, 240000);
    const wizard = page.url.replace(/\/$/, '');
    ok(`window shows the setup wizard (${wizard})`);
    await sleep(3000);
    const text = String(await evaluate(page, 'document.body.innerText'));
    check(/Rumi is asleep/.test(text) && /Wake Rumi/.test(text), 'wizard page renders (Rumi is asleep, Wake Rumi)');
    // Wake Rumi unlocks once Brain and Voice are on, and Voice needs a phone to
    // scan the QR, which a test machine does not have.
    check(await evaluate(page, "document.getElementById('launch').disabled") === true,
      'Wake Rumi stays locked until WhatsApp is linked');
    await screenshot(page, `${phase}-wizard`);
    check(/Ready to accept connections|Address already in use/.test(logText('redis')), 'bundled Redis started');

    await wizardChecks(wizard, { pairing: phase === 'fresh' });

    // The call Wake Rumi makes. Then, as the page does, wait for Rumi to answer
    // and open the console (the page's "Open the console" button).
    const launch = await fetch(`${wizard}/api/launch`, { method: 'POST', headers: HEADER }).then((r) => r.json());
    check(launch.ok === true && Number.isInteger(launch.port), 'Launch starts Rumi', JSON.stringify(launch));
    const started = Date.now();
    await until('Rumi to answer /health', () => fetch(`http://127.0.0.1:${launch.port}/health`).then((r) => r.status === 200), 300000);
    ok(`Rumi answers after Launch (${Math.round((Date.now() - started) / 1000)}s)`);
    await evaluate(page, `location.href = 'http://127.0.0.1:${launch.port}/console'`);
  }

  // fresh/setup after Launch, and every later start: the console in the window.
  const consolePage = await until('the console in the window', async () => {
    const p = (await pages()).find((x) => /\/console/.test(x.url));
    return p && (await evaluate(p, 'document.readyState')) === 'complete' ? p : null;
  }, 360000);
  ok(`window shows the console (${consolePage.url})`);
  const botPort = new URL(consolePage.url).port;
  const health = await fetch(`http://127.0.0.1:${botPort}/health`).then((r) => r.status).catch((e) => e.message);
  check(health === 200, 'Rumi answers /health', String(health));
  await sleep(5000);
  await screenshot(consolePage, `${phase}-console`);
  const consoleText = String(await evaluate(consolePage, 'document.body.innerText'));
  check(consoleText.trim().length > 50 && !/Cannot GET|Internal server error/i.test(consoleText), 'console page renders');

  check(fs.existsSync(path.join(userData, '.env')), 'settings are kept in the user folder');
  check(/e2e-soniox-placeholder/.test(readEnv()), 'settings saved in the wizard are still there');
  check(/RUMI_DB_DIR=/.test(readEnv()), 'database location is pinned to the user folder');
  if (phase === 'reopen') {
    check(!/not properly shut down|automatic recovery in progress/.test(logText('rumi')),
      'database was shut down cleanly last time');
  }

  await quitApp();
  console.log(`e2e: ${phase} ${failures ? `FAILED (${failures})` : 'passed'}`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.log(`e2e: FAIL ${err.message}`);
  for (const name of ['wizard', 'rumi', 'worker', 'redis']) {
    const text = logText(name);
    if (text) console.log(`---- ${name}.log (last lines)\n${text.split('\n').slice(-40).join('\n')}`);
  }
  if (app) app.kill();
  process.exit(1);
});
