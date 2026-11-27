const fs = require('fs');
const os = require('os');
const path = require('path');
const { DOWNLOADS, LICENSES, downloadsFor, copyNotices } = require('../scripts/fetch-vendor');

const PLATFORMS = ['win32', 'linux'];

function inTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rumi-notices-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('downloadsFor', () => {
  test('Windows and Linux each get Node and Redis', () => {
    for (const platform of PLATFORMS) expect(Object.keys(downloadsFor(platform)).sort()).toEqual(['node', 'redis']);
  });

  test('no installer for other platforms', () => {
    expect(downloadsFor('darwin')).toBeNull();
  });

  test('every download is pinned to a SHA-256', () => {
    for (const platform of PLATFORMS) {
      for (const spec of Object.values(DOWNLOADS[platform])) expect(spec.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  test('Linux carries node and redis-server under the names layout.js looks for', () => {
    const names = (spec) => spec.files.map((f) => path.basename(f));
    expect(names(DOWNLOADS.linux.node)).toContain('node');
    expect(names(DOWNLOADS.linux.redis)).toEqual(expect.arrayContaining(['redis-server', 'redis-cli']));
  });

  test('Linux Redis is built from the 7.2 source (the last BSD line)', () => {
    expect(DOWNLOADS.linux.redis.url).toMatch(/redis-7\.2\.\d+\.tar\.gz$/);
    expect(DOWNLOADS.linux.redis.build[0]).toBe('make');
  });
});

describe('licence notices shipped with the bundled runtimes', () => {
  test.each(PLATFORMS)('%s: Redis carries its BSD licence and a notices file', (platform) => {
    const spec = DOWNLOADS[platform].redis;
    expect(spec.notices).toEqual(expect.arrayContaining(['THIRD-PARTY-NOTICES.txt', 'COPYING-redis.txt']));
    for (const file of spec.notices) expect(fs.existsSync(path.join(LICENSES, spec.noticesDir, file))).toBe(true);
  });

  test.each(PLATFORMS)('%s: every licence file is named in the notices file', (platform) => {
    const spec = DOWNLOADS[platform].redis;
    const text = fs.readFileSync(path.join(LICENSES, spec.noticesDir, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
    for (const file of spec.notices.filter((f) => f !== 'THIRD-PARTY-NOTICES.txt')) expect(text).toContain(file);
  });

  test.each(PLATFORMS)('%s: every bundled program and DLL is named in the notices file', (platform) => {
    const spec = DOWNLOADS[platform].redis;
    const text = fs.readFileSync(path.join(LICENSES, spec.noticesDir, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
    const programs = spec.files.map((f) => path.basename(f)).filter((f) => /^redis-|\.dll$/.test(f));
    for (const file of programs) expect(text).toContain(file);
  });

  test.each(PLATFORMS)('%s: Node ships its own LICENSE from the download', (platform) => {
    expect(DOWNLOADS[platform].node.files).toContain('LICENSE');
  });

  test('copyNotices puts the licence files next to the program', () => {
    inTempDir((target) => {
      copyNotices(DOWNLOADS.linux.redis, target);
      expect(fs.readdirSync(target).sort()).toEqual([...DOWNLOADS.linux.redis.notices].sort());
      expect(fs.readFileSync(path.join(target, 'COPYING-redis.txt'), 'utf8')).toMatch(/Redistribution and use in source and binary forms/);
    });
  });

  test('a runtime without notices copies nothing', () => {
    inTempDir((target) => {
      copyNotices(DOWNLOADS.win32.node, target);
      expect(fs.readdirSync(target)).toEqual([]);
    });
  });
});
