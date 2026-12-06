// Exercise real HTTP, Socket.IO, Git and process execution without downloading toolchains.
// A tiny local repository and a stand-in `pio` keep this check deterministic and offline.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');
const request = require('supertest');

function waitForEvent(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, receive);
      reject(new Error(`Timed out waiting for Socket.IO ${event}`));
    }, 15000);
    function receive(data) {
      clearTimeout(timer);
      resolve(data);
    }
    socket.once(event, receive);
  });
}

async function main() {
  const initialCwd = process.cwd();
  const workdir = await fs.mkdtemp(path.join(os.tmpdir(), 'tasmocompiler smoke-'));
  let server;
  let socket;
  try {
    process.env.WORKDIR = workdir;
    const config = require('../server/config/config');
    const expectedTags = require('../package.json').version.toLowerCase().includes('dev')
      ? [config.edgeBranch]
      : [config.minVersion];
    const upstream = path.join(workdir, 'upstream');
    await fs.mkdir(path.join(upstream, 'tasmota'), { recursive: true });
    await fs.writeFile(path.join(upstream, 'tasmota/tasmota.ino'), 'char image_name[64];\n');
    const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-C', upstream, ...args], { stdio: 'pipe' });
    git('init', '-b', config.edgeBranch);
    git('add', '.');
    git('-c', 'user.name=Smoke Test', '-c', 'user.email=smoke@example.invalid', 'commit', '-m', 'Fixture');
    git('tag', config.minVersion);

    const bin = path.join(workdir, 'bin');
    await fs.mkdir(bin);
    const invocations = path.join(bin, 'invocations');
    process.env.TC_SMOKE_INVOCATIONS = invocations;
    await fs.writeFile(path.join(bin, 'pio'), '#!/bin/sh\nset -eu\nprintf "run\\n" >> "$TC_SMOKE_INVOCATIONS"\npwd > build-cwd.txt\nmkdir -p build_output/firmware\nprintf "smoke firmware\\n" > build_output/firmware/tasmota.bin\nprintf "Smoke compilation output\\n"\nprintf "Smoke stderr tail\\n" >&2\nexit "${TC_SMOKE_EXIT_CODE:-0}"\n', { mode: 0o755 });
    process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
    // Redirect only this process's Git source; production configuration is unchanged.
    config.githubRepo = upstream;
    ({ server } = require('../server/server'));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function json(url, options) {
      const response = await fetch(`${base}${url}`, { signal: AbortSignal.timeout(15000), ...options });
      assert.equal(response.status, 200, `${url}: ${await response.clone().text()}`);
      return response.json();
    }

    const page = await fetch(base);
    assert.equal(page.status, 200, 'Build the frontend before running the smoke test');
    const html = await page.text();
    assert.match(html, /<div id="root"><\/div>/);
    const script = html.match(/src="([^"]+\.js)"/);
    assert.ok(script, 'Built frontend must reference its JavaScript bundle');
    const bundle = await fetch(new URL(script[1], base));
    assert.equal(bundle.status, 200);
    assert.match(bundle.headers.get('content-type'), /javascript/);
    const css = html.match(/href="([^"]+\.css)"/);
    assert.ok(css, 'Built frontend must reference its stylesheet');
    const stylesheet = await fetch(new URL(css[1], base));
    assert.equal(stylesheet.status, 200);
    assert.match(stylesheet.headers.get('content-type'), /css/);
    const version = await request(server).get('/api/v1/tcversion').expect(200);
    assert.deepEqual(version.body, { ok: true, version: require('../package.json').version });
    assert.deepEqual(await json('/api/v1/repoavailability'), { ok: true, result: false });
    assert.deepEqual(await json('/api/v1/clonerepo'), { ok: true, tags: expectedTags });
    assert.deepEqual(await json('/api/v1/repoavailability'), { ok: true, result: true });
    assert.deepEqual(await json('/api/v1/repotags'), { ok: true, tags: expectedTags });
    await fs.writeFile(path.join(upstream, 'revision.txt'), 'Updated upstream revision\n');
    git('add', '.');
    git('-c', 'user.name=Smoke Test', '-c', 'user.email=smoke@example.invalid', 'commit', '-m', 'Update fixture');
    assert.deepEqual(await json('/api/v1/pullrepo'), { ok: true, tags: expectedTags });
    assert.equal(await fs.readFile(path.join(config.tasmotaRepo, 'revision.txt'), 'utf8'), 'Updated upstream revision\n');

    // Compilation must reset tracked changes, clean untracked files and select the release tag.
    await fs.writeFile(path.join(config.tasmotaRepo, 'tasmota/tasmota.ino'), 'Dirty working tree\n');
    const staleFile = path.join(config.tasmotaRepo, 'stale-build.tmp');
    await fs.writeFile(staleFile, 'Stale build artifact\n');

    socket = io(base, { autoConnect: false, reconnection: false, transports: ['websocket'] });
    const welcome = waitForEvent(socket, 'message');
    socket.connect();
    assert.match(await welcome, /Welcome/);
    const messages = [];
    socket.on('compile:batch', (packet, ack) => {
      assert.equal(packet.offset, messages.join('').length);
      messages.push(packet.text);
      ack({ offset: packet.offset + packet.text.length });
    });
    const compileData = {
      version: { tasmotaVersion: config.minVersion },
      network: { STA_SSID1: 'smoke-network' },
      features: { board: { name: 'esp8266_generic', defines: {}, platformio_env_name: 'tasmota', platformio_entries: {} } },
      customParams: '#define SMOKE_TEST',
    };
    async function startCompile(data = compileData) {
      const jobId = randomUUID();
      assert.deepEqual(await json('/api/v1/compile', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, jobId, ownerToken: randomUUID(), socketId: socket.id }),
      }), { ok: true, jobId });
    }
    const completions = [];
    socket.on('compile:finished', (data, ack) => {
      assert.equal(data.endOffset, messages.join('').length);
      completions.push(data);
      ack({ offset: data.endOffset });
    });
    const finished = waitForEvent(socket, 'compile:finished');
    await startCompile();
    assert.equal((await finished).ok, true);
    assert.match(messages.join(''), /Smoke compilation output/);
    assert.match(messages.join(''), /Smoke stderr tail/);
    assert.equal((await fs.readFile(invocations, 'utf8')).trim(), 'run');
    const processCwd = (await fs.readFile(path.join(config.tasmotaRepo, 'build-cwd.txt'), 'utf8')).trim();
    assert.equal(await fs.realpath(processCwd), await fs.realpath(config.tasmotaRepo));
    assert.equal(completions.length, 1, 'A successful process must finish exactly once');
    assert.equal(await fs.readFile(path.join(config.tasmotaRepo, 'tasmota/tasmota.ino'), 'utf8'), 'char image_name[64];\n');
    await assert.rejects(fs.stat(staleFile), { code: 'ENOENT' });
    const selectedCommit = execFileSync('git', ['-C', config.tasmotaRepo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.equal(selectedCommit, git('rev-parse', config.minVersion).toString().trim());

    for (const [file, expected] of [
      ['firmware.bin', /^smoke firmware\n$/],
      ['user_config_override.h', /#define STA_SSID1\s+"smoke-network"/],
      ['platformio_override.ini', /default_envs = tasmota/],
    ]) {
      const response = await fetch(`${base}/download/${file === 'firmware.bin' ? 'tasmota.bin' : file}`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-disposition'), /attachment/);
      assert.match(await response.text(), expected);
    }
    // Repeat the real process path with a failing executable, preserving stderr and status.
    process.env.TC_SMOKE_EXIT_CODE = '7';
    messages.length = 0;
    const failed = waitForEvent(socket, 'compile:finished');
    await startCompile();
    assert.equal((await failed).ok, false);
    assert.match(messages.join(''), /Smoke compilation output/);
    assert.match(messages.join(''), /Smoke stderr tail/);
    assert.match(messages.join(''), /Finished\. Exit code: 7/);
    assert.equal(completions.length, 2, 'A failed process must finish exactly once');
    const launches = await fs.readFile(invocations, 'utf8');
    assert.equal(launches, 'run\nrun\n');
    delete process.env.TC_SMOKE_EXIT_CODE;

    messages.length = 0;
    const checkoutFailed = waitForEvent(socket, 'compile:finished');
    await startCompile({ ...compileData, version: { tasmotaVersion: 'missing-smoke-release' } });
    assert.equal((await checkoutFailed).ok, false);
    assert.equal(await fs.readFile(invocations, 'utf8'), launches, 'Checkout failure must not launch PlatformIO');
    await request(server).get('/download/missing.bin').expect(404);

    const invalid = await fetch(`${base}/api/v1/compile`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).ok, false);
    console.log('Smoke checks passed: frontend JS/CSS, API, local Git operations, Socket.IO, stdout/stderr, successful/failed processes, working directory and downloads.');
    console.log('PlatformIO was simulated; real firmware compilation is a separate check.');
  } finally {
    socket?.disconnect();
    if (server?.listening) {
      const closed = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      server.closeAllConnections();
      await closed;
    }
    process.chdir(initialCwd);
    delete process.env.TC_SMOKE_INVOCATIONS;
    delete process.env.TC_SMOKE_EXIT_CODE;
    await fs.rm(workdir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
