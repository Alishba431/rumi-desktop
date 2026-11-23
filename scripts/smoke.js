#!/usr/bin/env node
/**
 * smoke -- check a packaged app can actually run Rumi, before anyone installs it.
 *
 * Run against the unpacked build electron-builder leaves next to the
 * installer (dist/win-unpacked, or dist/linux-unpacked for a local --dir build):
 *
 *   node scripts/smoke.js dist/win-unpacked
 *
 * Checks, with the bundled node (or PATH node where none is bundled):
 *   1. Rumi's native modules load: sharp, canvas, and the Postgres binaries
 *      for this platform are present.
 *   2. redis-server runs.
 *   3. The setup wizard starts from inside the package and prints its address.
 */

const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const unpacked = path.resolve(process.argv[2] || '');
const resources = path.join(unpacked, 'resources');
const rumi = path.join(resources, 'rumi');
const exe = process.platform === 'win32' ? '.exe' : '';
const bundledNode = path.join(resources, 'vendor', 'node', `node${exe}`);
const node = fs.existsSync(bundledNode) ? bundledNode : process.execPath;
const bundledRedis = path.join(resources, 'vendor', 'redis', `redis-server${exe}`);
const redis = fs.existsSync(bundledRedis) ? bundledRedis : 'redis-server';

function fail(message) {
  console.error(`smoke: FAIL ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`smoke: ok   ${message}`);
}

if (!fs.existsSync(path.join(rumi, 'bin', 'rumi.js'))) fail(`no Rumi in ${rumi}`);
ok(`node ${node === bundledNode ? '(bundled)' : '(PATH)'} ${execFileSync(node, ['--version']).toString().trim()}`);

const nativeCheck = `
  const path = require('path');
  const bot = path.join(${JSON.stringify(rumi)}, 'bot', 'node_modules');
  require(path.join(bot, 'sharp'));
  require(path.join(bot, 'canvas'));
  const pg = require.resolve('embedded-postgres', { paths: [${JSON.stringify(rumi)}] });
  console.log('native modules load; embedded-postgres at ' + path.dirname(pg));
`;
try {
  ok(execFileSync(node, ['-e', nativeCheck], { cwd: rumi }).toString().trim());
} catch (err) {
  fail(`native modules: ${err.stderr || err.message}`);
}

const pgPlatform = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
const pgBin = path.join(rumi, 'node_modules', '@embedded-postgres', pgPlatform, 'native', 'bin');
if (!fs.existsSync(path.join(pgBin, `postgres${exe}`))) fail(`no Postgres binary in ${pgBin}`);
ok(`Postgres binary for ${pgPlatform}`);

try {
  ok(execFileSync(redis, ['--version']).toString().trim().split('\n')[0]);
} catch (err) {
  fail(`redis-server: ${err.message}`);
}

const wizard = spawn(node, [path.join('pinokio', 'onboarding', 'server.js'), '--port=47391'], {
  cwd: rumi,
  env: { ...process.env, RUMI_DESKTOP: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let out = '';
const timer = setTimeout(() => { wizard.kill(); fail(`wizard did not start in 60s:\n${out}`); }, 60000);
const onData = (chunk) => {
  out += chunk;
  if (!/Rumi setup is ready at http:\/\/\S+/.test(out)) return;
  clearTimeout(timer);
  const problems = out.match(/Some steps are unavailable[\s\S]*/);
  wizard.kill();
  if (problems) fail(`wizard started, but ${problems[0].trim()}`);
  ok('setup wizard starts with every step available');
  process.exit(0);
};
wizard.stdout.on('data', onData);
wizard.stderr.on('data', onData);
wizard.on('exit', (code) => { if (!/ready at/.test(out)) fail(`wizard exited (${code}):\n${out}`); });
