const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { mockModule, restoreMocks } = require('../../__test__/mockCjs');
const actualConfig = require('../../config/config');
const mockRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'tasmocompiler-image-'));
const fsMock = mockModule(__dirname, 'fs-extra', require('../../../__mocks__/fs-extra'));
mockModule(__dirname, '../../config/config', { ...actualConfig, tasmotaRepo: mockRepo });
const { switchToBranch } = mockModule(__dirname, '../../git/git', { switchToBranch: vi.fn() });
const { spawn } = mockModule(__dirname, 'node:child_process', { spawn: vi.fn() });

const { compileCode } = require('../compile');
const { minVersion, userConfigOvewrite } = require('../../config/config');

const testData = {
  version: { tasmotaVersion: minVersion },
  network: {},
  features: { board: { name: 'esp8266_generic', defines: {}, platformio_entries: {} } },
  customParams: '',
};

const socket = {
  emit: vi.fn(),
};

afterAll(() => {
  restoreMocks();
  fs.rmSync(mockRepo, { recursive: true, force: true });
});

const firmwareDir = path.join(mockRepo, 'build_output', 'firmware');

function makeEspImage(chip, loadAddr, entryAddr, byte, appendDigest = false, chipId = 0) {
  const headerSize = chip === 'ESP8266' ? 8 : 24;
  const end = headerSize + 8 + 4;
  const image = Buffer.alloc((end | 15) + 1);
  image[0] = 0xe9;
  image[1] = 1;
  image.writeUInt32LE(entryAddr, 4);
  if (chip !== 'ESP8266') image.writeUInt16LE(chipId, 12);
  image.writeUInt32LE(loadAddr, headerSize);
  image.writeUInt32LE(4, headerSize + 4);
  image[headerSize + 8] = byte;
  image[image.length - 1] = byte ^ 0xef;
  if (appendDigest) {
    image[23] = 1;
    return Buffer.concat([image, createHash('sha256').update(image).digest()]);
  }
  return image;
}

function esp8266Image(flashSize = 2) {
  const bootloader = makeEspImage('ESP8266', 0x4010f000, 0x4010f400, 1);
  const legacyAppHeaderOffset = 0x1000;
  const app = makeEspImage('ESP8266', 0x40201010, 0x401000b8, 42);
  bootloader[3] = app[3] = flashSize << 4;
  const image = Buffer.concat([bootloader, Buffer.alloc(legacyAppHeaderOffset - bootloader.length, 0xaa), app]);
  // Reference values computed by Arduino ESP8266's elf2bin.py with both words zeroed.
  const crcByFlashSize = { 2: 0x5610ff84, 3: 0xd49c5d77, 4: 0x54781777 };
  image.writeUInt32LE(image.length, 0xff8);
  image.writeUInt32LE(crcByFlashSize[flashSize], 0xffc);
  return image;
}

const partitionTableOffset = 0x8000;
const partitionRecordSize = 32;
const partitionFooter = partitionTableOffset + 3 * partitionRecordSize;

function writePartition(image, index, type, subtype, offset, size) {
  const record = partitionTableOffset + partitionRecordSize * index;
  image.fill(0, record, record + partitionRecordSize);
  image.writeUInt16LE(0x50aa, record);
  image[record + 2] = type;
  image[record + 3] = subtype;
  image.writeUInt32LE(offset, record + 4);
  image.writeUInt32LE(size, record + 8);
}

function writePartitionFooter(image, footer = partitionFooter) {
  image.fill(0xff, footer, footer + partitionRecordSize);
  image.writeUInt16LE(0xebeb, footer);
  createHash('md5').update(image.subarray(partitionTableOffset, footer)).digest().copy(image, footer + 16);
}

function esp32Factory(appendDigest = true, chipId = 0) {
  const app = makeEspImage('ESP32', 0x3f400020, 0x40080084, 55, appendDigest, chipId);
  const image = Buffer.alloc(0xe0000 + app.length, 0xff);
  makeEspImage('ESP32', 0x40078000, 0x40080554, 2, appendDigest, chipId).copy(image, 0x1000);
  writePartition(image, 0, 0, 0, 0x10000, 0xd0000);
  writePartition(image, 1, 0, 0x10, 0xe0000, 0x2d0000);
  writePartition(image, 2, 1, 0x82, 0x3b0000, 0x50000);
  writePartitionFooter(image);
  app.copy(image, 0x10000);
  app.copy(image, 0xe0000);
  return image;
}

const buildData = env => ({
  ...testData,
  features: {
    board: {
      ...testData.features.board,
      platformio_env_name: env,
      platformio_entries: {
        tasmota2M: { board: 'esp8266_2M1M' }, tasmota4M: { board: 'esp8266_4M2M' },
      }[env] || {},
    },
  },
});

function mockBuild(write, code = 0) {
  spawn.mockImplementationOnce(() => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    queueMicrotask(() => {
      write?.();
      child.emit('close', code);
    });
    return child;
  });
}

describe('compile.js test', () => {
  describe('testing compileCode', () => {
    beforeEach(() => {
      vi.clearAllMocks();
      switchToBranch.mockResolvedValue(minVersion);
      fsMock.__setRetFsPathExistsSync(false);
      fsMock.__setFsWriteFileReject(false);
    });

    it('reports a file write failure without starting PlatformIO', async () => {
      fsMock.__setFsWriteFileReject(true);
      await compileCode(socket, testData);

      expect(fsMock.writeFile).toHaveBeenCalledWith(userConfigOvewrite, expect.any(String));
      expect(socket.emit).toHaveBeenCalledWith('message', expect.stringContaining(`Cannot write to ${userConfigOvewrite}`));
      expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: false });
      expect(spawn).not.toHaveBeenCalled();
    });

    it('reports a checkout failure without writing configuration files', async () => {
      switchToBranch.mockRejectedValueOnce(new Error('Unable to checkout'));
      await compileCode(socket, testData);

      expect(fsMock.writeFile).not.toHaveBeenCalled();
      expect(socket.emit).toHaveBeenCalledWith('message', 'Unable to checkout');
      expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: false });
      expect(spawn).not.toHaveBeenCalled();
    });
  });
});

describe('job flash snapshot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fs.rmSync(firmwareDir, { recursive: true, force: true });
    fs.rmSync(path.join(mockRepo, '.pio'), { recursive: true, force: true });
    fs.mkdirSync(firmwareDir, { recursive: true });
  });

  it.each([
    ['ESP8266', 'tasmota', 'tasmota.bin', 'ESP8266', 1048576, esp8266Image],
    ['ESP8266 2MB', 'tasmota2M', 'tasmota2M.bin', 'ESP8266', 2097152, () => esp8266Image(3)],
    ['ESP8266 4MB', 'tasmota4M', 'tasmota4M.bin', 'ESP8266', 4194304, () => esp8266Image(4)],
    ['ESP32 with SHA-256 trailers', 'tasmota32', 'tasmota32.factory.bin', 'ESP32', 4194304, esp32Factory],
    ['ESP32 without SHA-256 trailers', 'tasmota32', 'tasmota32.factory.bin', 'ESP32', 4194304, () => esp32Factory(false)],
    ['ESP32-CAM with SHA-256 trailers', 'tasmota32-webcam', 'tasmota32-webcam.factory.bin', 'ESP32', 4194304, esp32Factory],
    ['ESP32-CAM without SHA-256 trailers', 'tasmota32-webcam', 'tasmota32-webcam.factory.bin', 'ESP32', 4194304, () => esp32Factory(false)],
    ['ESP32-S2 with SHA-256 trailers', 'tasmota32s2', 'tasmota32s2.factory.bin', 'ESP32-S2', 4194304, () => esp32Factory(true, 2)],
    ['ESP32-S2 without SHA-256 trailers', 'tasmota32s2', 'tasmota32s2.factory.bin', 'ESP32-S2', 4194304, () => esp32Factory(false, 2)],
  ])('captures a newly generated %s serial image before resolving', async (label, env, name, chipFamily, minFlashBytes, makeImage) => {
    const bytes = makeImage();
    mockBuild(() => fs.writeFileSync(path.join(firmwareDir, name), bytes));
    await compileCode(socket, buildData(env));
    fs.writeFileSync(path.join(firmwareDir, name), Buffer.from([1, 2, 3]));
    expect(socket.emit).toHaveBeenLastCalledWith('finished', {
      ok: true, flashImage: { chipFamily, minFlashBytes, bytes: expect.any(Buffer) },
    });
    expect(socket.emit.mock.lastCall[1].flashImage.bytes.equals(bytes)).toBe(true);
  });

  it('does not expose a flash image whose output already existed before PlatformIO', async () => {
    const file = path.join(firmwareDir, 'tasmota.bin');
    fs.writeFileSync(file, esp8266Image());
    mockBuild();
    await compileCode(socket, buildData('tasmota'));
    expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: true });
    expect(fs.readFileSync(file)).toEqual(esp8266Image());
  });

  it.each([
    ['tasmota32', 'tasmota32.factory.bin', () => esp32Factory()],
    ['tasmota32-webcam', 'tasmota32-webcam.factory.bin', () => esp32Factory()],
    ['tasmota32s2', 'tasmota32s2.factory.bin', () => esp32Factory(true, 2)],
  ])('does not expose a newly copied %s output if the intermediate factory image was stale', async (env, filename, makeImage) => {
    const intermediate = path.join(mockRepo, '.pio', 'build', env, 'firmware.factory.bin');
    fs.mkdirSync(path.dirname(intermediate), { recursive: true });
    fs.writeFileSync(intermediate, makeImage());
    mockBuild(() => fs.copyFileSync(intermediate, path.join(firmwareDir, filename)));
    await compileCode(socket, buildData(env));
    expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: true });
  });

  it('does not expose a newly copied ESP8266 4MB output if its intermediate image was stale', async () => {
    const intermediate = path.join(mockRepo, '.pio/build/tasmota4M/firmware.bin');
    fs.mkdirSync(path.dirname(intermediate), { recursive: true });
    fs.writeFileSync(intermediate, esp8266Image(4));
    mockBuild(() => fs.copyFileSync(intermediate, path.join(firmwareDir, 'tasmota4M.bin')));
    await compileCode(socket, buildData('tasmota4M'));
    expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: true });
  });

  it.each([
    // These bytes are not covered by either image's segment XOR checksum.
    ['app entry point', 0x1004],
    ['eboot image length', 0xff8],
    ['eboot CRC', 0xffc],
  ])('omits flash metadata for an ESP8266 image with a corrupt %s', async (field, offset) => {
    const image = esp8266Image();
    image[offset] ^= 1;
    mockBuild(() => fs.writeFileSync(path.join(firmwareDir, 'tasmota.bin'), image));
    await compileCode(socket, buildData('tasmota'));
    const [event, { ok, flashImage }] = socket.emit.mock.lastCall;
    expect([event, ok, Boolean(flashImage)]).toEqual(['finished', true, false]);
  });

  it.each([
    ['bootloader', 0x1000],
    ['safeboot', 0x10000],
    ['ota_0 app', 0xe0000],
  ])('omits flash metadata for an ESP32 %s with a bad SHA-256 digest', async (component, start) => {
    const image = esp32Factory();
    // The XOR checksum does not cover the entry address; SHA-256 does.
    image[start + 4] ^= 1;
    mockBuild(() => fs.writeFileSync(path.join(firmwareDir, 'tasmota32.factory.bin'), image));
    await compileCode(socket, buildData('tasmota32'));
    const [event, { ok, flashImage }] = socket.emit.mock.lastCall;
    expect([event, ok, Boolean(flashImage)]).toEqual(['finished', true, false]);
  });

  it.each([
    ['missing MD5 footer', image => { image.fill(0xff, partitionFooter, partitionFooter + partitionRecordSize); }],
    ['bad MD5 digest', image => { image[partitionFooter + 16] ^= 1; }],
    ['corrupted data partition entry', image => { image[partitionFooter - partitionRecordSize + 12] ^= 1; }],
    ['malformed MD5 footer marker', image => { image[partitionFooter + 2] ^= 1; }],
    ['partition entry after the footer', image => writePartition(image, 4, 1, 0x02, 0x9000, 0x5000)],
    ['MD5 footer without room for the end marker', image => {
      const lastRecord = (0xc00 / partitionRecordSize) - 1;
      writePartition(image, 1, 0, 0x10, 0xe0000, 0x220000);
      writePartition(image, 2, 1, 0x82, 0x3ff000, 0x1000);
      for (let index = 3; index < lastRecord; index++) {
        writePartition(image, index, 1, 0x02, 0x300000 + (index - 3) * 0x1000, 0x1000);
      }
      writePartitionFooter(image, partitionTableOffset + lastRecord * partitionRecordSize);
    }],
    ['data partition past the flash boundary with a valid MD5', image => {
      writePartition(image, 2, 1, 0x82, 0x3b0000, 0x51000);
      writePartitionFooter(image);
    }],
    ['overlapping partitions with a valid MD5', image => {
      writePartition(image, 2, 1, 0x82, 0x3af000, 0x50000);
      writePartitionFooter(image);
    }],
  ])('omits flash metadata for an ESP32 partition table with %s', async (reason, corruptTable) => {
    const image = esp32Factory();
    corruptTable(image);
    mockBuild(() => fs.writeFileSync(path.join(firmwareDir, 'tasmota32.factory.bin'), image));
    await compileCode(socket, buildData('tasmota32'));
    const [event, { ok, flashImage }] = socket.emit.mock.lastCall;
    expect([event, ok, Boolean(flashImage)]).toEqual(['finished', true, false]);
  });

  it.each([
    ['missing', 'tasmota', 'tasmota.bin', () => undefined],
    ['corrupt checksum', 'tasmota', 'tasmota.bin', () => { const image = esp8266Image(); image[image.length - 1] ^= 1; return image; }],
    ['gzip header', 'tasmota', 'tasmota.bin', () => Buffer.from([0x1f, 0x8b, 0x08, 0x00])],
    ['truncated app', 'tasmota', 'tasmota.bin', () => esp8266Image().subarray(0, -1)],
    ['oversized', 'tasmota', 'tasmota.bin', () => Buffer.alloc(4 * 1024 * 1024 + 1)],
    ['4MB image in the 1MB environment', 'tasmota', 'tasmota.bin', () => esp8266Image(4)],
    ['4MB image in the 2MB environment', 'tasmota2M', 'tasmota2M.bin', () => esp8266Image(4)],
    ['1MB image in the 4MB environment', 'tasmota4M', 'tasmota4M.bin', esp8266Image],
    ['4MB image with a wrong bootloader flash size', 'tasmota4M', 'tasmota4M.bin', () => {
      const image = esp8266Image(4);
      image[3] = 0x20;
      return image;
    }],
    ['4MB image with a wrong app flash size', 'tasmota4M', 'tasmota4M.bin', () => {
      const image = esp8266Image(4);
      image[0x1003] = 0x20;
      return image;
    }],
    ['4MB image with a corrupt checksum', 'tasmota4M', 'tasmota4M.bin', () => {
      const image = esp8266Image(4);
      image[image.length - 1] ^= 1;
      return image;
    }],

    ['plain ESP32 app', 'tasmota32', 'tasmota32.factory.bin', () => makeEspImage('ESP32', 0x3f400020, 0x40080084, 55)],
    ['ESP32 variant', 'tasmota32', 'tasmota32.factory.bin', () => { const image = esp32Factory(); image[0x100c] = 5; return image; }],
    ['ESP32-S2 image in classic ESP32 environment', 'tasmota32', 'tasmota32.factory.bin', () => esp32Factory(true, 2)],
    ['ESP32-S2 image in ESP32-CAM environment', 'tasmota32-webcam', 'tasmota32-webcam.factory.bin', () => esp32Factory(true, 2)],
    ['classic ESP32 image in ESP32-S2 environment', 'tasmota32s2', 'tasmota32s2.factory.bin', () => esp32Factory(true, 0)],
    ['unsupported environment', 'tasmota32c3', 'tasmota32.factory.bin', esp32Factory],
  ])('omits flash metadata for %s but keeps the successful compilation', async (reason, env, name, makeImage) => {
    const image = makeImage();
    mockBuild(() => { if (image) fs.writeFileSync(path.join(firmwareDir, name), image); });
    await compileCode(socket, buildData(env));
    const [event, { ok, flashImage }] = socket.emit.mock.lastCall;
    expect([event, ok, Boolean(flashImage)]).toEqual(['finished', true, false]);
  });

  it('does not expose a valid image produced by a failed compiler process', async () => {
    mockBuild(() => fs.writeFileSync(path.join(firmwareDir, 'tasmota.bin'), esp8266Image()), 1);
    await compileCode(socket, buildData('tasmota'));
    expect(socket.emit).toHaveBeenLastCalledWith('finished', { ok: false });
  });
});
