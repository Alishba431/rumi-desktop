const { descendants, planShutdown, parseProcessList } = require('../lib/shutdown');

const procs = [
  { pid: 10, ppid: 1, command: 'node.exe bin\\rumi.js start' },
  { pid: 11, ppid: 10, command: 'node.exe bot\\whatsapp-bot.js' },
  { pid: 12, ppid: 10, command: 'node.exe infrastructure\\db\\embedded-postgres.mjs --dir x' },
  { pid: 13, ppid: 12, command: 'postgres.exe -D x' },
  { pid: 14, ppid: 13, command: 'postgres.exe --forkchild' },
  { pid: 15, ppid: 11, command: 'ffmpeg.exe -i a' },
  { pid: 99, ppid: 1, command: 'something else' },
];

describe('descendants', () => {
  test('every process under the root, the root first', () => {
    expect(descendants(procs, 10).map((p) => p.pid).sort()).toEqual([10, 11, 12, 13, 14, 15]);
  });

  test('a root that has already gone has no tree', () => {
    expect(descendants(procs, 404)).toEqual([]);
  });
});

describe('planShutdown', () => {
  test('stops Rumi first and leaves the database to shut itself down', () => {
    const plan = planShutdown(procs, 10);
    expect(plan.now.sort()).toEqual([10, 11, 15]);
    expect(plan.later.sort()).toEqual([12, 13, 14]);
  });

  test('a tree with no database is stopped in one go', () => {
    const plan = planShutdown([{ pid: 1, ppid: 0, command: 'node sqs-worker.js' }], 1);
    expect(plan).toEqual({ now: [1], later: [] });
  });
});

describe('parseProcessList (PowerShell ConvertTo-Json)', () => {
  test('an array of processes', () => {
    const json = JSON.stringify([
      { ProcessId: 10, ParentProcessId: 1, CommandLine: 'node a' },
      { ProcessId: 11, ParentProcessId: 10, CommandLine: null },
    ]);
    expect(parseProcessList(json)).toEqual([
      { pid: 10, ppid: 1, command: 'node a' },
      { pid: 11, ppid: 10, command: '' },
    ]);
  });

  test('a single process comes back as an object, not an array', () => {
    expect(parseProcessList(JSON.stringify({ ProcessId: 5, ParentProcessId: 1, CommandLine: 'x' })))
      .toEqual([{ pid: 5, ppid: 1, command: 'x' }]);
  });

  test('garbage gives an empty list rather than throwing', () => {
    expect(parseProcessList('not json')).toEqual([]);
    expect(parseProcessList('')).toEqual([]);
  });
});
