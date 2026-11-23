#!/usr/bin/env node
/**
 * fetch-vendor -- download the runtimes the Windows installer carries, so the
 * person installing Rumi needs nothing else on their machine:
 *
 *   vendor/node/   portable Node.js (runs Rumi; Electron's own Node does not,
 *                  so Rumi's native modules need no Electron rebuild)
 *   vendor/redis/  Redis for Windows, msys2 build. Pinned to 7.2, the last
 *                  Redis line under the BSD licence (7.4+ is RSAL/SSPL/AGPL).
 *
 * The Redis zip has no licence files, so the notices for Redis and its DLLs
 * live in licenses/redis/ and are copied in next to redis-server.exe.
 *
 * Every download is checked against a pinned SHA-256. To update a version,
 * change it here together with its hash (Node publishes SHASUMS256.txt).
 *
 * Usage: node scripts/fetch-vendor.js        (Windows x64 only)
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const VENDOR = path.resolve(__dirname, '..', 'vendor');
const LICENSES = path.resolve(__dirname, '..', 'licenses');

const DOWNLOADS = {
  node: {
    url: 'https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x64.zip',
    sha256: '4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3',
    folder: 'node-v22.23.5-win-x64',
    files: ['node.exe', 'LICENSE'],
  },
  redis: {
    url: 'https://github.com/redis-windows/redis-windows/releases/download/7.2.16/Redis-7.2.16-Windows-x64-msys2.zip',
    sha256: 'bcbfda1dda027beaea4d616f8992f9b6353613c1b1f4d0e4a6776940bb036347',
    folder: 'Redis-7.2.16-Windows-x64-msys2',
    files: ['redis-server.exe', 'redis-cli.exe', 'msys-2.0.dll', 'msys-crypto-3.dll',
      'msys-gcc_s-seh-1.dll', 'msys-ssl-3.dll', 'msys-stdc++-6.dll', 'README.md'],
    // From licenses/redis/: BSD for Redis, plus the DLLs' own licences.
    notices: ['THIRD-PARTY-NOTICES.txt', 'COPYING-redis.txt', 'LICENSE-msys2-runtime.txt',
      'LGPL-3.0.txt', 'GPL-3.0.txt', 'GCC-RUNTIME-EXCEPTION-3.1.txt', 'LICENSE-openssl.txt'],
  },
};

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Windows 10+ ships bsdtar, which reads zip; elsewhere use unzip. */
function unzip(zip, dest) {
  if (process.platform === 'win32') execFileSync('tar', ['-xf', zip, '-C', dest]);
  else execFileSync('unzip', ['-q', zip, '-d', dest]);
}

/** Copy a runtime's licence notices (licenses/<name>/) into its vendor folder. */
function copyNotices(name, spec, target) {
  for (const file of spec.notices || []) {
    fs.copyFileSync(path.join(LICENSES, name, file), path.join(target, file));
  }
}

async function fetchOne(name, spec) {
  const target = path.join(VENDOR, name);
  if (spec.files.every((f) => fs.existsSync(path.join(target, f)))) {
    copyNotices(name, spec, target);
    console.log(`fetch-vendor: ${name} already present`);
    return;
  }
  console.log(`fetch-vendor: downloading ${spec.url}`);
  const body = await download(spec.url);
  const hash = crypto.createHash('sha256').update(body).digest('hex');
  if (hash !== spec.sha256) throw new Error(`${name}: checksum mismatch (got ${hash})`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), `rumi-${name}-`));
  try {
    const zip = path.join(work, `${name}.zip`);
    fs.writeFileSync(zip, body);
    unzip(zip, work);
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    for (const file of spec.files) fs.copyFileSync(path.join(work, spec.folder, file), path.join(target, file));
    copyNotices(name, spec, target);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`fetch-vendor: ${name} ready in vendor/${name}`);
}

async function main() {
  for (const [name, spec] of Object.entries(DOWNLOADS)) await fetchOne(name, spec);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`fetch-vendor: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { DOWNLOADS, LICENSES, copyNotices };
