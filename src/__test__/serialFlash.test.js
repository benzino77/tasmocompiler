import { ESPLoader as RealLoader, Transport } from 'esptool-js';
import { ESP32ROM } from 'esptool-js/lib/targets/esp32.js';
import { ESP32S2ROM } from 'esptool-js/lib/targets/esp32s2.js';
import { ESP8266ROM } from 'esptool-js/lib/targets/esp8266.js';
import { vi } from 'vitest';
import { flashSerial } from '../components/DownloadLinks/serialFlash';

const MiB = 1024 * 1024;

function fixture({ family = 'ESP32', singleCore = false, size = '4MB', usbOtg = false,
  secureDownloadMode = false, crypt = 0, boot = 0, writeError, resetError } = {}) {
  const packets = [];
  let input;
  const port = {
    getInfo: () => (usbOtg ? { usbVendorId: 0x303a, usbProductId: 0x0002 } : { usbVendorId: 0x10c4, usbProductId: 0xea60 }),
    readable: new ReadableStream({ start(controller) { input = controller; } }),
    writable: new WritableStream({ write: (data) => {
      if (writeError) throw writeError;
      packets.push([...data]);
    } }),
    close: vi.fn(async () => {
      if (port.readable.locked || port.writable.locked) throw new Error('Locked port');
    }),
  };
  const chip = family === 'ESP32' ? new ESP32ROM()
    : family === 'ESP32-S2' ? new ESP32S2ROM()
    : family ? { CHIP_NAME: family } : null;
  const registers = new Map([
    [0x3ff5a000, crypt], [0x3ff5a00c, Number(singleCore)], [0x3ff5a010, 0], [0x3ff5a018, boot],
    [0x3f41a034, crypt], [0x3f41a038, boot],
  ]);
  const loader = {
    secureDownloadMode, chip,
    ESP_RAM_BLOCK: 0x1800,
    detectChip: vi.fn(() => { void loader.transport.readLoop(); }),
    usesUsbOtg: RealLoader.prototype.usesUsbOtg,
    flashSizeBytes: RealLoader.prototype.flashSizeBytes,
    ESP_READ_REG: 0x0a,
    debug: () => {},
    checkCommand: RealLoader.prototype.checkCommand,
    command: vi.fn(async (_operation, data) => [registers.get(new DataView(data.buffer).getUint32(0, true)), Uint8Array.of(0, 0, 0, 0)]),
    readReg: vi.fn(async (address) => registers.get(address) ?? 0),
    runStub: vi.fn().mockResolvedValue(chip), IS_STUB: true,
    detectFlashSize: vi.fn().mockResolvedValue(size ?? undefined),
    writeFlash: vi.fn(async (options) => {
      options.reportProgress(0, 3, 5);
      await loader.transport.write(Uint8Array.of(0xc0));
    }),
    after: resetError ? vi.fn().mockRejectedValue(resetError) : vi.fn().mockResolvedValue(),
  };
  // Use real Web Streams and the installed Transport; replace hardware protocol only.
  const ESPLoader = vi.fn(function ({ transport }) { loader.transport = transport; return loader; });
  return { port, loader, packets, input, run: (chipFamily, data = Uint8Array.of(0xe9), reportProgress = vi.fn(),
    minFlashBytes = chipFamily === 'ESP8266' ? MiB : 4 * MiB) =>
    flashSerial({ Transport, ESPLoader }, port, { chipFamily, offset: 0, minFlashBytes }, data, reportProgress) };
}

it('writes the original binary without mass erase or settings changes after preflight', async () => {
  const { port, loader, packets, run } = fixture();
  const data = Uint8Array.of(0xff, 0x00, 0xe9);
  const progress = vi.fn();
  await run('ESP32', data, progress);
  expect(loader.command).toHaveBeenCalledWith(0x0a, Uint8Array.of(0x0c, 0xa0, 0xf5, 0x3f), 0, undefined, undefined);
  expect(loader.detectFlashSize).toHaveBeenCalledBefore(loader.writeFlash);
  expect(loader.writeFlash).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    fileArray: [{ address: 0, data }], flashMode: 'keep', flashFreq: 'keep', flashSize: 'keep', eraseAll: false,
  }));
  expect(progress).toHaveBeenCalledWith(60);
  expect(packets).toEqual([[0xc0, 0xdb, 0xdc, 0xc0]]);
  expect(loader.after).toHaveBeenCalledAfter(loader.writeFlash);
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});

it('detects an ESP8266 JEDEC ID using its combined SPI length register', async () => {
  const { loader, port, run } = fixture({ family: 'ESP8266' });
  const chip = new ESP8266ROM();
  const libraryLoader = new RealLoader({ transport: new Transport(port), baudrate: 115200 });
  const usr1 = chip.SPI_REG_BASE + chip.SPI_USR1_OFFS;
  const w0 = chip.SPI_REG_BASE + chip.SPI_W0_OFFS;
  const registers = new Map();
  Object.assign(loader, {
    chip,
    DETECTED_FLASH_SIZES: libraryLoader.DETECTED_FLASH_SIZES,
    detectFlashSize: libraryLoader.detectFlashSize,
    readFlashId: libraryLoader.readFlashId,
    runSpiflashCommand: libraryLoader.runSpiflashCommand,
    info: () => {},
    writeReg: vi.fn(async (address, value) => registers.set(address, value)),
    readReg: async (address) => {
      if (address === w0 && registers.get(usr1) === (23 << 8)) return 0x1640ef;
      if (address === chip.SPI_REG_BASE) return 0; // SPI command complete.
      return registers.get(address) ?? 0;
    },
  });
  await expect(run('ESP8266')).resolves.toBeUndefined();
  expect(loader.writeReg).toHaveBeenCalledWith(usr1, 23 << 8);
  expect(loader.writeFlash).toHaveBeenCalledOnce();
});

it('rejects a 2 MiB ESP8266 for a 4 MiB layout even when the binary fits', async () => {
  const { port, loader, run } = fixture({ family: 'ESP8266', size: '2MB' });
  await expect(run('ESP8266', Uint8Array.of(0xe9), vi.fn(), 4 * MiB)).rejects.toMatchObject({ code: 'flashCapacitySmall' });
  expect(loader.writeFlash).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledOnce();
});

it('allows a 4 MiB ESP8266 layout on a device with 4 MiB of flash', async () => {
  const { loader, run } = fixture({ family: 'ESP8266', size: '4MB' });
  await run('ESP8266', Uint8Array.of(0xe9), vi.fn(), 4 * MiB);
  expect(loader.writeFlash).toHaveBeenCalledOnce();
});

it.each(['2MB', '4MB'])('allows a 2 MiB ESP8266 layout on a device with %s flash', async (size) => {
  const { loader, run } = fixture({ family: 'ESP8266', size });
  await run('ESP8266', Uint8Array.of(0xe9), vi.fn(), 2 * MiB);
  expect(loader.writeFlash).toHaveBeenCalledOnce();
});

it('rejects a 1 MiB ESP8266 for a 2 MiB layout even when the binary fits', async () => {
  const { port, loader, run } = fixture({ family: 'ESP8266', size: '1MB' });
  await expect(run('ESP8266', Uint8Array.of(0xe9), vi.fn(), 2 * MiB)).rejects.toMatchObject({ code: 'flashCapacitySmall' });
  expect(loader.writeFlash).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledOnce();
});

it('allows an ESP32-S2 over USB-OTG, caps ESP_RAM_BLOCK before stub upload, and requests manual reset', async () => {
  let ramBlockAtStubUpload;
  const { port, loader, run } = fixture({ family: 'ESP32-S2', usbOtg: true, crypt: 0b011 << 18 });
  loader.runStub.mockImplementationOnce(async () => {
    ramBlockAtStubUpload = loader.ESP_RAM_BLOCK;
    return loader.chip;
  });
  await expect(run('ESP32-S2')).rejects.toMatchObject({ code: 'flashResetFailed' });
  expect(ramBlockAtStubUpload).toBe(0x800);
  expect(loader.writeFlash).toHaveBeenCalledOnce();
  expect(loader.after).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});

it('allows an ESP32-S2 over a UART bridge and performs hard reset', async () => {
  const { port, loader, run } = fixture({ family: 'ESP32-S2', usbOtg: false });
  await run('ESP32-S2');
  expect(loader.ESP_RAM_BLOCK).toBe(0x1800);
  expect(loader.writeFlash).toHaveBeenCalledOnce();
  expect(loader.after).toHaveBeenCalledAfter(loader.writeFlash);
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});

it.each([
  ['another chip family', { family: 'ESP32-C3' }, 'ESP32', 1, 'flashMismatch'],
  ['an ESP32-S2 for a classic ESP32 image', { family: 'ESP32-S2' }, 'ESP32', 1, 'flashMismatch'],
  ['a classic ESP32 for an ESP32-S2 image', { family: 'ESP32' }, 'ESP32-S2', 1, 'flashMismatch'],
  ['an unknown chip', { family: null }, 'ESP32', 1, 'flashMismatch'],
  ['a single-core classic ESP32', { singleCore: true }, 'ESP32', 1, 'flashMismatch'],
  ['an ESP32 with unknown capacity', { size: null }, 'ESP32', 1, 'flashCapacityUnknown'],
  ['an ESP32-S2 with unknown capacity', { family: 'ESP32-S2', size: null }, 'ESP32-S2', 1, 'flashCapacityUnknown'],
  ['a too-small ESP32', { size: '2MB' }, 'ESP32', 1, 'flashCapacitySmall'],
  ['a too-small ESP32-S2', { family: 'ESP32-S2', size: '2MB' }, 'ESP32-S2', 1, 'flashCapacitySmall'],
  ['a too-small ESP8266', { family: 'ESP8266', size: '512KB' }, 'ESP8266', 1, 'flashCapacitySmall'],
  ['an image larger than the chip', { family: 'ESP8266', size: '1MB' }, 'ESP8266', MiB + 1, 'flashCapacitySmall'],
  ['secure download mode', { secureDownloadMode: true }, 'ESP32', 1, 'flashProtected'],
  ['ESP32-S2 secure download mode', { family: 'ESP32-S2', secureDownloadMode: true }, 'ESP32-S2', 1, 'flashProtected'],
  ['Secure Boot v1', { boot: 1 << 4 }, 'ESP32', 1, 'flashProtected'],
  ['Secure Boot v2', { boot: 1 << 5 }, 'ESP32', 1, 'flashProtected'],
  ['ESP32-S2 Secure Boot', { family: 'ESP32-S2', boot: 1 << 20 }, 'ESP32-S2', 1, 'flashProtected'],
  ['flash encryption', { crypt: 0b1011 << 20 }, 'ESP32', 1, 'flashProtected'],
  ['ESP32-S2 flash encryption (1 bit)', { family: 'ESP32-S2', crypt: 0b001 << 18 }, 'ESP32-S2', 1, 'flashProtected'],
  ['ESP32-S2 flash encryption (3 bits)', { family: 'ESP32-S2', crypt: 0b111 << 18 }, 'ESP32-S2', 1, 'flashProtected'],
])('refuses %s and closes without a write', async (_label, options, family, length, code) => {
  const { loader, port, run } = fixture(options);
  await expect(run(family, new Uint8Array(length))).rejects.toMatchObject({ code });
  expect(loader.writeFlash).not.toHaveBeenCalled();
  expect(loader.after).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});

it('releases the real serial writer lock and closes the port after a transport write failure', async () => {
  const error = new Error('Unplugged device');
  const { port, loader, run } = fixture({ writeError: error });
  await expect(run('ESP32')).rejects.toBe(error);
  expect(loader.after).not.toHaveBeenCalled();
  expect(port.readable.locked).toBe(false);
  expect(port.writable.locked).toBe(false);
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});

it('does not trust an eFuse register value returned with failed ROM command status', async () => {
  const { port, loader, run } = fixture();
  loader.command.mockResolvedValue([0, Uint8Array.of(1, 5, 0, 0)]);
  await expect(run('ESP32')).rejects.toThrow();
  expect(loader.writeFlash).not.toHaveBeenCalled();
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});

it('attempts to close when the browser drops the serial streams mid-write', async () => {
  const { port, loader, input, run } = fixture();
  const readable = port.readable;
  const error = new Error('Unplugged device');
  loader.writeFlash.mockImplementationOnce(async () => {
    input.error(error);
    port.readable = port.writable = null;
    throw error;
  });
  port.close.mockImplementation(async () => { expect(readable.locked).toBe(false); });
  await expect(run('ESP32')).rejects.toBe(error);
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});

it('reports a reset failure separately from the completed write', async () => {
  const { port, loader, run } = fixture({ resetError: new Error('Reset failed') });
  await expect(run('ESP32')).rejects.toMatchObject({ code: 'flashResetFailed' });
  expect(loader.writeFlash).toHaveBeenCalledOnce();
  expect(port.close).toHaveBeenCalledExactlyOnceWith();
});
