const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const { io } = require('socket.io-client');
const { mockModule, restoreMocks } = require('./mockCjs');

const mockWorkdir = fs.mkdtempSync(path.join(os.tmpdir(), 'tasmocompiler-http-'));
mockModule(__dirname, '../config/config', {
  tasmotaRepo: mockWorkdir,
  userPlatformioOverrideIni: `${mockWorkdir}/platformio_override.ini`,
  userConfigOvewrite: `${mockWorkdir}/user_config_override.h`,
  tasmotaMinimalBinary: `${mockWorkdir}/tasmota-minimal.bin.gz`,
});
const git = mockModule(__dirname, '../git/git', {
  isGitRepoAvailable: vi.fn(), getRepoTags: vi.fn(), cloneRepo: vi.fn(), pullRepo: vi.fn(),
});
const { compileCode } = mockModule(__dirname, '../compile/compile', { compileCode: vi.fn() });
const { server, compilationJobs } = require('../server');
const invalidBody = { ok: false, message: 'Wrong JSON data passed.' };

beforeEach(() => vi.clearAllMocks());
afterAll(() => {
  server.closeAllConnections();
  server.close();
  restoreMocks();
  fs.rmSync(mockWorkdir, { recursive: true, force: true });
});

it.each([
  ['missing body', null, null],
  ['missing required fields', '{}', 'application/json'],
  ['malformed JSON', '{"features":', 'application/json'],
  ['JSON scalar', 'true', 'application/json'],
  ['JSON array', '[1,2]', 'application/json'],
  ['JSON null', 'null', 'application/json'],
  ['unsupported media type', '{"version":{},"features":{},"network":{}}', 'text/plain'],
  ['unsupported charset', '{}', 'application/json; charset=iso-8859-1'],
  ['oversized JSON', JSON.stringify({ data: 'x'.repeat(103000) }), 'application/json'],
])('rejects %s once with the existing JSON error envelope without launching compilation', async (name, body, contentType) => {
  let query = request(server).post('/api/v1/compile');
  if (contentType) query = query.set('Content-Type', contentType);
  if (body !== null) query = query.send(body);
  const response = await query.expect(400).expect('Content-Type', /json/);
  expect(response.body).toEqual(invalidBody);
  expect(compileCode).not.toHaveBeenCalled();
  // A parser failure must leave the HTTP server healthy for the next request.
  await request(server).get('/api/v1/tcversion').expect(200);
});

it('rejects unsupported content encoding without launching compilation', async () => {
  const response = await request(server).post('/api/v1/compile')
    .set('Content-Type', 'application/json').set('Content-Encoding', 'unsupported')
    .send('{}').expect(400);
  expect(response.body).toEqual(invalidBody);
  expect(compileCode).not.toHaveBeenCalled();
});

it('rejects compilation without an owning connected tab', async () => {
  const data = { version: { tasmotaVersion: 'v16.0.0' }, network: {}, features: { board: {} } };
  await request(server).post('/api/v1/compile').send(data).expect(400);
  expect(compileCode).not.toHaveBeenCalled();
});

it('binds compilation to its connected tab and removes the result after final ACK', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const socket = io(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], reconnection: false });
  try {
    await new Promise(resolve => socket.once('connect', resolve));
    const data = { version: { tasmotaVersion: 'v16.0.0' }, network: {}, features: { board: {} } };
    const jobId = 'http-test-job-0001';
    const ownerToken = 'http-test-owner-0001';
    const received = new Promise(resolve => socket.once('compile:finished', (result, ack) => {
      ack({ offset: result.endOffset });
      resolve(result);
    }));
    compileCode.mockImplementationOnce(async sink => sink.emit('finished', { ok: true }));
    const response = await request(server).post('/api/v1/compile').send({ ...data, jobId, ownerToken, socketId: socket.id }).expect(200);
    expect(response.body).toEqual({ ok: true, jobId });
    expect(await received).toMatchObject({ ok: true, jobId, endOffset: 0 });
    expect(compileCode).toHaveBeenCalledTimes(1);
    expect(compileCode).toHaveBeenCalledWith(expect.objectContaining({ emit: expect.any(Function) }), data, { signal: expect.any(AbortSignal) });
    // A subsequent round trip ensures the ACK was processed before inspecting state.
    const unavailable = await new Promise(resolve => socket.emit('compile:subscribe', { jobId, ownerToken, offset: 0 }, resolve));
    expect(unavailable.ok).toBe(false);
    expect(compilationJobs.jobs.size).toBe(0);
  } finally {
    socket.disconnect();
    await compilationJobs.dispose();
    await new Promise(resolve => server.close(resolve));
  }
});

it('serves the owner the exact job bytes after ACK and a second compilation', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const socket = io(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], reconnection: false });
  try {
    await new Promise(resolve => socket.once('connect', resolve));
    const data = { version: {}, network: {}, features: { board: { platformio_env_name: 'tasmota4M' } } };
    const ownerToken = 'flash-test-owner-0001';
    const first = Buffer.from([0xe9, 0x00, 0xff]);
    const second = Buffer.from([0xe9, 0x01, 0x02]);
    for (const [jobId, bytes] of [['flash-test-job-0001', first], ['flash-test-job-0002', second]]) {
      compileCode.mockImplementationOnce(async sink => sink.emit('finished', {
        ok: true, flashImage: { chipFamily: 'ESP8266', minFlashBytes: 4194304, bytes },
      }));
      const received = new Promise(resolve => socket.once('compile:finished', (result, ack) => {
        ack({ offset: result.endOffset });
        resolve(result);
      }));
      await request(server).post('/api/v1/compile').send({ ...data, jobId, ownerToken, socketId: socket.id }).expect(200);
      expect(await received).toEqual({
        jobId, endOffset: 0, ok: true,
        flashImage: { chipFamily: 'ESP8266', minFlashBytes: 4194304, offset: 0, expiresAt: expect.any(Number) },
      });
      await new Promise(resolve => socket.emit('compile:subscribe', { jobId, ownerToken, offset: 0 }, resolve));
      expect(compilationJobs.jobs.size).toBe(0);
    }
    const endpoint = '/api/v1/compile/flash-test-job-0001/flash-image';
    await request(server).get(endpoint).query({ ownerToken }).expect('Cache-Control', 'no-store').expect(404);
    await request(server).get(endpoint).set('X-Compile-Owner', 'some-other-owner-0001').expect(404);
    await request(server).get('/api/v1/compile/missing-test-job-000/flash-image')
      .set('X-Compile-Owner', ownerToken).expect(404);
    const response = await request(server).get(endpoint).set('X-Compile-Owner', ownerToken)
      .expect('Cache-Control', 'no-store').expect('Content-Type', 'application/octet-stream').expect(200);
    expect(response.body).toEqual(first);
  } finally {
    socket.disconnect();
    await compilationJobs.dispose();
    await new Promise(resolve => server.close(resolve));
  }
});

it('keeps a 300 KiB burst with its owner, rejects a second compilation and resumes after reconnect', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const owner = io(url, { transports: ['websocket'], reconnection: false });
  const stranger = io(url, { transports: ['websocket'], reconnection: false });
  let resolveRun;
  let output;
  try {
    await Promise.all([owner, stranger].map(socket => new Promise(resolve => socket.once('connect', resolve))));
    const identity = { jobId: 'socket-burst-job-0001', ownerToken: 'socket-burst-owner-0001' };
    const data = { version: {}, network: {}, features: {} };
    const source = 'Zażółć 🛠️\n'.repeat(22000);
    let log = '';
    let autoAck = false;
    let packets = 0;
    let acknowledgeFirst;
    const first = new Promise(resolve => owner.on('compile:batch', (packet, ack) => {
      expect(packet.offset).toBe(log.length);
      expect(Buffer.byteLength(packet.text)).toBeLessThanOrEqual(32768);
      log += packet.text;
      packets++;
      if (autoAck) ack({ offset: log.length });
      else { acknowledgeFirst = ack; resolve(packet); }
    }));
    const stolen = vi.fn();
    stranger.on('compile:batch', stolen);
    stranger.on('compile:finished', stolen);
    compileCode.mockImplementationOnce(sink => {
      output = sink;
      return new Promise(resolve => { resolveRun = resolve; });
    });
    await request(server).post('/api/v1/compile').send({ ...data, ...identity, socketId: owner.id }).expect(200);
    output.emit('message', source);
    await first;
    await request(server).post('/api/v1/compile').send({ ...data, ...identity, socketId: stranger.id }).expect(409);
    await request(server).get('/api/v1/pullrepo').expect(409);
    expect(git.pullRepo).not.toHaveBeenCalled();
    expect(await new Promise(resolve => stranger.emit('compile:subscribe', { ...identity, offset: 0 }, resolve)))
      .toMatchObject({ ok: false, code: 'OWNER_CONNECTED' });
    expect(await new Promise(resolve => stranger.emit('compile:subscribe', null, resolve))).toMatchObject({ ok: false });
    expect(stolen).not.toHaveBeenCalled();
    expect(packets).toBe(1); // No ACK means no second packet, even for a large burst.
    const disconnected = new Promise(resolve => compilationJobs.active.socket.once('disconnect', resolve));
    acknowledgeFirst({ offset: log.length });
    owner.disconnect();
    await disconnected;
    output.emit('finished', { ok: true });
    resolveRun();
    const reconnected = new Promise(resolve => owner.once('connect', resolve));
    owner.connect();
    await reconnected;
    autoAck = true;
    const completed = new Promise(resolve => owner.once('compile:finished', (result, ack) => {
      expect(result.endOffset).toBe(log.length);
      ack({ offset: log.length });
      resolve(result);
    }));
    expect(await new Promise(resolve => owner.emit('compile:subscribe', { ...identity, offset: log.length }, resolve)))
      .toEqual({ ok: true });
    expect(await completed).toMatchObject({ ok: true, jobId: identity.jobId });
    expect(log).toBe(source);
    expect(packets).toBeGreaterThan(1);
    expect(stolen).not.toHaveBeenCalled();
    await new Promise(resolve => owner.emit('compile:subscribe', { ...identity, offset: log.length }, resolve));
    expect(compilationJobs.jobs.size).toBe(0);
  } finally {
    resolveRun?.();
    owner.disconnect();
    stranger.disconnect();
    await compilationJobs.dispose();
    await new Promise(resolve => server.close(resolve));
  }
});

it.each([
  ['repoavailability', 'isGitRepoAvailable', { result: false }],
  ['repotags', 'getRepoTags', { tags: [] }],
  ['clonerepo', 'cloneRepo', { tags: [] }],
  ['pullrepo', 'pullRepo', { tags: [] }],
])('retains the %s API error response', async (route, method, fallback) => {
  git[method].mockRejectedValueOnce(new Error('Fixture Git failure'));
  const response = await request(server).get(`/api/v1/${route}`).expect(500).expect('Content-Type', /json/);
  expect(response.body).toEqual({ ok: false, ...fallback, message: 'Fixture Git failure' });
});

it.each([
  ['repoavailability', 'isGitRepoAvailable', true, { result: true }],
  ['repotags', 'getRepoTags', ['v16.0.0'], { tags: ['v16.0.0'] }],
  ['clonerepo', 'cloneRepo', ['v16.0.0'], { tags: ['v16.0.0'] }],
  ['pullrepo', 'pullRepo', ['v16.0.0'], { tags: ['v16.0.0'] }],
])('retains the %s API success response', async (route, method, value, payload) => {
  git[method].mockResolvedValueOnce(value);
  const response = await request(server).get(`/api/v1/${route}`).expect(200);
  expect(response.body).toEqual({ ok: true, ...payload });
});

it('serves generated configuration and binary downloads as attachments and returns 404 for missing files', async () => {
  fs.mkdirSync(path.join(mockWorkdir, 'build_output/firmware'), { recursive: true });
  for (const [file, relative] of [
    ['platformio_override.ini', 'platformio_override.ini'],
    ['user_config_override.h', 'user_config_override.h'],
    ['tasmota-minimal.bin.gz', 'tasmota-minimal.bin.gz'],
    ['tasmota.bin', 'build_output/firmware/tasmota.bin'],
  ]) {
    const data = Buffer.from([0, 1, 2, 255]);
    fs.writeFileSync(path.join(mockWorkdir, relative), data);
    const response = await request(server).get(`/download/${file}`).buffer(true)
      .parse((res, done) => { const chunks = []; res.on('data', b => chunks.push(b)); res.on('end', () => done(null, Buffer.concat(chunks))); })
      .expect(200).expect('Content-Disposition', /attachment/);
    expect(response.body).toEqual(data);
  }
  await request(server).get('/download/missing.bin').expect(404);
  await request(server).get('/nonexistent-path').expect(404);
});

it.each([
  '..%2f..%2fprivate-fixture.txt',
  '%2e%2e%2f%2e%2e%2fprivate-fixture.txt',
  '..%5c..%5cprivate-fixture.txt',
  '%2e%2e%5c%2e%2e%5cprivate-fixture.txt',
  'nested%2ffirmware.bin',
  'nested%5cfirmware.bin',
  'firmware%00.bin',
])('rejects encoded path components in download filename %s', async filename => {
  fs.writeFileSync(path.join(mockWorkdir, 'private-fixture.txt'), 'harmless private fixture marker');
  const response = await request(server).get(`/download/${filename}`).expect(400);
  expect(response.text).not.toContain('harmless private fixture marker');
  expect(response.headers['content-disposition']).toBeUndefined();
});

it('rate-limits download requests with standard headers and returns 429 once exceeded', async () => {
  const first = await request(server).get('/download/missing.bin').expect(404);
  expect(first.headers['ratelimit-limit']).toBe('100');
  const remaining = Number(first.headers['ratelimit-remaining']);
  expect(Number.isInteger(remaining)).toBe(true);
  expect(remaining).toBeGreaterThanOrEqual(0);
  expect(remaining).toBeLessThan(100);

  for (let i = 0; i < remaining; i += 1) {
    await request(server).get('/download/missing.bin').expect(404);
  }

  const limited = await request(server).get('/download/missing.bin').expect(429);
  expect(limited.body).toEqual({
    ok: false,
    message: 'Too many download requests, please try again later.',
  });
});
