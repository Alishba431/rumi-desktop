/**
 * processes -- list and stop processes on Windows and elsewhere.
 *
 * Supplies the side-effecting half of shutdown.js. Only the command choice
 * and parsing are pure (and tested); `system()` wires them to child_process.
 *
 * @module desktop/processes
 */

const { execFile, spawnSync } = require('child_process');
const { parseProcessList } = require('./shutdown');

function parsePs(out) {
  return String(out).split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), command }));
}

function listCommand(platform) {
  if (platform === 'win32') {
    return {
      file: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress'],
    };
  }
  return { file: 'ps', args: ['-eo', 'pid=,ppid=,args='] };
}

/** One pid, forced. Windows console programs ignore a polite stop from outside. */
function killCommand(platform, pid) {
  return platform === 'win32' ? { file: 'taskkill', args: ['/PID', String(pid), '/F'] } : null;
}

/** The real implementations, for shutdown.stopTree. */
function system(platform = process.platform) {
  return {
    listProcesses: () => new Promise((resolve) => {
      const { file, args } = listCommand(platform);
      execFile(file, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => {
        if (error) return resolve([]);
        return resolve(platform === 'win32' ? parseProcessList(stdout) : parsePs(stdout));
      });
    }),
    killPid: (pid) => {
      const cmd = killCommand(platform, pid);
      try {
        if (cmd) spawnSync(cmd.file, cmd.args, { windowsHide: true, stdio: 'ignore' });
        else process.kill(pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    },
    isAlive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

module.exports = { parsePs, listCommand, killCommand, system };
