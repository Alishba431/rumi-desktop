const fs = require('fs');
const os = require('os');
const path = require('path');
const { restore, save } = require('../lib/env-mirror');

let dir;
let installEnv;
let savedEnv;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rumi-mirror-'));
  installEnv = path.join(dir, 'install', '.env');
  savedEnv = path.join(dir, 'user', '.env');
  fs.mkdirSync(path.dirname(installEnv));
  fs.mkdirSync(path.dirname(savedEnv));
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const touch = (file, text, secondsAgo) => {
  fs.writeFileSync(file, text);
  const t = new Date(Date.now() - secondsAgo * 1000);
  fs.utimesSync(file, t, t);
};

describe('restore (app start)', () => {
  test('after an update wiped the install folder, the saved .env comes back', () => {
    touch(savedEnv, 'A=1\n', 10);
    expect(restore({ installEnv, savedEnv })).toBe('restored');
    expect(fs.readFileSync(installEnv, 'utf8')).toBe('A=1\n');
  });

  test('a newer install .env (saved just before a crash) is kept and saved', () => {
    touch(savedEnv, 'A=old\n', 100);
    touch(installEnv, 'A=new\n', 1);
    expect(restore({ installEnv, savedEnv })).toBe('saved');
    expect(fs.readFileSync(savedEnv, 'utf8')).toBe('A=new\n');
  });

  test('first run: nothing to do', () => {
    expect(restore({ installEnv, savedEnv })).toBe('none');
    expect(fs.existsSync(installEnv)).toBe(false);
  });

  test('identical files: nothing copied', () => {
    touch(savedEnv, 'A=1\n', 100);
    touch(installEnv, 'A=1\n', 1);
    expect(restore({ installEnv, savedEnv })).toBe('same');
  });
});

describe('save (after every change)', () => {
  test('copies the install .env to the user folder', () => {
    fs.writeFileSync(installEnv, 'B=2\n');
    expect(save({ installEnv, savedEnv })).toBe(true);
    expect(fs.readFileSync(savedEnv, 'utf8')).toBe('B=2\n');
  });

  test('no install .env yet: nothing saved, and an old saved one is not deleted', () => {
    fs.writeFileSync(savedEnv, 'C=3\n');
    expect(save({ installEnv, savedEnv })).toBe(false);
    expect(fs.readFileSync(savedEnv, 'utf8')).toBe('C=3\n');
  });

  test('unchanged: not rewritten', () => {
    fs.writeFileSync(installEnv, 'D=4\n');
    fs.writeFileSync(savedEnv, 'D=4\n');
    expect(save({ installEnv, savedEnv })).toBe(false);
  });

  test('an empty install .env (caught mid-write) never overwrites a saved one', () => {
    fs.writeFileSync(installEnv, '');
    fs.writeFileSync(savedEnv, 'E=5\n');
    expect(save({ installEnv, savedEnv })).toBe(false);
    expect(fs.readFileSync(savedEnv, 'utf8')).toBe('E=5\n');
  });
});
