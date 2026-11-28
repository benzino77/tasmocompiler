const { EventEmitter } = require('node:events');
const fs = require('fs-extra');
const shell = require('shelljs');
const { switchToBranch } = require('../../git/git');
const { compileCode } = require('../compile');
const { minVersion } = require('../../config/config');

jest.mock('fs-extra');
jest.mock('../../git/git', () => ({ switchToBranch: jest.fn() }));
jest.mock('shelljs', () => ({ cd: jest.fn(), exec: jest.fn() }));

const data = {
  version: { tasmotaVersion: minVersion }, network: {},
  features: { board: { name: 'esp8266_generic', defines: {}, platformio_env_name: 'tasmota', platformio_entries: {} } },
  customParams: '',
};
let child;
let socket;
beforeEach(() => {
  jest.clearAllMocks();
  switchToBranch.mockResolvedValue(minVersion);
  fs.__setRetFsPathExistsSync(false);
  fs.__setFsWriteFileReject(false);
  shell.cd.mockReturnValue({ code: 0 });
  child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  shell.exec.mockReturnValue(child);
  socket = { emit: jest.fn() };
});
const completions = () => socket.emit.mock.calls.filter(([event]) => event === 'finished');
const messages = () => socket.emit.mock.calls.filter(([event]) => event === 'message').map(([, message]) => String(message)).join('');

it.each([0, 7])('waits for both output streams before reporting process exit %s once', async code => {
  await compileCode(socket, data);
  child.stdout.emit('data', Buffer.from('stdout before exit\n'));
  child.emit('exit', code, null);
  expect(completions()).toHaveLength(0);
  child.stdout.emit('data', Buffer.from('stdout tail\n'));
  child.stderr.emit('data', Buffer.from('stderr tail\n'));
  child.emit('close', code, null);
  expect(messages()).toContain('stdout before exit\n');
  expect(messages()).toContain('stdout tail\n');
  expect(messages()).toContain('stderr tail\n');
  expect(completions()).toEqual([['finished', { ok: code === 0 }]]);
});

it('reports a process error once even when close follows it', async () => {
  await compileCode(socket, data);
  child.emit('error', new Error('Fixture spawn failed'));
  child.emit('close', -2, null);
  expect(messages()).toContain('Fixture spawn failed');
  expect(completions()).toEqual([['finished', { ok: false }]]);
});

it('reports a signalled process as failed after its final stderr', async () => {
  await compileCode(socket, data);
  child.emit('exit', null, 'SIGTERM');
  child.stderr.emit('data', Buffer.from('terminated output\n'));
  child.emit('close', null, 'SIGTERM');
  expect(messages()).toContain('terminated output\n');
  expect(completions()).toEqual([['finished', { ok: false }]]);
});

it('does not launch PlatformIO when changing to the repository directory fails', async () => {
  shell.cd.mockReturnValue({ code: 1, stderr: 'Fixture directory unavailable' });
  await compileCode(socket, data);
  expect(shell.exec).not.toHaveBeenCalled();
  expect(messages()).toContain('Fixture directory unavailable');
  expect(completions()).toHaveLength(1);
});
