const { createHash } = require('node:crypto');
const { constants, promises: fs } = require('node:fs');
const path = require('node:path');
const debug = require('debug')('compile');

const MAX_FLASH_IMAGE_BYTES = 4 * 1024 * 1024;
const environments = new Map([
  ['tasmota', { chipFamily: 'ESP8266', filename: 'tasmota.bin', minFlashBytes: 1024 * 1024, flashSizeNibble: 2 }],
  // Upstream esp8266_2M1M uses eagle.flash.2m1m.ld. ESP8266 encodes 2 MiB as 0x3.
  ['tasmota2M', { chipFamily: 'ESP8266', filename: 'tasmota2M.bin', minFlashBytes: 2 * 1024 * 1024, flashSizeNibble: 3 }],
  // Upstream esp8266_4M2M uses eagle.flash.4m2m.ld. ESP8266 encodes 4 MiB as 0x4.
  ['tasmota4M', { chipFamily: 'ESP8266', filename: 'tasmota4M.bin', minFlashBytes: 4 * 1024 * 1024, flashSizeNibble: 4 }],
  ['tasmota32', { chipFamily: 'ESP32', chipId: 0, filename: 'tasmota32.factory.bin', minFlashBytes: 4 * 1024 * 1024 }],
  ['tasmota32-webcam', { chipFamily: 'ESP32', chipId: 0, filename: 'tasmota32-webcam.factory.bin', minFlashBytes: 4 * 1024 * 1024 }],
  ['tasmota32s2', { chipFamily: 'ESP32-S2', chipId: 2, filename: 'tasmota32s2.factory.bin', minFlashBytes: 4 * 1024 * 1024 }],
]);

// Both formats use an E9 header, little-endian segment lengths, and the XOR
// checksum in the last byte of a padded 16-byte block. ESP32-family images add
// a chip ID (0 for classic ESP32, 2 for ESP32-S2) and an optional 32-byte SHA-256 trailer.
function parseImage(bytes, start, limit, chipId) {
  const esp32 = chipId !== undefined;
  limit = Math.min(limit, bytes.length);
  let pos = start + (esp32 ? 24 : 8);
  if (pos > limit || bytes[start] !== 0xe9) return;
  if (esp32 && (bytes.readUInt16LE(start + 12) !== chipId || bytes[start + 23] > 1)) return;
  const segments = bytes[start + 1];
  if (segments < 1 || segments > 16) return;
  let checksum = 0xef;
  let hasEsp8266Irom = false;
  for (let i = 0; i < segments; i++) {
    if (pos + 8 > limit) return;
    const addr = bytes.readUInt32LE(pos);
    const size = bytes.readUInt32LE(pos + 4);
    pos += 8;
    if (size > limit - pos) return;
    if (size && addr >= 0x40200000 && addr < 0x40300000) hasEsp8266Irom = true;
    const end = pos + size;
    for (; pos < end; pos++) checksum ^= bytes[pos];
  }
  const checksumPos = pos | 15;
  const checksumEnd = checksumPos + 1;
  if (checksumEnd > limit || bytes[checksumPos] !== checksum) return;
  if (esp32 && bytes[start + 23] === 1) {
    const digestEnd = checksumEnd + 32;
    if (digestEnd > limit) return;
    const digest = createHash('sha256').update(bytes.subarray(start, checksumEnd)).digest();
    if (!digest.equals(bytes.subarray(checksumEnd, digestEnd))) return;
  }
  return { hasEsp8266Irom };
}

function hasValidEbootCrc(bytes) {
  const lengthOffset = 0xff8;
  const crcOffset = 0xffc;
  const metadataEnd = 0x1000;
  if (bytes.readUInt32LE(lengthOffset) !== bytes.length) return false;

  // Arduino ESP8266 elf2bin.py: MSB-first CRC-32, all-ones seed, no final XOR.
  // Treat both metadata words as zero without modifying the captured buffer.
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    if (i < lengthOffset || i >= metadataEnd) crc ^= bytes[i] << 24;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc << 1) ^ ((crc & 0x80000000) ? 0x04c11db7 : 0);
    }
  }
  return (crc >>> 0) === bytes.readUInt32LE(crcOffset);
}

function isEsp8266Image(bytes, flashSizeNibble) {
  // Arduino ESP8266/Tasmota boots eboot at zero, then looks for the app at 4 KiB.
  const appOffset = 0x1000;
  // The byte at +3 packs flash size in the high nibble and frequency below it.
  return bytes.length >= appOffset + 8 &&
    (bytes[3] >>> 4) === flashSizeNibble && (bytes[appOffset + 3] >>> 4) === flashSizeNibble &&
    parseImage(bytes, 0, appOffset) &&
    parseImage(bytes, appOffset, bytes.length)?.hasEsp8266Irom &&
    hasValidEbootCrc(bytes);
}

function parseEsp32Partitions(bytes, start) {
  // ESP-IDF reserves the last 1 KiB of the 4 KiB sector for signing. The
  // Tasmota v16 table must end with an MD5 record and an erased end marker.
  const recordSize = 32;
  const tableEnd = start + 0xc00;
  const sectorEnd = start + 0x1000;
  if (tableEnd > bytes.length) return;
  const partitions = [];
  let pos = start;
  for (; pos + recordSize * 2 <= tableEnd; pos += recordSize) {
    if (bytes.readUInt16LE(pos) !== 0x50aa) break;
    const offset = bytes.readUInt32LE(pos + 4);
    const length = bytes.readUInt32LE(pos + 8);
    const end = offset + length;
    if (!length || offset < sectorEnd || end > MAX_FLASH_IMAGE_BYTES ||
        partitions.some(partition => offset < partition.end && end > partition.offset)) return;
    partitions.push({ type: bytes[pos + 2], subtype: bytes[pos + 3], offset, end });
  }
  if (pos + recordSize * 2 > tableEnd || bytes.readUInt16LE(pos) !== 0xebeb ||
      !bytes.subarray(pos + 2, pos + 16).every(byte => byte === 0xff) ||
      !bytes.subarray(pos + recordSize, tableEnd).every(byte => byte === 0xff)) return;
  const digest = createHash('md5').update(bytes.subarray(start, pos)).digest();
  if (digest.equals(bytes.subarray(pos + 16, pos + recordSize))) return partitions;
}

function isEsp32FactoryImage(bytes, chipId) {
  // Tasmota ESP32 and ESP32-S2 offset-zero merges pad up to the bootloader at
  // 0x1000, then include the partition table, safeboot, and ota_0 (the build).
  const bootloaderOffset = 0x1000;
  const partitionOffset = 0x8000;
  const safebootOffset = 0x10000;
  const appOffset = 0xe0000;
  if (!parseImage(bytes, bootloaderOffset, partitionOffset, chipId) || bytes.length <= appOffset ||
      !bytes.subarray(0, bootloaderOffset).every(byte => byte === 0xff)) return false;
  const partitions = parseEsp32Partitions(bytes, partitionOffset);
  const safeboot = partitions?.find(({ type, subtype, offset }) => type === 0 && subtype === 0 && offset === safebootOffset);
  const app = partitions?.find(({ type, subtype, offset }) => type === 0 && subtype === 0x10 && offset === appOffset);
  return safeboot && app && parseImage(bytes, safeboot.offset, safeboot.end, chipId) &&
    parseImage(bytes, app.offset, app.end, chipId);
}

async function isAbsent(file) {
  try {
    await fs.lstat(file);
    return false;
  } catch (error) {
    if (error.code !== 'ENOENT') debug('Cannot establish flash image freshness: %s', error.code);
    return error.code === 'ENOENT';
  }
}

async function prepareFlashImage(repo, environment) {
  const artifact = environments.get(environment);
  if (!artifact) return;
  const relative = path.join('build_output', 'firmware', artifact.filename);
  const file = path.join(repo, relative);
  const intermediateDir = path.join(repo, '.pio', 'build', environment);
  const previousOutputs = [file, path.join(intermediateDir, 'firmware.bin')];
  // Tasmota's merge action can fail without failing PlatformIO. A later copy
  // must not be allowed to pick up a factory image from an earlier invocation.
  if (artifact.chipId !== undefined) previousOutputs.push(path.join(intermediateDir, 'firmware.factory.bin'));
  if (!(await Promise.all(previousOutputs.map(isAbsent))).every(Boolean)) return;
  return { repo, relative, file, artifact };
}

async function captureFlashImage({ repo, relative, file, artifact: { chipFamily, chipId, minFlashBytes, flashSizeNibble } }) {
  try {
    const canonicalFile = path.join(await fs.realpath(repo), relative);
    if (await fs.realpath(file) !== canonicalFile || !(await fs.lstat(file)).isFile()) return;
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const before = await handle.stat();
      const { size, mtimeMs } = before;
      if (!before.isFile() || !size || size > MAX_FLASH_IMAGE_BYTES) return;
      const bytes = Buffer.allocUnsafe(size);
      let offset = 0;
      while (offset < size) {
        const { bytesRead } = await handle.read(bytes, offset, size - offset, offset);
        if (!bytesRead) return;
        offset += bytesRead;
      }
      const after = await handle.stat();
      if (after.size !== size || after.mtimeMs !== mtimeMs) return;
      const valid = chipFamily === 'ESP8266'
        ? isEsp8266Image(bytes, flashSizeNibble)
        : isEsp32FactoryImage(bytes, chipId);
      if (valid) return { chipFamily, minFlashBytes, bytes };
    } finally {
      await handle.close();
    }
  } catch (error) {
    debug('Cannot capture flash image: %s', error.code);
  }
}

function isSupportedFlashTarget(chipFamily, minFlashBytes) {
  return [...environments.values()].some(artifact =>
    artifact.chipFamily === chipFamily && artifact.minFlashBytes === minFlashBytes);
}

module.exports = { prepareFlashImage, captureFlashImage, isSupportedFlashTarget, MAX_FLASH_IMAGE_BYTES };
