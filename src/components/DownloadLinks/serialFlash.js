const MiB = 1024 * 1024;
const supportedCapacities = new Map([
  ['ESP8266', [MiB, 2 * MiB, 4 * MiB]],
  ['ESP32', [4 * MiB]],
  ['ESP32-S2', [4 * MiB]],
]);

export function hasSupportedFlashLayout(image) {
  return image?.offset === 0 && supportedCapacities.get(image.chipFamily)?.includes(image.minFlashBytes) === true;
}

function flashError(code, cause) {
  return Object.assign(new Error(code, { cause }), { code });
}

function createReadReg(loader) {
  // Unlike readReg(), checkCommand() rejects failed and truncated ROM status replies.
  return (address) => {
    const request = new Uint8Array(4);
    new DataView(request.buffer).setUint32(0, address, true);
    return loader.checkCommand('read ESP32 eFuse', loader.ESP_READ_REG, request);
  };
}

function hasOddParity(bits) {
  return bits.toString(2).replaceAll('0', '').length % 2 !== 0;
}

async function checkClassicEsp32(loader) {
  const readReg = createReadReg(loader);
  // esptool-js ESP32ROM derives these features from CHIP_VER_DIS_APP_CPU.
  const features = (await loader.chip.getChipFeatures({ readReg, debug: (message) => loader.debug(message) }))
    .map((feature) => feature.trim());
  if (!features.includes('Dual Core') || features.includes('Single Core')) throw flashError('flashMismatch');

  // Espressif esptool v4.11.0, targets/esp32.py: BLK0_RDATA0 FLASH_CRYPT_CNT
  // (bits 26:20, odd parity means enabled), and BLK0_RDATA6 ABS_DONE_0/1.
  // Refuse either Secure Boot bit, even on revisions where one may be reserved.
  const crypt = await readReg(0x3ff5a000);
  const boot = await readReg(0x3ff5a018);
  if (!Number.isInteger(crypt) || !Number.isInteger(boot)) throw flashError('flashProtected');
  if (hasOddParity((crypt >>> 20) & 0x7f) || (boot & (0b11 << 4))) throw flashError('flashProtected');
}

async function checkEsp32S2(loader) {
  const readReg = createReadReg(loader);
  // Espressif ESP32-S2 TRM / esptool targets/esp32s2.py:
  // EFUSE_RD_REPEAT_DATA1_REG (0x3f41a034) SPI_BOOT_CRYPT_CNT (bits 20:18, odd parity means enabled),
  // EFUSE_RD_REPEAT_DATA2_REG (0x3f41a038) SECURE_BOOT_EN (bit 20).
  const crypt = await readReg(0x3f41a034);
  const boot = await readReg(0x3f41a038);
  if (!Number.isInteger(crypt) || !Number.isInteger(boot)) throw flashError('flashProtected');
  if (hasOddParity((crypt >>> 18) & 0x7) || (boot & (1 << 20))) throw flashError('flashProtected');
}

export async function flashSerial(esptool, port, image, data, reportProgress) {
  const { chipFamily, offset, minFlashBytes } = image;
  const { ESPLoader, Transport } = esptool;
  // Transport.write() in 0.7.1 does not unlock the writer if write() rejects;
  // disconnect() would then wait indefinitely. Keep its SLIP encoding.
  class SerialTransport extends Transport {
    async write(data) {
      const stream = this.device.writable;
      if (!stream) throw new Error('Serial port disconnected');
      const writer = stream.getWriter();
      try {
        await writer.write(this.slipWriter(data));
      } finally {
        writer.releaseLock();
      }
    }
  }

  const transport = new SerialTransport(port);
  let failure;
  try {
    const loader = new ESPLoader({ transport, baudrate: 115200 });
    try {
      await loader.detectChip();
    } catch (error) {
      if (error.name === 'UnexpectedChipIdError' || error.name === 'UnexpectedChipMagicError') {
        throw flashError('flashMismatch', error);
      }
      throw error;
    }
    if (!hasSupportedFlashLayout(image) || loader.chip?.CHIP_NAME !== chipFamily) throw flashError('flashMismatch');
    if (loader.secureDownloadMode) throw flashError('flashProtected');
    if (chipFamily === 'ESP32') await checkClassicEsp32(loader);
    if (chipFamily === 'ESP32-S2') await checkEsp32S2(loader);

    const usingUsbOtg = chipFamily === 'ESP32-S2' && typeof loader.usesUsbOtg === 'function'
      ? await loader.usesUsbOtg() : false;

    // Apply target post-connect settings (e.g. ESP32-S2 USB-OTG RAM block cap)
    // before uploading the RAM stub, matching ESPLoader.main().
    if (typeof loader.chip?.postConnect === 'function') await loader.chip.postConnect(loader);

    // Only upload the RAM stub once the target has passed the chip checks.
    await loader.runStub();
    if (!loader.IS_STUB) throw new Error('Serial flasher stub did not start');
    // esptool-js 0.7.1 sets these absent ESP8266 registers to 0, but its
    // SPI command code expects null to use the combined SPI_USR1 register.
    if (chipFamily === 'ESP8266' && loader.chip.SPI_MOSI_DLEN_OFFS === 0 && loader.chip.SPI_MISO_DLEN_OFFS === 0) {
      loader.chip.SPI_MOSI_DLEN_OFFS = null;
      loader.chip.SPI_MISO_DLEN_OFFS = null;
    }
    const size = await loader.detectFlashSize();
    const knownSize = /^(256KB|512KB|(?:1|2|4|8|16|32|64|128|256)MB)$/.test(size);
    if (!knownSize) throw flashError('flashCapacityUnknown');
    const capacity = loader.flashSizeBytes(size);
    if (capacity < Math.max(minFlashBytes, offset + data.length)) throw flashError('flashCapacitySmall');

    reportProgress(0);
    await loader.writeFlash({
      fileArray: [{ address: offset, data }],
      flashSize: 'keep', flashMode: 'keep', flashFreq: 'keep', eraseAll: false, compress: true,
      reportProgress: (_file, written, total) => reportProgress(Math.floor(100 * written / total)),
    });
    if (usingUsbOtg) {
      // ESP32-S2 native USB-OTG cannot exit GPIO0 download mode via RTS.
      throw flashError('flashResetFailed');
    }
    try {
      await loader.after('hard_reset');
    } catch (error) {
      throw flashError('flashResetFailed', error);
    }
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      // Still attempt close if Web Serial lost its streams after an unplug.
      await transport.disconnect();
    } catch (error) {
      if (!failure) throw error;
    }
  }
}
