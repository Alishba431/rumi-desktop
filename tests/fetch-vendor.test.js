const fs = require('fs');
const os = require('os');
const path = require('path');
const { DOWNLOADS, LICENSES, copyNotices } = require('../scripts/fetch-vendor');

describe('licence notices shipped with the bundled runtimes', () => {
  test('Redis carries its BSD licence and the notices for its DLLs', () => {
    const notices = DOWNLOADS.redis.notices;
    expect(notices).toEqual(expect.arrayContaining(['THIRD-PARTY-NOTICES.txt', 'COPYING-redis.txt']));
    for (const file of notices) expect(fs.existsSync(path.join(LICENSES, 'redis', file))).toBe(true);
  });

  test('every bundled DLL is named in the notices file', () => {
    const text = fs.readFileSync(path.join(LICENSES, 'redis', 'THIRD-PARTY-NOTICES.txt'), 'utf8');
    for (const file of DOWNLOADS.redis.files.filter((f) => /\.(dll|exe)$/.test(f))) expect(text).toContain(file);
  });

  test('Node ships its own LICENSE from the download', () => {
    expect(DOWNLOADS.node.files).toContain('LICENSE');
  });

  test('copyNotices puts the licence files next to the program', () => {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'rumi-notices-'));
    try {
      copyNotices('redis', DOWNLOADS.redis, target);
      expect(fs.readdirSync(target).sort()).toEqual([...DOWNLOADS.redis.notices].sort());
      expect(fs.readFileSync(path.join(target, 'COPYING-redis.txt'), 'utf8')).toMatch(/Redistribution and use in source and binary forms/);
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
    }
  });

  test('a runtime without notices copies nothing', () => {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'rumi-notices-'));
    try {
      copyNotices('node', DOWNLOADS.node, target);
      expect(fs.readdirSync(target)).toEqual([]);
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
    }
  });
});
