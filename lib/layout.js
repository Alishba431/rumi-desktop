/**
 * layout -- where everything lives, for the installed app and for development.
 *
 * Installed (electron-builder, per-user NSIS):
 *   <install>/resources/rumi/         the Rumi code, node_modules included
 *   <install>/resources/vendor/node/  a portable node.exe
 *   <install>/resources/vendor/redis/ redis-server.exe
 *   %APPDATA%/Rumi/                   what the person owns: .env, database,
 *                                     WhatsApp session, logs
 *
 * The install folder is replaced on every update, so nothing the person
 * saved may live only there (see env-mirror.js for .env).
 *
 * Installed on Linux (.deb in /opt, or an AppImage) that folder is read-only,
 * so Rumi runs from a writable copy, ~/.config/Rumi/app (writable-root.js);
 * `shippedRoot` is where that copy comes from.
 *
 * In development (`npm start` in desktop/), Rumi is the checkout around this
 * folder and node / redis-server come from PATH.
 *
 * @module desktop/layout
 */

const fs = require('fs');
const path = require('path');

/**
 * @param {{isPackaged: boolean, resourcesPath: string, appDir: string, userData: string,
 *   platform: string, exists?: (file: string) => boolean}} opts
 */
function layout({ isPackaged, resourcesPath, appDir, userData, platform, exists = fs.existsSync }) {
  const shippedRoot = isPackaged ? path.join(resourcesPath, 'rumi') : path.resolve(appDir, '..');
  // Windows installs per user, so its install folder is writable; Linux's is not.
  const copyRumi = isPackaged && platform !== 'win32';
  const rumiRoot = copyRumi ? path.join(userData, 'app') : shippedRoot;
  const vendor = isPackaged ? path.join(resourcesPath, 'vendor') : path.join(appDir, 'vendor');
  const exe = platform === 'win32' ? '.exe' : '';

  const nodeDir = path.join(vendor, 'node');
  const redisDir = path.join(vendor, 'redis');
  const bundledNode = path.join(nodeDir, `node${exe}`);
  const hasNode = exists(bundledNode);
  const hasRedis = exists(path.join(redisDir, `redis-server${exe}`));

  return {
    rumiRoot,
    shippedRoot,
    copyRumi,
    node: hasNode ? bundledNode : 'node',
    // Prepended to PATH for every child: Rumi's own scripts spawn `redis-server`
    // and `node` by name.
    binDirs: [hasNode && nodeDir, hasRedis && redisDir].filter(Boolean),
    // Installed: the database and WhatsApp session move to the user folder.
    // In development they stay wherever the checkout's own .env says.
    ownsData: isPackaged,
    installEnv: path.join(rumiRoot, '.env'),
    data: {
      root: userData,
      env: path.join(userData, '.env'),
      db: path.join(userData, 'db'),
      channelState: path.join(userData, 'channel-state'),
      logs: path.join(userData, 'logs'),
      setupDone: path.join(userData, 'setup-done'),
    },
  };
}

module.exports = { layout };
