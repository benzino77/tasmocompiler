const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { spawn: realSpawn } = require('node:child_process');
const realFs = require('node:fs');
const { mockModule, restoreMocks } = require('../../__test__/mockCjs');

const fs = mockModule(__dirname, 'fs-extra', require('../../../__mocks__/fs-extra'));
const { switchToBranch } = mockModule(__dirname, '../../git/git', { switchToBranch: vi.fn() });
const { spawn } = mockModule(__dirname, 'node:child_process', { spawn: vi.fn() });
const { compileCode } = require('../compile');
const { minVersion, tasmotaRepo } = require('../../config/config');

afterAll(() => restoreMocks());

const data = {
  version: { tasmotaVersion: minVersion }, network: {},
  features: { board: { name: 'esp8266_generic', defines: {}, platformio_env_name: 'tasmota', platformio_entries: {} } },
  customParams: '',
};
let child;
let socket;
beforeEach(() => {
  vi.clearAllMocks();
  switchToBranch.mockResolvedValue(minVersion);
  fs.__setRetFsPathExistsSync(false);
  fs.__setFsWriteFileReject(false);
  child = new EventEmitter();
  child.pid = 456789;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  spawn.mockReturnValue(child);
  socket = { emit: vi.fn() };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const completions = () => socket.emit.mock.calls.filter(([event]) => event === 'finished');
const messages = () => socket.emit.mock.calls.filter(([event]) => event === 'message').map(([, message]) => String(message)).join('');
const start = async (options) => {
  let spawned;
  const ready = new Promise(resolve => { spawned = resolve; });
  spawn.mockImplementationOnce(() => { spawned(); return child; });
  const completion = compileCode(socket, data, options);
  await ready;
  return { completion };
};

it.each([0, 7])('streams both outputs and waits for process close before reporting exit %s once', async code => {
  const { completion } = await start();
  expect(spawn).toHaveBeenCalledWith('pio', ['run'], {
    cwd: tasmotaRepo,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.write('stdout before exit\n');
  expect(messages()).toContain('stdout before exit\n');
  child.emit('exit', code, null);
  expect(completions()).toHaveLength(0);
  child.stdout.write('stdout tail\n');
  child.stderr.write('stderr tail\n');
  child.emit('close', code, null);
  await completion;
  expect(messages()).toContain('stdout tail\n');
  expect(messages()).toContain('stderr tail\n');
  expect(completions()).toEqual([['finished', { ok: code === 0 }]]);
});

it('preserves UTF-8 characters split across stdout and stderr chunks', async () => {
  const { completion } = await start();
  for (const stream of [child.stdout, child.stderr]) {
    const bytes = Buffer.from('Zażółć 🛠️\n');
    for (const byte of bytes) stream.write(Buffer.from([byte]));
    stream.end();
  }
  child.emit('close', 0, null);
  await completion;
  expect(messages()).toContain('Zażółć 🛠️\nZażółć 🛠️\n');
  expect(messages()).not.toContain('\ufffd');
});

it('reports a spawn error once after close even when close follows it twice', async () => {
  const { completion } = await start();
  child.emit('error', new Error('Fixture spawn failed'));
  expect(completions()).toHaveLength(0);
  child.emit('close', -2, null);
  child.emit('close', -2, null);
  await completion;
  expect(messages()).toContain('Fixture spawn failed');
  expect(completions()).toEqual([['finished', { ok: false }]]);
});

it('reports a signalled process as failed after its final stderr', async () => {
  const { completion } = await start();
  child.emit('exit', null, 'SIGTERM');
  child.stderr.write('terminated output\n');
  child.emit('close', null, 'SIGTERM');
  await completion;
  expect(messages()).toContain('terminated output\n');
  expect(completions()).toEqual([['finished', { ok: false }]]);
});

it('reports synchronous spawn failures without a duplicate completion', async () => {
  spawn.mockImplementationOnce(() => { throw new Error('Fixture invalid working directory'); });
  await compileCode(socket, data);
  expect(messages()).toContain('Fixture invalid working directory');
  expect(completions()).toEqual([['finished', { ok: false }]]);
});

it('does not prepare files or launch PlatformIO when already cancelled', async () => {
  const controller = new AbortController();
  controller.abort();
  await compileCode(socket, data, { signal: controller.signal });
  expect(switchToBranch).not.toHaveBeenCalled();
  expect(fs.writeFile).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
  expect(completions()).toEqual([['finished', { ok: false, cancelled: true }]]);
});

it('waits for a pending checkout before completing cancellation and never launches PlatformIO', async () => {
  let checkoutDone;
  switchToBranch.mockImplementationOnce(() => new Promise(resolve => { checkoutDone = resolve; }));
  const controller = new AbortController();
  const completion = compileCode(socket, data, { signal: controller.signal });
  controller.abort();
  await Promise.resolve();
  expect(completions()).toHaveLength(0);
  checkoutDone(minVersion);
  await completion;
  expect(fs.writeFile).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
  expect(completions()).toEqual([['finished', { ok: false, cancelled: true }]]);
});

it('waits for a pending file write before cancelling and skips remaining preparation', async () => {
  let writeDone;
  let writeStarted;
  const ready = new Promise(resolve => { writeStarted = resolve; });
  fs.writeFile.mockImplementationOnce(() => new Promise(resolve => { writeDone = resolve; writeStarted(); }));
  const controller = new AbortController();
  const completion = compileCode(socket, data, { signal: controller.signal });
  await ready;
  controller.abort();
  expect(completions()).toHaveLength(0);
  writeDone();
  await completion;
  expect(fs.writeFileSync).not.toHaveBeenCalled();
  expect(spawn).not.toHaveBeenCalled();
  expect(completions()).toEqual([['finished', { ok: false, cancelled: true }]]);
});

const posixIt = process.platform === 'win32' ? it.skip : it;
posixIt('holds cancellation until stubborn descendants receive SIGKILL even if the PIO parent closes first', async () => {
  vi.useFakeTimers();
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
  const controller = new AbortController();
  const { completion } = await start({ signal: controller.signal });
  controller.abort();
  expect(kill).toHaveBeenCalledWith(-child.pid, 'SIGTERM');
  child.emit('close', 0, null);
  expect(completions()).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1999);
  expect(completions()).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  await completion;
  expect(kill).toHaveBeenCalledWith(-child.pid, 'SIGKILL');
  expect(completions()).toEqual([['finished', { ok: false, cancelled: true }]]);
  expect(vi.getTimerCount()).toBe(0);
});

posixIt('completes promptly when the entire process group exits on SIGTERM', async () => {
  vi.useFakeTimers();
  const kill = vi.spyOn(process, 'kill').mockImplementation((pid, name) => {
    if (name === 0) throw Object.assign(new Error('No process group'), { code: 'ESRCH' });
    return true;
  });
  const controller = new AbortController();
  const { completion } = await start({ signal: controller.signal });
  controller.abort();
  child.stderr.write('Stopping toolchain\n');
  child.emit('close', null, 'SIGTERM');
  await completion;
  expect(messages()).toContain('Stopping toolchain\n');
  expect(completions()).toEqual([['finished', { ok: false, cancelled: true }]]);
  expect(kill).not.toHaveBeenCalledWith(-child.pid, 'SIGKILL');
  expect(vi.getTimerCount()).toBe(0);
});

posixIt('does not signal a reused PID after successful completion', async () => {
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
  const controller = new AbortController();
  const { completion } = await start({ signal: controller.signal });
  child.emit('close', 0, null);
  await completion;
  controller.abort();
  expect(kill).not.toHaveBeenCalled();
  expect(completions()).toEqual([['finished', { ok: true }]]);
});

const linuxIt = process.platform === 'linux' ? it : it.skip;
linuxIt('terminates a real process group when its parent exits before a SIGTERM-resistant child', async () => {
  const { once } = require('node:events');
  let actualChild;
  let descendantPid;
  let ready;
  const descendantReady = new Promise(resolve => { ready = resolve; });
  socket.emit.mockImplementation((event, text) => {
    if (event === 'message' && String(text).startsWith('TREE:')) {
      descendantPid = Number(String(text).slice(5).trim());
      ready();
    }
  });
  const descendantScript = "process.on('SIGTERM', () => {}); process.send('ready'); setInterval(() => {}, 1000);";
  const parentScript = `
    const { spawn } = require('node:child_process');
    process.on('SIGTERM', () => process.exit(0));
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(descendantScript)}], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc']
    });
    child.once('message', () => process.stdout.write('TREE:' + child.pid + '\\n'));
    setInterval(() => {}, 1000);
  `;
  spawn.mockImplementationOnce(() => {
    actualChild = realSpawn(process.execPath, ['-e', parentScript], {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return actualChild;
  });
  const controller = new AbortController();
  const completion = compileCode(socket, data, { signal: controller.signal });
  try {
    let readyTimer;
    try {
      await Promise.race([descendantReady, new Promise((resolve, reject) => {
        readyTimer = setTimeout(() => reject(new Error('Fixture readiness failed pid=' + actualChild?.pid + ' spawn=' + spawn.mock.calls.length + ': ' + messages())), 1500);
      })]);
    } finally { clearTimeout(readyTimer); }
    const parentClosed = once(actualChild, 'close');
    controller.abort();
    await parentClosed;
    expect(completions()).toHaveLength(0);
    await completion;
    expect(completions()).toEqual([['finished', { ok: false, cancelled: true }]]);
    // Linux can retain a killed orphan as a zombie until PID 1 reaps it.
    const descendantRunning = () => {
      try {
        const stat = realFs.readFileSync(`/proc/${descendantPid}/stat`, 'utf8');
        return !['Z', 'X'].includes(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0]);
      } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      }
    };
    const deadline = Date.now() + 1000;
    while (descendantRunning() && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(descendantRunning()).toBe(false);
  } finally {
    if (actualChild?.pid) {
      try { process.kill(-actualChild.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }
}, 10000);
