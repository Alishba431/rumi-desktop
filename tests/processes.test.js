const { parsePs, listCommand, killCommand } = require('../lib/processes');

describe('parsePs (ps -eo pid=,ppid=,args=)', () => {
  test('reads pid, parent and the full command line', () => {
    const out = '    1     0 /sbin/init splash\n  420     1 node bin/rumi.js start --no-open\n\n';
    expect(parsePs(out)).toEqual([
      { pid: 1, ppid: 0, command: '/sbin/init splash' },
      { pid: 420, ppid: 1, command: 'node bin/rumi.js start --no-open' },
    ]);
  });
});

describe('listCommand', () => {
  test('Windows asks PowerShell for every process as JSON, without a window', () => {
    const { file, args } = listCommand('win32');
    expect(file).toBe('powershell.exe');
    expect(args.join(' ')).toContain('Win32_Process');
    expect(args.join(' ')).toContain('ConvertTo-Json');
  });

  test('elsewhere it is ps', () => {
    expect(listCommand('linux')).toEqual({ file: 'ps', args: ['-eo', 'pid=,ppid=,args='] });
  });
});

describe('killCommand', () => {
  test('Windows force-stops exactly one pid, never its tree', () => {
    expect(killCommand('win32', 42)).toEqual({ file: 'taskkill', args: ['/PID', '42', '/F'] });
  });

  test('elsewhere a signal is used instead of a command', () => {
    expect(killCommand('linux', 42)).toBeNull();
  });
});
