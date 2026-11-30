const fs = require('fs');
const os = require('os');
const path = require('path');
const { prepareWritableRoot } = require('../lib/writable-root');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rumi-wr-')); });
afterEach(() => {
  // Undo the read-only flag so cleanup works.
  for (const dir of [path.join(tmp, 'shipped'), path.join(tmp, 'shipped', 'bot')]) {
    try { fs.chmodSync(dir, 0o755); } catch { /* not there */ }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

function write(file, text = 'x') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function shipped() {
  const src = path.join(tmp, 'shipped');
  write(path.join(src, 'package.json'), '{"name":"rumi"}');
  write(path.join(src, '.env.template'), 'A=1\n');
  write(path.join(src, 'bin', 'rumi.js'), 'cli');
  write(path.join(src, 'bot', 'index.js'), 'bot');
  write(path.join(src, 'node_modules', 'pg', 'index.js'), 'pg');
  write(path.join(src, 'bot', 'node_modules', 'sharp', 'index.js'), 'sharp');
  write(path.join(src, 'pinokio', 'node_modules', 'express', 'index.js'), 'express');
  return src;
}

test('copies Rumi\'s own code and links each node_modules back to the shipped copy', () => {
  const source = shipped();
  const target = path.join(tmp, 'user', 'app');
  expect(prepareWritableRoot({ source, target, stamp: 'v1' })).toBe(true);

  expect(fs.readFileSync(path.join(target, 'bot', 'index.js'), 'utf8')).toBe('bot');
  expect(fs.lstatSync(path.join(target, 'bot', 'index.js')).isSymbolicLink()).toBe(false);
  for (const nm of ['node_modules', 'bot/node_modules', 'pinokio/node_modules']) {
    const link = path.join(target, nm);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(link)).toBe(fs.realpathSync(path.join(source, nm)));
  }
  expect(fs.readFileSync(path.join(target, 'node_modules', 'pg', 'index.js'), 'utf8')).toBe('pg');
});

test('the copy is writable even when the shipped folder is not (an /opt install)', () => {
  const source = shipped();
  fs.chmodSync(path.join(source, 'bot'), 0o555);
  fs.chmodSync(source, 0o555);
  const target = path.join(tmp, 'user', 'app');
  prepareWritableRoot({ source, target, stamp: 'v1' });
  fs.copyFileSync(path.join(target, '.env.template'), path.join(target, '.env'));
  fs.writeFileSync(path.join(target, 'bot', 'state.json'), '{}');
  expect(fs.existsSync(path.join(target, '.env'))).toBe(true);
});

test('same stamp: nothing is copied again, and files Rumi wrote are kept', () => {
  const source = shipped();
  const target = path.join(tmp, 'user', 'app');
  prepareWritableRoot({ source, target, stamp: 'v1' });
  write(path.join(target, '.env'), 'KEY=mine\n');
  expect(prepareWritableRoot({ source, target, stamp: 'v1' })).toBe(false);
  expect(fs.readFileSync(path.join(target, '.env'), 'utf8')).toBe('KEY=mine\n');
});

test('new stamp (an update): the code is replaced, files no longer shipped are gone, .env is kept', () => {
  const source = shipped();
  const target = path.join(tmp, 'user', 'app');
  prepareWritableRoot({ source, target, stamp: 'v1' });
  write(path.join(target, '.env'), 'KEY=mine\n');
  write(path.join(target, 'bot', 'old.js'), 'stale');
  write(path.join(source, 'bot', 'index.js'), 'bot v2');

  expect(prepareWritableRoot({ source, target, stamp: 'v2' })).toBe(true);
  expect(fs.readFileSync(path.join(target, 'bot', 'index.js'), 'utf8')).toBe('bot v2');
  expect(fs.existsSync(path.join(target, 'bot', 'old.js'))).toBe(false);
  expect(fs.readFileSync(path.join(target, '.env'), 'utf8')).toBe('KEY=mine\n');
});

test('an interrupted copy (no stamp written) is redone on the next start', () => {
  const source = shipped();
  const target = path.join(tmp, 'user', 'app');
  write(path.join(target, 'bot', 'half.js'), 'partial');
  expect(prepareWritableRoot({ source, target, stamp: 'v1' })).toBe(true);
  expect(fs.existsSync(path.join(target, 'bot', 'half.js'))).toBe(false);
  expect(fs.existsSync(path.join(target, 'bin', 'rumi.js'))).toBe(true);
});
