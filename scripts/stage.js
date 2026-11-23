#!/usr/bin/env node
/**
 * stage -- copy the parts of Rumi the installed app runs into desktop/build/rumi.
 *
 * Run after `npm ci --omit=dev` at the repo root, in bot/ and in pinokio/,
 * on the platform the installer is for: sharp, canvas, Postgres and ffmpeg
 * ship per-platform binaries, so node_modules installed on Linux will not run
 * on Windows.
 *
 * Also writes build/icon.png (512px, from pinokio/icon.jpg) for electron-builder.
 *
 * Usage: node scripts/stage.js
 */

const fs = require('fs');
const path = require('path');

const DESKTOP = path.resolve(__dirname, '..');
const REPO = path.resolve(DESKTOP, '..');
const OUT = path.join(DESKTOP, 'build', 'rumi');

/** What the app runs. Nothing else in the repo is read at run time. */
const INCLUDE = [
  'bin',
  'bot',
  'infrastructure',
  'pinokio',
  'node_modules',
  'package.json',
  '.env.template',
  'LICENSE',
];

/**
 * Never shipped: tests, docs, and anything a developer's own checkout has
 * collected at run time -- their .env, database, WhatsApp session, logs.
 */
const SKIP_NAMES = new Set([
  '.git', '.env', '.rumi-db', '.channel-state', '.ports.json', 'logs', 'temp', 'tmp',
  'tests', '__tests__', 'coverage', '.dev-data', 'CLAUDE.md', 'CLAUDE.index.md',
]);

function keep(src) {
  const name = path.basename(src);
  if (SKIP_NAMES.has(name)) {
    // `tests`/`logs` are only skipped as Rumi's own folders, never inside a
    // package, where a module may genuinely be named that.
    return src.includes(`${path.sep}node_modules${path.sep}`) && !['.git', '.env'].includes(name);
  }
  return true;
}

function check() {
  const missing = ['node_modules', path.join('bot', 'node_modules'), path.join('pinokio', 'node_modules')]
    .filter((dir) => !fs.existsSync(path.join(REPO, dir)));
  if (missing.length) {
    console.error(`stage: run npm ci first; missing ${missing.join(', ')}`);
    process.exit(1);
  }
}

async function icon() {
  const dest = path.join(DESKTOP, 'build', 'icon.png');
  const sharp = require(path.join(REPO, 'bot', 'node_modules', 'sharp'));
  await sharp(path.join(REPO, 'pinokio', 'icon.jpg')).resize(512, 512).png().toFile(dest);
}

async function main() {
  check();
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  for (const entry of INCLUDE) {
    const src = path.join(REPO, entry);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, path.join(OUT, entry), { recursive: true, filter: keep, dereference: true });
  }
  await icon();
  console.log(`stage: Rumi copied to ${path.relative(DESKTOP, OUT)}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`stage: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { keep, INCLUDE };
