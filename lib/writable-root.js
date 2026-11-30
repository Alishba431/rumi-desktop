/**
 * writable-root -- a copy of Rumi that the person can write to, for installs
 * where the shipped copy is read-only.
 *
 * Rumi writes into its own folder: .env most of all (found from __dirname in a
 * dozen files), and a few small state files. The Windows installer puts the app
 * in the person's own folder, so that just works. The Ubuntu .deb installs to
 * /opt (owned by root) and an AppImage runs from a read-only image, so there
 * the app runs Rumi from a copy in the user folder instead.
 *
 * Only Rumi's own code is copied (about 30 MB). Every node_modules folder
 * becomes a link back to the shipped one (about 900 MB), which Rumi only
 * reads. Node resolves a package through the link to its real path, so
 * packages load from the shipped copy as they always did.
 *
 * The copy is made again only when the shipped Rumi changes (`stamp`): an
 * update. Then the code is replaced and only .env is carried over (it is also
 * kept in the user folder by env-mirror.js).
 *
 * @module desktop/writable-root
 */

const fs = require('fs');
const path = require('path');

const STAMP_FILE = '.desktop-stamp';
/** Files Rumi writes that survive an update. */
const KEEP = ['.env'];

function readStamp(target) {
  try {
    return fs.readFileSync(path.join(target, STAMP_FILE), 'utf8');
  } catch {
    return null;
  }
}

/**
 * Copy `src` into `dest`. Files and folders get the shipped mode plus owner
 * write, so the copy is writable even when the shipped one is not. A folder
 * named node_modules is linked, not copied.
 */
function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.chmodSync(dest, (fs.statSync(src).mode & 0o777) | 0o700);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory() && entry.name === 'node_modules') {
      fs.symlinkSync(from, to, 'dir');
    } else if (entry.isDirectory()) {
      copyTree(from, to);
    } else if (entry.isSymbolicLink()) {
      fs.symlinkSync(fs.readlinkSync(from), to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
      fs.chmodSync(to, (fs.statSync(from).mode & 0o777) | 0o600);
    }
  }
}

/**
 * Make (or refresh) the writable copy of Rumi.
 *
 * @param {{source: string, target: string, stamp: string}} opts
 *   source  the shipped Rumi (read-only is fine)
 *   target  where the writable copy lives, in the user folder
 *   stamp   identifies the shipped Rumi; a different one means an update
 * @returns {boolean} true when the copy was (re)made
 */
function prepareWritableRoot({ source, target, stamp }) {
  if (readStamp(target) === stamp) return false;

  // Build beside the old copy, then swap, so a crash mid-copy never leaves a
  // half copy marked as done (the stamp is written last).
  const fresh = `${target}.new`;
  fs.rmSync(fresh, { recursive: true, force: true });
  copyTree(source, fresh);
  for (const name of KEEP) {
    const old = path.join(target, name);
    if (fs.existsSync(old)) fs.copyFileSync(old, path.join(fresh, name));
  }
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(fresh, target);
  fs.writeFileSync(path.join(target, STAMP_FILE), stamp);
  return true;
}

module.exports = { prepareWritableRoot, STAMP_FILE };
