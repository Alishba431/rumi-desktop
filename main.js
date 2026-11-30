/**
 * Rumi desktop -- the Windows app around Rumi's setup wizard and console.
 *
 * What it does, in order:
 *   1. Puts the person's saved .env back into the install folder (env-mirror).
 *   2. Starts a local Redis if .env asks for one (pinokio/scripts/local-redis.js).
 *   3. First run: starts the setup wizard (pinokio/onboarding/server.js) and
 *      shows it. When the person presses Launch, the wizard tells this process
 *      (RUMI_DESKTOP=1, over IPC) and this process starts Rumi.
 *      Later runs: starts Rumi straight away and opens its console.
 *   4. On quit, stops everything, the database last (shutdown.js).
 *
 * Every Rumi process runs on the bundled node.exe, not Electron's own Node, so
 * Rumi's native modules (sharp, canvas, Postgres) need no Electron rebuild.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { app, BrowserWindow, Menu, ipcMain, shell, dialog } = require('electron');

const { layout } = require('./lib/layout');
const { childEnv } = require('./lib/child-env');
const envMirror = require('./lib/env-mirror');
const { pinDataDirs } = require('./lib/pin-data');
const { prepareWritableRoot } = require('./lib/writable-root');
const { stopTree } = require('./lib/shutdown');
const processes = require('./lib/processes');
const { wizardUrl, redisSettled, LineSplitter } = require('./lib/ready-lines');

const REDIS_WAIT_MS = 15000;
const HEALTH_WAIT_MS = 180000;
const WIZARD_STOP_DELAY_MS = 5000;

if (!app.isPackaged) app.setPath('userData', path.join(__dirname, '.dev-data'));

let L;
let win = null;
let stopping = false;
const children = new Map();

// ── Windows and pages ────────────────────────────────────────────────────────

function isLocal(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost');
  } catch {
    return false;
  }
}

function openOutside(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

/** The app's own status page: "Starting Rumi…", or an error with a way out. */
function showStatus(title, detail = '', { error = false } = {}) {
  if (!win) return;
  win.loadFile(path.join(__dirname, 'renderer', 'status.html'), { query: { title, detail, error: error ? '1' : '' } });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    title: 'Rumi',
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Only Rumi's own pages open inside the app; every other link goes to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isLocal(url)) win.loadURL(url);
    else openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (isLocal(url) || url.startsWith('file:')) return;
    event.preventDefault();
    openOutside(url);
  });
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Rumi',
      submenu: [
        { label: 'Restart Rumi', click: () => restartRumi() },
        { label: 'Open logs folder', click: () => shell.openPath(L.data.logs) },
        { label: 'Open data folder', click: () => shell.openPath(L.data.root) },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }],
    },
  ]));
}

// ── Child processes ──────────────────────────────────────────────────────────

/**
 * Run a Rumi script on the bundled node, its output appended to logs/<name>.log.
 * @returns {import('child_process').ChildProcess}
 */
function startChild(name, args, { env, ipc = false, onLine = () => {} } = {}) {
  const log = fs.createWriteStream(path.join(L.data.logs, `${name}.log`), { flags: 'a' });
  log.write(`\n=== ${new Date().toISOString()} start: ${args.join(' ')}\n`);
  const child = spawn(L.node, args, {
    cwd: L.rumiRoot,
    env,
    stdio: ipc ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const split = new LineSplitter((line) => {
    log.write(`${line}\n`);
    onLine(line);
  });
  child.stdout.on('data', (c) => split.push(c));
  child.stderr.on('data', (c) => split.push(c));
  child.on('error', (err) => log.write(`[desktop] could not start: ${err.message}\n`));
  child.on('exit', (code, signal) => {
    split.flush();
    log.end(`=== exit ${signal || code}\n`);
    if (children.get(name) === child) children.delete(name);
  });
  children.set(name, child);
  return child;
}

async function stopChild(name) {
  const child = children.get(name);
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.stoppedByApp = true;
  children.delete(name);
  await stopTree(child.pid, processes.system());
}

/** Resolves when `line` matches, the process exits, or the wait runs out. */
function waitForLine(child, test, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => { if (!done) { done = true; resolve(value); } };
    const split = new LineSplitter((line) => { const v = test(line); if (v) finish(v); });
    child.stdout.on('data', (c) => split.push(c));
    child.stderr.on('data', (c) => split.push(c));
    child.on('exit', () => finish(null));
    setTimeout(() => finish(null), ms);
  });
}

/** A port remembered between runs (pinokio/scripts/pick-port.js), so open tabs keep working. */
function pickPort(name) {
  return new Promise((resolve, reject) => {
    execFile(L.node, [path.join(L.rumiRoot, 'pinokio', 'scripts', 'pick-port.js'), name],
      { cwd: L.rumiRoot, env: childEnv(process.env, L), windowsHide: true }, (error, stdout) => {
        const match = /port=(\d+)/.exec(String(stdout || ''));
        if (error || !match) return reject(error || new Error('no port'));
        return resolve(Number(match[1]));
      });
  });
}

/** Poll Rumi's /health until anything answers. */
async function waitForHealth(port, ms = HEALTH_WAIT_MS) {
  const until = Date.now() + ms;
  while (Date.now() < until && !stopping) {
    const up = await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 3000 }, (res) => { res.resume(); resolve(true); });
      req.on('error', () => resolve(false));
      req.on('timeout', () => { req.destroy(); resolve(false); });
    });
    if (up) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

// ── Redis, wizard, Rumi ──────────────────────────────────────────────────────

async function startRedis() {
  const child = startChild('redis', [path.join('pinokio', 'scripts', 'local-redis.js')], { env: childEnv(process.env, L) });
  await waitForLine(child, redisSettled, REDIS_WAIT_MS);
}

async function startWizard() {
  showStatus('Opening setup…');
  const port = await pickPort('wizard');
  const child = startChild('wizard', [path.join('pinokio', 'onboarding', 'server.js'), `--port=${port}`], {
    env: childEnv(process.env, L),
    ipc: true,
  });
  child.on('message', (message) => {
    if (message && message.type === 'rumi:launch' && Number.isInteger(message.port)) onLaunch(message.port);
  });
  const url = await waitForLine(child, wizardUrl, 60000);
  if (!url) {
    showStatus('Setup could not start', 'The setup wizard stopped before it opened. The logs folder has the details.', { error: true });
    return;
  }
  if (win) win.loadURL(url);
}

/** The wizard's Launch button. The wizard page waits for Rumi and opens the console itself. */
function onLaunch(port) {
  fs.writeFileSync(L.data.setupDone, new Date().toISOString());
  envMirror.save({ installEnv: L.installEnv, savedEnv: L.data.env });
  startRumi(port);
  // As Pinokio's start.js does: setup is over, and the wizard mounts its own
  // copy of the console. Delayed so its answer to Launch reaches the page.
  setTimeout(() => stopChild('wizard'), WIZARD_STOP_DELAY_MS);
}

function startRumi(port) {
  const rumi = startChild('rumi', [path.join('bin', 'rumi.js'), 'start'], { env: childEnv(process.env, L, { PORT: String(port) }) });
  // Lesson plans, reports and grading are processed here, not in the bot.
  // With a linked WhatsApp the bot runs this in-process and this one exits at once.
  startChild('worker', [path.join('bot', 'workers', 'sqs-worker.js')], { env: childEnv(process.env, L) });
  rumi.on('exit', (code) => {
    if (stopping || rumi.stoppedByApp) return;
    showStatus('Rumi stopped', `Rumi exited (code ${code}). Use Rumi → Restart Rumi, or open the logs folder to see why.`, { error: true });
  });
}

async function startRumiAndShowConsole() {
  showStatus('Starting Rumi…', 'This takes about a minute.');
  let port;
  try {
    port = await pickPort('bot');
  } catch {
    showStatus('Rumi could not start', 'No free port was found.', { error: true });
    return;
  }
  startRumi(port);
  if (await waitForHealth(port)) {
    if (win) win.loadURL(`http://127.0.0.1:${port}/console`);
  } else if (!stopping) {
    showStatus('Rumi is taking too long', 'Rumi started but has not answered in three minutes. The logs folder shows what it is stuck on.', { error: true });
  }
}

async function restartRumi() {
  if (!fs.existsSync(L.data.setupDone)) return;
  showStatus('Restarting Rumi…');
  await Promise.all([stopChild('rumi'), stopChild('worker')]);
  await startRumiAndShowConsole();
}

async function stopAll() {
  fs.unwatchFile(L.installEnv);
  await Promise.all(['rumi', 'worker', 'wizard'].map(stopChild));
  await stopChild('redis');
  envMirror.save({ installEnv: L.installEnv, savedEnv: L.data.env });
}

// ── App lifecycle ────────────────────────────────────────────────────────────

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(async () => {
    L = layout({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appDir: __dirname,
      userData: app.getPath('userData'),
      platform: process.platform,
    });
    ipcMain.on('desktop:open-logs', () => shell.openPath(L.data.logs));
    ipcMain.on('desktop:restart', () => restartRumi());

    // The window comes first, so anything that fails below is shown in it
    // rather than leaving the person with no window at all.
    buildMenu();
    createWindow();
    showStatus('Starting…');

    try {
      for (const dir of [L.data.root, L.data.logs, L.data.db, L.data.channelState]) fs.mkdirSync(dir, { recursive: true });

      if (L.copyRumi) {
        // Read-only install (Linux): run Rumi from a writable copy. Redone only
        // when the shipped Rumi changes, i.e. after an update.
        const shipped = fs.statSync(path.join(L.shippedRoot, 'package.json'));
        const stamp = `${app.getVersion()}:${shipped.mtimeMs}`;
        if (prepareWritableRoot({ source: L.shippedRoot, target: L.rumiRoot, stamp })) {
          console.log(`rumi-desktop: Rumi copied to ${L.rumiRoot}`);
        }
      }

      envMirror.restore({ installEnv: L.installEnv, savedEnv: L.data.env });
      if (L.ownsData) pinDataDirs(L);
      envMirror.save({ installEnv: L.installEnv, savedEnv: L.data.env });
      fs.watchFile(L.installEnv, { interval: 1500 }, () => envMirror.save({ installEnv: L.installEnv, savedEnv: L.data.env }));

      await startRedis();
      if (fs.existsSync(L.data.setupDone)) await startRumiAndShowConsole();
      else await startWizard();
    } catch (err) {
      showStatus('Rumi could not start', err.message, { error: true });
    }
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', (event) => {
    if (stopping) return;
    event.preventDefault();
    stopping = true;
    if (win) showStatus('Stopping Rumi…', 'Closing the database safely.');
    stopAll()
      .catch((err) => dialog.showErrorBox('Rumi', `Some parts of Rumi may still be running: ${err.message}`))
      .finally(() => app.exit(0));
  });
}
