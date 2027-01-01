const { EventEmitter } = require('node:events');
const { mockModule, restoreMocks } = require('../../__test__/mockCjs');

mockModule(__dirname, '../compile', { compileCode: vi.fn() });
const { CompilationJobs, MAX_LOG_BYTES, BATCH_CHARS } = require('../jobs');

afterAll(() => restoreMocks());

class Client extends EventEmitter {
  constructor() {
    super();
    this.connected = true;
    this.packets = [];
  }
  emit(event, payload, ack) {
    if (event.startsWith('compile:')) {
      this.packets.push({ event, payload, ack });
      return true;
    }
    return super.emit(event, payload);
  }
  timeout(milliseconds) {
    return { emit: (event, payload, callback) => {
      this.emit(event, payload, reply => callback(null, reply));
      this.packets.at(-1).fail = () => callback(new Error('ACK timeout'));
      this.packets.at(-1).timeout = milliseconds;
    } };
  }
  disconnect() {
    this.connected = false;
    super.emit('disconnect');
  }
}

const identity = { jobId: 'test-compilation-0001', ownerToken: 'test-owner-token-0001' };
const otherIdentity = { jobId: 'test-compilation-0002', ownerToken: 'test-owner-token-0002' };
let manager;
let client;
let sink;
let signal;
let resolveRun;

async function tick(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
}
function ack(packet) {
  const { payload } = packet;
  packet.ack({ offset: payload.endOffset ?? payload.offset + payload.text.length });
}
async function finish(result = { ok: true }) {
  sink.emit('finished', result);
  resolveRun();
  await Promise.resolve();
  await tick();
}
async function drain(clientToDrain = client) {
  let index = 0;
  // One packet at a time: there must be no unacknowledged packet after a terminal ACK.
  while (index < clientToDrain.packets.length) {
    ack(clientToDrain.packets[index++]);
    await tick(1);
  }
}

beforeEach(async () => {
  vi.useFakeTimers();
  client = new Client();
  manager = new CompilationJobs({
    run: (output, data, options) => {
      sink = output;
      signal = options.signal;
      return new Promise(resolve => { resolveRun = resolve; });
    },
  });
  expect(manager.start(client, identity, {})).toEqual({ status: 200, ok: true, jobId: identity.jobId });
  await tick();
});
afterEach(async () => {
  resolveRun?.();
  await manager.dispose();
  vi.useRealTimers();
});

it('delivers a 300 KiB burst in ordered bounded packets and removes the log only after final ACK', async () => {
  const source = 'a'.repeat(300 * 1024);
  for (let index = 0; index < source.length; index += 37) sink.emit('message', source.slice(index, index + 37));
  await finish();
  expect(client.packets).toHaveLength(1);
  expect(manager.jobs.size).toBe(1);
  expect(manager.active).toBeNull();
  let offset = 0;
  const texts = [];
  let index = 0;
  while (client.packets[index]?.event === 'compile:batch') {
    const packet = client.packets[index++];
    expect(packet.payload.offset).toBe(offset);
    expect(Buffer.byteLength(packet.payload.text)).toBeLessThanOrEqual(32 * 1024);
    texts.push(packet.payload.text);
    offset += packet.payload.text.length;
    ack(packet);
    await tick(1);
  }
  expect(texts.join('')).toBe(source);
  expect(client.packets[index]).toMatchObject({
    event: 'compile:finished', payload: { ok: true, jobId: identity.jobId, endOffset: source.length },
  });
  expect(manager.jobs.size).toBe(1);
  ack(client.packets[index]);
  expect(manager.jobs.size).toBe(0);
});

it('flushes a partial packet during output silence and keeps an idle connected compilation alive', async () => {
  sink.emit('message', 'a single progress line\n');
  await tick(49);
  expect(client.packets).toHaveLength(0);
  await tick(1);
  expect(client.packets[0].payload.text).toBe('a single progress line\n');
  ack(client.packets[0]);
  await tick(60000);
  expect(signal.aborted).toBe(false);
  expect(manager.active).not.toBeNull();
});

it('waits for ACK and ignores wrong and duplicate ACK without advancing the next packet', async () => {
  sink.emit('message', 'x'.repeat(BATCH_CHARS * 3));
  await tick(50);
  const first = client.packets[0];
  await tick(1000);
  expect(client.packets).toHaveLength(1);
  first.ack({ offset: 1 });
  await tick(1);
  expect(client.packets).toHaveLength(1);
  ack(first);
  await tick(1);
  expect(client.packets).toHaveLength(2);
  ack(first);
  await tick(1);
  expect(client.packets).toHaveLength(2);
  expect(client.packets[1].payload.offset).toBe(BATCH_CHARS);
});

it('rejects a second compilation until process cleanup resolves, even after finished is emitted', async () => {
  expect(manager.start(new Client(), otherIdentity, {})).toMatchObject({ status: 409, ok: false });
  sink.emit('finished', { ok: true });
  await tick(50);
  expect(client.packets).toHaveLength(0);
  expect(manager.start(new Client(), otherIdentity, {})).toMatchObject({ status: 409, ok: false });
  resolveRun();
  await tick();
  expect(manager.active).toBeNull();
  expect(client.packets[0].event).toBe('compile:finished');
});

it('does not allow another connected tab or a wrong owner token to take over', () => {
  const other = new Client();
  expect(manager.subscribe(other, { ...identity, offset: 0 })).toMatchObject({ ok: false });
  expect(manager.subscribe(other, { ...identity, ownerToken: otherIdentity.ownerToken, offset: 0 })).toMatchObject({ ok: false });
  expect(manager.jobs.get(identity.jobId).socket).toBe(client);
  expect(other.packets).toHaveLength(0);
});

it('resumes from the client offset after reconnect and ignores ACK from the old socket', async () => {
  sink.emit('message', 'x'.repeat(BATCH_CHARS * 2));
  await tick(50);
  const oldPacket = client.packets[0];
  client.disconnect();
  await tick(14000);
  const reconnected = new Client();
  expect(manager.subscribe(reconnected, { ...identity, offset: BATCH_CHARS })).toEqual({ ok: true });
  await tick(1);
  expect(reconnected.packets).toHaveLength(1);
  expect(reconnected.packets[0].payload.offset).toBe(BATCH_CHARS);
  ack(oldPacket);
  await tick(1);
  expect(reconnected.packets).toHaveLength(1);
  ack(reconnected.packets[0]);
  await tick(2000);
  expect(signal.aborted).toBe(false);
  expect(manager.active).not.toBeNull();
});

it('cancels after 15 seconds disconnected and retains the lock until process cleanup resolves', async () => {
  client.disconnect();
  await tick(14999);
  expect(signal.aborted).toBe(false);
  await tick(1);
  expect(signal.aborted).toBe(true);
  expect(manager.start(new Client(), otherIdentity, {})).toMatchObject({ status: 409 });
  expect(manager.jobs.size).toBe(1);
  resolveRun();
  await tick();
  expect(manager.active).toBeNull();
  expect(manager.jobs.size).toBe(0);
  expect(client.listenerCount('disconnect')).toBe(0);
});

it('removes an unreceived completed result after the same disconnect grace period', async () => {
  client.disconnect();
  await tick(10000);
  await finish();
  expect(manager.jobs.size).toBe(1);
  await tick(4999);
  expect(manager.jobs.size).toBe(1);
  await tick(1);
  expect(manager.jobs.size).toBe(0);
});

it('cancels a connected but unresponsive receiver rather than retaining an unlimited backlog', async () => {
  sink.emit('message', 'progress\n');
  await tick(50);
  expect(client.packets).toHaveLength(1);
  await tick(14999);
  expect(signal.aborted).toBe(false);
  await tick(1);
  expect(signal.aborted).toBe(true);
  expect(client.packets.some(packet => packet.event === 'compile:expired')).toBe(false);
  resolveRun();
  await tick();
  expect(manager.jobs.size).toBe(0);
  expect(client.packets.at(-1)).toMatchObject({
    event: 'compile:expired', payload: { jobId: identity.jobId },
  });
});

it('cleans completed jobs whose terminal packet is never acknowledged', async () => {
  await finish();
  expect(client.packets[0].event).toBe('compile:finished');
  await tick(15000);
  expect(manager.jobs.size).toBe(0);
  expect(manager.active).toBeNull();
});

const flashImage = { chipFamily: 'ESP8266', minFlashBytes: 1048576, bytes: Buffer.from([0xe9, 0x12, 0x34]) };

it.each([
  ['ESP8266', 1048576],
  ['ESP8266', 2097152],
  ['ESP8266', 4194304],
  ['ESP32', 4194304],
  ['ESP32-S2', 4194304],
])('announces the exact flash requirements for %s with %i bytes', async (chipFamily, minFlashBytes) => {
  await finish({ ok: true, flashImage: { ...flashImage, chipFamily, minFlashBytes } });
  expect(client.packets[0].payload.flashImage).toEqual({ chipFamily, minFlashBytes, offset: 0, expiresAt: expect.any(Number) });
});

it.each([
  ['ESP8266', undefined],
  ['ESP8266', 3145728],
  ['ESP32', 1048576],
  ['ESP32-S2', 2097152],
])('withholds flash for unsupported requirements (%s, %p bytes)', async (chipFamily, minFlashBytes) => {
  await finish({ ok: true, flashImage: { ...flashImage, chipFamily, minFlashBytes } });
  expect(client.packets[0].payload.ok).toBe(true);
  expect(client.packets[0].payload).not.toHaveProperty('flashImage');
  expect(manager.getFlashImage(identity.jobId, identity.ownerToken)).toBeUndefined();
});

it('expires flash bytes independently after the completion ACK', async () => {
  await finish({ ok: true, flashImage });
  const packet = client.packets[0];
  const { expiresAt } = packet.payload.flashImage;
  expect(expiresAt).toBeGreaterThan(Date.now());
  ack(packet);
  expect(manager.jobs.size).toBe(0);
  await tick(expiresAt - Date.now() - 1);
  expect(manager.getFlashImage(identity.jobId, identity.ownerToken)).toEqual(flashImage.bytes);
  await tick(1);
  expect(manager.getFlashImage(identity.jobId, identity.ownerToken)).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

it('clears retained flash bytes on disposal', async () => {
  await finish({ ok: true, flashImage });
  ack(client.packets[0]);
  expect(manager.getFlashImage(identity.jobId, identity.ownerToken)).toEqual(flashImage.bytes);
  await manager.dispose();
  expect(manager.getFlashImage(identity.jobId, identity.ownerToken)).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

it('does not reuse a completed job ID while its flash image is retained', async () => {
  await finish({ ok: true, flashImage });
  ack(client.packets[0]);
  expect(manager.start(new Client(), identity, {})).toMatchObject({ status: 409 });
});

it('withholds flash at capacity without displacing an existing job image', async () => {
  await finish({ ok: true, flashImage });
  ack(client.packets[0]);
  for (let index = 1; index <= 4; index++) {
    const tab = new Client();
    const jobId = `quota-test-job-id-${index}`;
    expect(manager.start(tab, { ...identity, jobId }, {})).toMatchObject({ status: 200 });
    await tick();
    await finish({ ok: true, flashImage });
    const packet = tab.packets[0];
    expect(packet.payload.ok).toBe(true);
    if (index < 4) expect(packet.payload.flashImage).toBeDefined();
    else expect(packet.payload).not.toHaveProperty('flashImage');
    ack(packet);
  }
  expect(manager.getFlashImage(identity.jobId, identity.ownerToken)).toEqual(flashImage.bytes);
});

it.each([false, true])('withholds flash if the run fails or is cancelled (abort=%s)', async (abort) => {
  if (abort) manager.active.controller.abort();
  await finish({ ok: abort, flashImage });
  const packet = client.packets[0];
  expect(packet.payload.ok).toBe(false);
  expect(packet.payload).not.toHaveProperty('flashImage');
  expect(manager.getFlashImage(identity.jobId, identity.ownerToken)).toBeUndefined();
});

it('does not treat a transport ACK timeout as successful delivery', async () => {
  await finish();
  const terminal = client.packets[0];
  expect(terminal.timeout).toBe(15000);
  terminal.fail();
  expect(manager.jobs.size).toBe(1);
  await tick(15000);
  expect(manager.jobs.size).toBe(0);
});

it('preserves Unicode across packet boundaries and rejects an offset inside a surrogate pair', async () => {
  const source = 'x'.repeat(BATCH_CHARS - 1) + '🛠️ żółć\n';
  sink.emit('message', source);
  await finish();
  expect(client.packets[0].payload.text).toBe('x'.repeat(BATCH_CHARS - 1));
  client.disconnect();
  const reconnected = new Client();
  expect(manager.subscribe(reconnected, { ...identity, offset: BATCH_CHARS })).toMatchObject({ ok: false });
  expect(manager.subscribe(reconnected, { ...identity, offset: BATCH_CHARS - 1 })).toEqual({ ok: true });
  await tick(1);
  expect(reconnected.packets[0].payload.text).toBe('🛠️ żółć\n');
  await drain(reconnected);
  expect(manager.jobs.size).toBe(0);
});

it.each([null, 1, 'invalid', {}, { ...identity, offset: -1 }, { ...identity, offset: 1 }])(
  'rejects malformed or out-of-range subscription %p without throwing', input => {
    expect(() => manager.subscribe(new Client(), input)).not.toThrow();
    expect(manager.subscribe(new Client(), input)).toMatchObject({ ok: false });
  },
);

it('bounds retained memory and reports explicit cancellation when output exceeds 2 MiB', async () => {
  sink.emit('message', 'x'.repeat(MAX_LOG_BYTES - 100));
  sink.emit('message', 'x'.repeat(200));
  const retained = manager.jobs.get(identity.jobId);
  expect(signal.aborted).toBe(true);
  expect(Buffer.byteLength(retained.log)).toBeLessThanOrEqual(MAX_LOG_BYTES + 100);
  expect(retained.log).toContain('log exceeded the 2 MiB limit');
  sink.emit('message', 'x'.repeat(MAX_LOG_BYTES));
  expect(Buffer.byteLength(retained.log)).toBeLessThanOrEqual(MAX_LOG_BYTES + 100);
  await finish({ ok: false, cancelled: true });
  await drain();
  expect(client.packets.at(-1)).toMatchObject({
    event: 'compile:finished', payload: { ok: false, cancelled: true },
  });
  expect(manager.jobs.size).toBe(0);
});
