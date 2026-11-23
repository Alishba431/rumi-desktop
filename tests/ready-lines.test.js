const { wizardUrl, redisSettled, LineSplitter } = require('../lib/ready-lines');

describe('wizardUrl', () => {
  test('reads the address the wizard prints when it is listening', () => {
    expect(wizardUrl('  Rumi setup is ready at http://127.0.0.1:4180')).toBe('http://127.0.0.1:4180');
  });

  test('ignores the console line and anything else', () => {
    expect(wizardUrl('  Console: http://127.0.0.1:4180/console')).toBeNull();
    expect(wizardUrl('hello')).toBeNull();
  });
});

describe('redisSettled', () => {
  test.each([
    ['Ready to accept connections tcp', true],
    ['Address already in use: a Redis is already running on port 6379, so it will be used.', true],
    ['REDIS_URL points at example.upstash.io, so no local Redis was started.', true],
    ['Could not start redis-server: spawn redis-server ENOENT. Run Install again.', true],
    ['Server initialized', false],
  ])('%s', (line, settled) => {
    expect(redisSettled(line)).toBe(settled);
  });
});

describe('LineSplitter', () => {
  test('joins chunks split mid-line and handles CRLF', () => {
    const lines = [];
    const split = new LineSplitter((line) => lines.push(line));
    split.push('one\r\ntw');
    split.push('o\nthree');
    expect(lines).toEqual(['one', 'two']);
    split.flush();
    expect(lines).toEqual(['one', 'two', 'three']);
  });
});
