/**
 * env-mirror -- keeps the person's .env safe from updates.
 *
 * Rumi reads and writes .env at its repo root, which in the installed app is
 * inside the install folder -- and the installer replaces that folder on every
 * update. Rather than teach twenty Rumi files a new .env location, the app
 * keeps a copy in the user folder: saved after every change, put back on start.
 *
 * @module desktop/env-mirror
 */

const fs = require('fs');
const path = require('path');

function read(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function mtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

/** Write via a temp file, so a crash mid-copy never leaves half a .env. */
function copy(text, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, dest);
}

/**
 * On app start. The newer of the two wins; normally that is the saved copy,
 * because an update has just removed the install one.
 *
 * @returns {'restored'|'saved'|'same'|'none'}
 */
function restore({ installEnv, savedEnv }) {
  const saved = read(savedEnv);
  const installed = read(installEnv);
  if (saved === null && installed === null) return 'none';
  if (saved === installed) return 'same';
  if (installed && (saved === null || mtime(installEnv) > mtime(savedEnv))) {
    copy(installed, savedEnv);
    return 'saved';
  }
  copy(saved, installEnv);
  return 'restored';
}

/**
 * After a change to the install .env. An empty or missing file is never
 * copied: it is a write caught half-way, not something the person meant.
 *
 * @returns {boolean} true if the saved copy was updated
 */
function save({ installEnv, savedEnv }) {
  const installed = read(installEnv);
  if (!installed) return false;
  if (installed === read(savedEnv)) return false;
  copy(installed, savedEnv);
  return true;
}

module.exports = { restore, save };
