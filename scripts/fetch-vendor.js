#!/usr/bin/env node
/**
 * fetch-vendor -- download the runtimes the installer carries, so the person
 * installing Rumi needs nothing else on their machine:
 *
 *   vendor/node/   portable Node.js (runs Rumi; Electron's own Node does not,
 *                  so Rumi's native modules need no Electron rebuild)
 *   vendor/redis/  Redis, pinned to 7.2, the last Redis line under the BSD
 *                  licence (7.4+ is RSAL/SSPL/AGPL).
 *                  Windows: the redis-windows msys2 build.
 *                  Linux:   built here from the official source release (there
 *                  is no official Linux binary), so build on the oldest Linux
 *                  you support -- the binary needs that glibc or newer.
 *
 * Neither Redis download carries licence files, so the notices for Redis and
 * what it bundles live in licenses/<dir>/ and are copied in next to
 * redis-server.
 *
 * Every download is checked against a pinned SHA-256. To update a version,
 * change it here together with its hash (Node publishes SHASUMS256.txt, Redis
 * publishes github.com/redis/redis-hashes).
 *
 * Usage: node scripts/fetch-vendor.js        (Windows x64 or Linux x64)
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const VENDOR = path.resolve(__dirname, '..', 'vendor');
const LICENSES = path.resolve(__dirname, '..', 'licenses');

/**
 * Per platform, per runtime:
 *   files   paths inside `folder` to copy into vendor/<name>/ (flattened to the basename)
 *   build   optional command run inside `folder` before copying (make, for Linux Redis)
 *   strip   strip debug symbols from the copied programs
 *   notices licence files copied from licenses/<noticesDir>/
 */
const DOWNLOADS = {
  win32: {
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
      // BSD for Redis, plus the DLLs' own licences.
      noticesDir: 'redis',
      notices: ['THIRD-PARTY-NOTICES.txt', 'COPYING-redis.txt', 'LICENSE-msys2-runtime.txt',
        'LGPL-3.0.txt', 'GPL-3.0.txt', 'GCC-RUNTIME-EXCEPTION-3.1.txt', 'LICENSE-openssl.txt'],
    },
  },
  linux: {
    node: {
      url: 'https://nodejs.org/dist/v22.23.5/node-v22.23.5-linux-x64.tar.gz',
      sha256: 'c54118104acc524633b5abe106bbf44a53126ec8b4e5fa105cb92b5d7de8a1a1',
      folder: 'node-v22.23.5-linux-x64',
      files: ['bin/node', 'LICENSE'],
    },
    redis: {
      url: 'https://download.redis.io/releases/redis-7.2.16.tar.gz',
      sha256: '960a8ec15e34ff40e57ff16837b26b33bd81f2da6d24497bb63de532a323a18e',
      folder: 'redis-7.2.16',
      // No TLS (Rumi's local Redis is loopback only), so no OpenSSL to bundle.
      build: ['make', ['-j', String(Math.max(1, os.cpus().length)), 'BUILD_TLS=no']],
      files: ['src/redis-server', 'src/redis-cli'],
      // Drop the debug symbols Redis builds with (-g): 24 MB down to a few.
      strip: true,
      // BSD for Redis, plus the libraries compiled into it.
      noticesDir: 'redis-linux',
      notices: ['THIRD-PARTY-NOTICES.txt', 'COPYING-redis.txt', 'LICENSE-jemalloc.txt',
        'LICENSE-hiredis.txt', 'LICENSE-lua.txt', 'LICENSE-linenoise.txt',
        'LICENSE-hdr_histogram.txt', 'COPYING-hdr_histogram.txt', 'LICENSE-fpconv.txt'],
    },
  },
};

/** The runtimes for one platform, or null when there is no installer for it. */
function downloadsFor(platform) {
  return DOWNLOADS[platform] || null;
}

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** .zip: bsdtar on Windows 10+, unzip elsewhere. .tar.gz: tar everywhere. */
function extract(archive, dest) {
  if (archive.endsWith('.tar.gz')) execFileSync('tar', ['-xzf', archive, '-C', dest]);
  else if (process.platform === 'win32') execFileSync('tar', ['-xf', archive, '-C', dest]);
  else execFileSync('unzip', ['-q', archive, '-d', dest]);
}

/** Copy a runtime's licence notices (licenses/<noticesDir>/) into its vendor folder. */
function copyNotices(spec, target) {
  for (const file of spec.notices || []) {
    fs.copyFileSync(path.join(LICENSES, spec.noticesDir, file), path.join(target, file));
  }
}

async function fetchOne(name, spec) {
  const target = path.join(VENDOR, name);
  const present = spec.files.every((f) => fs.existsSync(path.join(target, path.basename(f))));
  if (present) {
    copyNotices(spec, target);
    console.log(`fetch-vendor: ${name} already present`);
    return;
  }
  console.log(`fetch-vendor: downloading ${spec.url}`);
  const body = await download(spec.url);
  const hash = crypto.createHash('sha256').update(body).digest('hex');
  if (hash !== spec.sha256) throw new Error(`${name}: checksum mismatch (got ${hash})`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), `rumi-${name}-`));
  try {
    const archive = path.join(work, path.basename(new URL(spec.url).pathname));
    fs.writeFileSync(archive, body);
    extract(archive, work);
    const root = path.join(work, spec.folder);
    if (spec.build) {
      console.log(`fetch-vendor: building ${name} (${spec.build[0]})`);
      execFileSync(spec.build[0], spec.build[1], { cwd: root, stdio: 'inherit' });
    }
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    for (const file of spec.files) {
      const dest = path.join(target, path.basename(file));
      fs.copyFileSync(path.join(root, file), dest);
      fs.chmodSync(dest, fs.statSync(path.join(root, file)).mode);
      if (spec.strip) execFileSync('strip', [dest]);
    }
    copyNotices(spec, target);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`fetch-vendor: ${name} ready in vendor/${name}`);
}

async function main() {
  const downloads = downloadsFor(process.platform);
  if (!downloads || process.arch !== 'x64') {
    throw new Error(`no installer for ${process.platform}-${process.arch} (Windows and Linux x64 only)`);
  }
  for (const [name, spec] of Object.entries(downloads)) await fetchOne(name, spec);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`fetch-vendor: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { DOWNLOADS, LICENSES, downloadsFor, copyNotices };
