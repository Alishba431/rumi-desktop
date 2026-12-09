/**
 * child-env -- the environment every Rumi process gets from the desktop app.
 *
 * Set in the process environment rather than written to .env: dotenv never
 * overrides a variable that is already set, so these win over whatever .env
 * says, and the person's .env stays exactly what they saved.
 *
 * @module desktop/child-env
 */

const path = require('path');

/** Electron's own switches; a child node.exe must never see them. */
const DROP = ['ELECTRON_RUN_AS_NODE', 'ELECTRON_NO_ATTACH_CONSOLE'];

/**
 * @param {NodeJS.ProcessEnv} base the app's environment
 * @param {{binDirs: string[], data: {db: string, channelState: string}}} l from layout()
 * @param {Record<string, string>} [extra] per-process values (PORT)
 */
function childEnv(base, l, extra = {}) {
  const env = { ...base };
  for (const key of DROP) delete env[key];

  // Windows keeps it as `Path`; adding a second `PATH` beside it would leave
  // which one a child sees up to chance.
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  env[pathKey] = [...l.binDirs, env[pathKey] || ''].filter(Boolean).join(path.delimiter);

  return {
    ...env,
    RUMI_DESKTOP: '1',
    // The person's data, outside the install folder that updates replace.
    // (Also written into .env by pin-data.js, which is what `rumi start` reads.)
    ...(l.ownsData ? { RUMI_DB_DIR: l.data.db, CHANNEL_STATE_DIR: l.data.channelState } : {}),
    // The installer ships production packages only. Outside production Rumi's
    // logger asks for pino-pretty, a dev-only package, and the wizard's
    // WhatsApp pairing worker loads that logger before any .env is read.
    // A checkout has dev packages, so it keeps its own NODE_ENV.
    ...(l.ownsData ? { NODE_ENV: 'production' } : {}),
    // The same three Pinokio's start.js injects: BullMQ needs only Redis (the
    // template's `sqs` would need AWS), stored timestamps are read as UTC,
    // and the app shows the console itself, so no browser tab.
    QUEUE_DRIVER: 'bullmq',
    TZ: 'UTC',
    RUMI_NO_OPEN: '1',
    ...extra,
  };
}

module.exports = { childEnv };
