const path = require('path');
const { childEnv } = require('../lib/child-env');

const l = {
  binDirs: ['/r/vendor/node', '/r/vendor/redis'],
  ownsData: true,
  data: { db: '/u/db', channelState: '/u/channel-state' },
};

describe('childEnv', () => {
  test('sets desktop mode, keeps data in the user folder and uses the zero-AWS queue', () => {
    const env = childEnv({ PATH: '/usr/bin' }, l);
    expect(env).toMatchObject({
      RUMI_DESKTOP: '1',
      RUMI_DB_DIR: '/u/db',
      CHANNEL_STATE_DIR: '/u/channel-state',
      QUEUE_DRIVER: 'bullmq',
      TZ: 'UTC',
      RUMI_NO_OPEN: '1',
    });
  });

  test('puts the bundled runtimes first on PATH', () => {
    const env = childEnv({ PATH: '/usr/bin' }, l);
    expect(env.PATH).toBe(['/r/vendor/node', '/r/vendor/redis', '/usr/bin'].join(path.delimiter));
  });

  test('Windows spells it Path: that key is updated, and no second PATH is added', () => {
    const env = childEnv({ Path: 'C:\\Windows' }, l);
    expect(env.Path.startsWith('/r/vendor/node')).toBe(true);
    expect(env.PATH).toBeUndefined();
  });

  test('extra values win, and Electron-only variables are dropped', () => {
    const env = childEnv({ PATH: '', ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ATTACH_CONSOLE: '1' }, l, { PORT: '4000' });
    expect(env.PORT).toBe('4000');
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(env.ELECTRON_NO_ATTACH_CONSOLE).toBeUndefined();
  });

  test("development: the checkout's own data folders are left alone", () => {
    const env = childEnv({ PATH: '' }, { ...l, ownsData: false });
    expect(env.RUMI_DB_DIR).toBeUndefined();
    expect(env.CHANNEL_STATE_DIR).toBeUndefined();
    expect(env.RUMI_DESKTOP).toBe('1');
  });

  test('installed app: production, because the installer leaves out dev-only packages such as pino-pretty', () => {
    expect(childEnv({ PATH: '', NODE_ENV: 'development' }, l).NODE_ENV).toBe('production');
  });

  test("development: NODE_ENV is left as the checkout's own", () => {
    expect(childEnv({ PATH: '' }, { ...l, ownsData: false }).NODE_ENV).toBeUndefined();
    expect(childEnv({ PATH: '', NODE_ENV: 'development' }, { ...l, ownsData: false }).NODE_ENV).toBe('development');
  });

  test('does not change the env it was given', () => {
    const base = { PATH: '/usr/bin' };
    childEnv(base, l);
    expect(base).toEqual({ PATH: '/usr/bin' });
  });
});
