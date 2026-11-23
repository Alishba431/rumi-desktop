const path = require('path');
const { layout } = require('../lib/layout');

describe('layout', () => {
  const userData = path.join('/u', 'Rumi');

  test('packaged: Rumi and the bundled runtimes come from resources', () => {
    const exists = () => true;
    const l = layout({ isPackaged: true, resourcesPath: '/r', appDir: '/r/app.asar', userData, platform: 'win32', exists });
    expect(l.rumiRoot).toBe(path.join('/r', 'rumi'));
    expect(l.node).toBe(path.join('/r', 'vendor', 'node', 'node.exe'));
    expect(l.binDirs).toEqual([path.join('/r', 'vendor', 'node'), path.join('/r', 'vendor', 'redis')]);
    expect(l.ownsData).toBe(true);
  });

  test('development: Rumi is the checkout around desktop/, and missing runtimes fall back to PATH', () => {
    const l = layout({ isPackaged: false, resourcesPath: '/x', appDir: '/repo/desktop', userData, platform: 'linux', exists: () => false });
    expect(l.rumiRoot).toBe(path.resolve('/repo'));
    expect(l.node).toBe('node');
    expect(l.binDirs).toEqual([]);
    // A developer's checkout keeps its own .env, database and WhatsApp session.
    expect(l.ownsData).toBe(false);
  });

  test('user data lives outside the install folder, so updates keep it', () => {
    const l = layout({ isPackaged: true, resourcesPath: '/r', appDir: '/r/app.asar', userData, platform: 'win32', exists: () => true });
    expect(l.data).toEqual({
      root: userData,
      env: path.join(userData, '.env'),
      db: path.join(userData, 'db'),
      channelState: path.join(userData, 'channel-state'),
      logs: path.join(userData, 'logs'),
      setupDone: path.join(userData, 'setup-done'),
    });
    expect(l.installEnv).toBe(path.join('/r', 'rumi', '.env'));
  });
});
