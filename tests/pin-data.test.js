const fs = require('fs');
const os = require('os');
const path = require('path');
const { pinDataDirs } = require('../lib/pin-data');

const REPO = path.resolve(__dirname, '../..');

let dir;
let installEnv;
const data = { db: path.join('/u', 'Rumi', 'db'), channelState: path.join('/u', 'Rumi', 'channel-state') };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rumi-pin-'));
  installEnv = path.join(dir, '.env');
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const read = () => fs.readFileSync(installEnv, 'utf8');

describe('pinDataDirs', () => {
  test('first run: .env is created from the template with the data folders filled in', () => {
    expect(pinDataDirs({ rumiRoot: REPO, installEnv, data })).toBe(true);
    expect(read()).toContain(`RUMI_DB_DIR=${data.db}`);
    expect(read()).toContain(`CHANNEL_STATE_DIR=${data.channelState}`);
    // The rest of the template came along.
    expect(read()).toContain('CHANNEL_DRIVER=');
  });

  test("the template's empty RUMI_DB_DIR is replaced, not left to override the app", () => {
    fs.writeFileSync(installEnv, 'OPENROUTER_API_KEY=k\nRUMI_DB_DIR=\nCHANNEL_STATE_DIR=.channel-state\n');
    pinDataDirs({ rumiRoot: REPO, installEnv, data });
    expect(read()).toBe(`OPENROUTER_API_KEY=k\nRUMI_DB_DIR=${data.db}\nCHANNEL_STATE_DIR=${data.channelState}\n`);
  });

  test('already right: the file is not rewritten', () => {
    fs.writeFileSync(installEnv, `RUMI_DB_DIR=${data.db}\nCHANNEL_STATE_DIR=${data.channelState}\n`);
    const before = fs.statSync(installEnv).mtimeMs;
    expect(pinDataDirs({ rumiRoot: REPO, installEnv, data })).toBe(false);
    expect(fs.statSync(installEnv).mtimeMs).toBe(before);
  });
});
