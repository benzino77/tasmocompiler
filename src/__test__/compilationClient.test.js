import { vi } from 'vitest';
import { CompilationClient, COMPILATION_SESSION_KEY } from '../compilationClient';

let socket;
let update;
let client;
const seed = (log = '') => sessionStorage.setItem(COMPILATION_SESSION_KEY, JSON.stringify({
  jobId: 'job', ownerToken: 'secret', log, features: { board: { name: 'esp8266' } }, version: {},
}));
const batch = (offset, text, jobId = 'job') => {
  const ack = vi.fn();
  socket.handlers.get('compile:batch')({ jobId, offset, text }, ack);
  return ack;
};

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  socket = { connected: true, id: 'socket', handlers: new Map(),
    on(event, handler) { this.handlers.set(event, handler); },
    off: vi.fn(), disconnect: vi.fn(), emit: vi.fn(),
  };
  update = vi.fn();
});
afterEach(() => { client?.dispose(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const connect = () => { client = new CompilationClient(socket, update); return client; };

it('accepts a 300 KiB burst immediately and refreshes the view once after the burst goes quiet', () => {
  seed(); connect();
  let log = '';
  for (let i = 0; i < 300; i += 1) {
    const text = `${i}:`.padEnd(1023, 'x') + '\n';
    const ack = batch(log.length, text);
    log += text;
    expect(ack).toHaveBeenCalledWith({ offset: log.length });
  }
  expect(update).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith({ compileMessages: log });
  expect(JSON.parse(sessionStorage.getItem(COMPILATION_SESSION_KEY)).log).toBe(log);
});

it('restores a tab session, resumes from its stored offset and does not append retransmitted text twice', () => {
  seed('first\n'); connect();
  expect(socket.emit).toHaveBeenCalledWith('compile:subscribe', { jobId: 'job', ownerToken: 'secret', offset: 6 }, expect.any(Function));
  expect(batch(0, 'first\n')).toHaveBeenCalledWith({ offset: 6 });
  batch(3, 'st\nsecond\n');
  expect(batch(0, 'unrelated', 'other-job')).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(update).toHaveBeenLastCalledWith({ compileMessages: 'first\nsecond\n' });
  socket.handlers.get('connect')();
  expect(socket.emit).toHaveBeenLastCalledWith('compile:subscribe', { jobId: 'job', ownerToken: 'secret', offset: 13 }, expect.any(Function));
});

it('flushes the final buffered output before acknowledging completion and clears the saved job', () => {
  seed(); connect(); batch(0, 'last\n');
  const ack = vi.fn(() => {
    expect(update).toHaveBeenCalledWith({ compileMessages: 'last\n' });
    expect(update).toHaveBeenCalledWith({ compiling: false, showDownloadLinks: true });
  });
  socket.handlers.get('compile:finished')({ jobId: 'job', endOffset: 5, ok: true }, ack);
  expect(ack).toHaveBeenCalledWith({ offset: 5 });
  expect(sessionStorage.getItem(COMPILATION_SESSION_KEY)).toBeNull();
  vi.advanceTimersByTime(1000);
  expect(update).toHaveBeenCalledTimes(2);
});

it('does not acknowledge a gap or a premature completion, and requests replay', () => {
  seed(); connect();
  expect(batch(9, 'gap')).not.toHaveBeenCalled();
  const ack = vi.fn();
  socket.handlers.get('compile:finished')({ jobId: 'job', endOffset: 12, ok: true }, ack);
  expect(ack).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(socket.emit).toHaveBeenCalledTimes(3);
});

it('hands the successful flash result to the owning view without persisting it', () => {
  seed(); connect();
  const flashImage = { chipFamily: 'ESP8266', offset: 0, expiresAt: Date.now() + 60000 };
  const ack = vi.fn();
  socket.handlers.get('compile:finished')({ jobId: 'job', endOffset: 0, ok: true, flashImage }, ack);
  expect(update).toHaveBeenLastCalledWith({
    compiling: false, showDownloadLinks: true, flashResult: { jobId: 'job', ownerToken: 'secret', flashImage },
  });
  expect(ack).toHaveBeenCalledWith({ offset: 0 });
  expect(sessionStorage.getItem(COMPILATION_SESSION_KEY)).toBeNull();
  expect(localStorage.getItem(COMPILATION_SESSION_KEY)).toBeNull();
});

it('reports an ownership refusal without accepting another tab’s job', () => {
  seed('saved\n'); connect();
  const subscribeAck = socket.emit.mock.calls[0][2];
  subscribeAck({ ok: false, message: 'Compilation belongs to another connection.' });
  expect(update).toHaveBeenLastCalledWith({ compileMessages: 'saved\nCompilation belongs to another connection.\n', compiling: false, showDownloadLinks: false });
  expect(sessionStorage.getItem(COMPILATION_SESSION_KEY)).toBeNull();
});

it('persists credentials before POST and includes the owning socket and identifiers', async () => {
  connect();
  const data = { features: { board: { name: 'test' } }, network: {}, version: {} };
  const fetch = vi.fn(async (_uri, options) => {
    const sent = JSON.parse(options.body);
    expect(JSON.parse(sessionStorage.getItem(COMPILATION_SESSION_KEY))).toMatchObject({ jobId: sent.jobId, ownerToken: sent.ownerToken });
    return { json: async () => ({ ok: true, jobId: sent.jobId }) };
  });
  vi.stubGlobal('fetch', fetch);
  await client.start(data);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ ...data, socketId: 'socket', jobId: expect.any(String), ownerToken: expect.any(String) });
});

it('rejects starting while disconnected and disconnects cleanly on unmount with latest progress checkpointed', async () => {
  socket.connected = false; connect();
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  await client.start({});
  expect(fetch).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ compiling: false }));
  client.dispose(); seed(); connect(); batch(0, 'accepted'); client.dispose();
  expect(JSON.parse(sessionStorage.getItem(COMPILATION_SESSION_KEY)).log).toBe('accepted');
  expect(socket.off).toHaveBeenCalledWith('compile:batch', expect.any(Function));
  expect(socket.disconnect).toHaveBeenCalled();
});

it('accepts the server’s terminal overflow diagnostic after a full log', () => {
  const log = 'x'.repeat(2 * 1024 * 1024);
  seed(log); connect();
  const text = '\nCompilation stopped: log exceeded the 2 MiB limit.\n';
  expect(batch(log.length, text)).toHaveBeenCalledWith({ offset: log.length + text.length });
  const ack = vi.fn();
  socket.handlers.get('compile:finished')({ jobId: 'job', endOffset: log.length + text.length, ok: false, cancelled: true }, ack);
  expect(ack).toHaveBeenCalledWith({ offset: log.length + text.length });
  expect(update).toHaveBeenCalledWith({ compiling: false, showDownloadLinks: false });
});

it('defers reconnect subscription until the start request has created the job', async () => {
  connect();
  let completeRequest;
  vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => { completeRequest = resolve; })));
  const start = client.start({ features: { board: {} }, version: {}, network: {} });
  socket.id = 'reconnected-socket';
  socket.handlers.get('connect')();
  // No premature 'not found' subscription can discard the new job while POST
  // is pending, even when the socket reconnect beats HTTP request processing.
  expect(socket.emit).not.toHaveBeenCalled();
  completeRequest({ json: async () => ({ ok: true }) });
  await start;
  const saved = JSON.parse(sessionStorage.getItem(COMPILATION_SESSION_KEY));
  expect(socket.emit).toHaveBeenCalledWith('compile:subscribe', {
    jobId: saved.jobId, ownerToken: saved.ownerToken, offset: 0,
  }, expect.any(Function));
});

it('waits for a reloaded tab’s previous socket to disconnect before resuming', () => {
  seed();
  socket.emit.mockImplementationOnce((_event, _request, ack) => ack({ ok: false, code: 'OWNER_CONNECTED', message: 'Compilation is open in another tab.' }));
  socket.emit.mockImplementationOnce((_event, _request, ack) => ack({ ok: true }));
  connect();
  expect(update).not.toHaveBeenCalled();
  vi.advanceTimersByTime(500);
  expect(socket.emit).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(15000);
  expect(update).not.toHaveBeenCalled();
  expect(JSON.parse(sessionStorage.getItem(COMPILATION_SESSION_KEY)).jobId).toBe('job');
});

it('eventually rejects a cloned tab when the owning connection remains open', () => {
  seed();
  socket.emit.mockImplementation((_event, _request, ack) => ack({ ok: false, code: 'OWNER_CONNECTED', message: 'Compilation is open in another tab.' }));
  connect();
  vi.advanceTimersByTime(15000);
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ compiling: false, compileMessages: 'Compilation is open in another tab.\n' }));
  expect(sessionStorage.getItem(COMPILATION_SESSION_KEY)).toBeNull();
  const calls = socket.emit.mock.calls.length;
  vi.advanceTimersByTime(15000);
  expect(socket.emit).toHaveBeenCalledTimes(calls);
});

it('clears a stalled connected session after server cleanup without affecting other jobs', () => {
  seed(); connect(); batch(0, 'last accepted\n');
  socket.handlers.get('compile:expired')({ jobId: 'other-job', message: 'Expired' });
  expect(client.current).not.toBeNull();
  socket.handlers.get('compile:expired')({ jobId: 'job', message: 'Compilation session expired.' });
  expect(update).toHaveBeenLastCalledWith({
    compileMessages: 'last accepted\nCompilation session expired.\n', compiling: false, showDownloadLinks: false,
  });
  expect(sessionStorage.getItem(COMPILATION_SESSION_KEY)).toBeNull();
});
