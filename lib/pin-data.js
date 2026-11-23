/**
 * pin-data -- write the user-folder data locations into .env itself.
 *
 * Setting them in the child environment (child-env.js) is not enough:
 * `rumi start` decides where the built-in database lives from the process
 * environment with .env layered ON TOP (bin/rumi.js settingsEnv), so the
 * template's empty `RUMI_DB_DIR=` would win and put the database back inside
 * the install folder -- which the next update deletes.
 *
 * Uses Rumi's own .env writer, which patches lines in place and creates the
 * file from .env.template on first run.
 *
 * @module desktop/pin-data
 */

const fs = require('fs');
const path = require('path');

/**
 * @param {{rumiRoot: string, installEnv: string, data: {db: string, channelState: string}}} opts
 * @returns {boolean} true if .env was written
 */
function pinDataDirs({ rumiRoot, installEnv, data }) {
  // Rumi's copy inside the package, found at run time (not a path in this repo's tree).
  const envFileModule = path.join(rumiRoot, 'bot', 'scripts', 'setup', 'env-file.js');
  const { readEnvFile, writeEnvVars } = require(envFileModule);
  const want = { RUMI_DB_DIR: data.db, CHANNEL_STATE_DIR: data.channelState };
  const have = fs.existsSync(installEnv) ? readEnvFile(installEnv) : {};
  const updates = Object.fromEntries(Object.entries(want).filter(([key, value]) => have[key] !== value));
  if (!Object.keys(updates).length) return false;
  writeEnvVars(installEnv, updates, { fromTemplatePath: path.join(rumiRoot, '.env.template') });
  return true;
}

module.exports = { pinDataDirs };
