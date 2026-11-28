const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');

const mockWorkdir = fs.mkdtempSync(path.join(os.tmpdir(), 'tasmocompiler-http-'));
jest.mock('../config/config', () => ({
  tasmotaRepo: mockWorkdir,
  userPlatformioOverrideIni: `${mockWorkdir}/platformio_override.ini`,
  userConfigOvewrite: `${mockWorkdir}/user_config_override.h`,
  tasmotaMinimalBinary: `${mockWorkdir}/tasmota-minimal.bin.gz`,
}));
jest.mock('../git/git', () => ({
  isGitRepoAvailable: jest.fn(), getRepoTags: jest.fn(), cloneRepo: jest.fn(), pullRepo: jest.fn(),
}));
jest.mock('../compile/compile', () => ({ compileCode: jest.fn() }));
const git = require('../git/git');
const { compileCode } = require('../compile/compile');
const { server } = require('../server');
const invalidBody = { ok: false, message: 'Wrong JSON data passed.' };

beforeEach(() => jest.clearAllMocks());
afterAll(() => {
  server.closeAllConnections();
  server.close();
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

it('accepts the compilation payload and invokes compilation once', async () => {
  const data = { version: { tasmotaVersion: 'v16.0.0' }, network: {}, features: { board: {} } };
  const response = await request(server).post('/api/v1/compile').send(data).expect(200);
  expect(response.body).toEqual({ ok: true });
  expect(compileCode).toHaveBeenCalledTimes(1);
  expect(compileCode).toHaveBeenCalledWith(undefined, data);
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
