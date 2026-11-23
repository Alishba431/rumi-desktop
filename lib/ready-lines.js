/**
 * ready-lines -- the output lines the desktop app waits for.
 *
 * The same lines Pinokio's scripts watch (pinokio/onboard.js, scripts/redis.js),
 * so the two launchers agree on what "started" means.
 *
 * @module desktop/ready-lines
 */

/** pinokio/onboarding/server.js prints this once it is listening. */
function wizardUrl(line) {
  const match = /Rumi setup is ready at (http:\/\/\S+)/.exec(line);
  return match ? match[1] : null;
}

/** pinokio/scripts/local-redis.js has finished deciding: up, reused, not needed, or failed. */
function redisSettled(line) {
  return /Ready to accept connections|Address already in use|no local Redis was started|Could not start redis-server/.test(line);
}

/** Turns a stream of chunks into whole lines. */
class LineSplitter {
  constructor(onLine) {
    this.onLine = onLine;
    this.rest = '';
  }

  push(chunk) {
    const parts = (this.rest + String(chunk)).split(/\r?\n/);
    this.rest = parts.pop();
    parts.forEach((line) => this.onLine(line));
  }

  flush() {
    if (this.rest) this.onLine(this.rest);
    this.rest = '';
  }
}

module.exports = { wizardUrl, redisSettled, LineSplitter };
