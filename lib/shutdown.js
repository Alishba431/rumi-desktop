/**
 * shutdown -- stop a Rumi process tree without corrupting the database.
 *
 * The built-in database (infrastructure/db/embedded-postgres.mjs) shuts
 * Postgres down cleanly when the process that started it goes away: its stdin
 * closes. Killing the whole tree at once, as `taskkill /T /F` does, would cut
 * Postgres off mid-write instead. So the tree is stopped in two waves:
 *
 *   now:   Rumi itself (the `rumi start` process, the bot, its helpers)
 *   later: the database wrapper and Postgres, which exit on their own once
 *          their parent is gone; anything still running after a grace period
 *          is forced.
 *
 * Pure apart from listProcesses / killPid / isAlive, which main.js supplies.
 *
 * @module desktop/shutdown
 */

const DATABASE = /embedded-postgres\.mjs|postgres(\.exe)?\b|pg_ctl/i;
const GRACE_MS = 15000;

/** The root and every process under it. */
function descendants(procs, rootPid) {
  const root = procs.find((p) => p.pid === rootPid);
  if (!root) return [];
  const out = [root];
  for (let i = 0; i < out.length; i += 1) {
    for (const p of procs) if (p.ppid === out[i].pid && !out.includes(p)) out.push(p);
  }
  return out;
}

/** @returns {{now: number[], later: number[]}} */
function planShutdown(procs, rootPid) {
  const tree = descendants(procs, rootPid);
  return {
    now: tree.filter((p) => !DATABASE.test(p.command)).map((p) => p.pid),
    later: tree.filter((p) => DATABASE.test(p.command)).map((p) => p.pid),
  };
}

/**
 * Output of
 *   Get-CimInstance Win32_Process | Select ProcessId,ParentProcessId,CommandLine | ConvertTo-Json
 * which is an object rather than an array when there is only one process.
 */
function parseProcessList(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  return (Array.isArray(data) ? data : [data])
    .filter((p) => p && Number.isInteger(p.ProcessId))
    .map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, command: p.CommandLine || '' }));
}

/**
 * @param {number} rootPid
 * @param {{listProcesses: () => Promise<Array>, killPid: (pid: number) => void,
 *   isAlive: (pid: number) => boolean, sleep: (ms: number) => Promise<void>, graceMs?: number}} deps
 */
async function stopTree(rootPid, { listProcesses, killPid, isAlive, sleep, graceMs = GRACE_MS }) {
  const procs = await listProcesses();
  const plan = planShutdown(procs, rootPid);
  // The root may already have exited, leaving nothing to plan from.
  if (!plan.now.length && !plan.later.length) {
    killPid(rootPid);
    return;
  }
  plan.now.forEach(killPid);
  for (let waited = 0; waited < graceMs && plan.later.some(isAlive); waited += 500) await sleep(500);
  plan.later.filter(isAlive).forEach(killPid);
}

module.exports = { descendants, planShutdown, parseProcessList, stopTree, GRACE_MS };
