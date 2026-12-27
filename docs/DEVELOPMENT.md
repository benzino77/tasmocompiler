# Development

Run these commands from the repository root.

## Setup and local server

Use the Node.js version selected by [`.nvmrc`](../.nvmrc), within the supported
range in [`package.json`](../package.json), and install Git. Python 3 and
PlatformIO are needed for real firmware compilation; the Docker image provides
those tools.

```sh
nvm install
nvm use
npm ci
npm run startdev
```

Open <http://localhost:3000>. Vite serves the frontend on port 3000 and forwards
API, download and Socket.IO requests to the backend on port 3001. See
[`vite.config.mjs`](../vite.config.mjs) for server and environment overrides.
Client environment variables are public; do not put credentials in them.

## Verification

```sh
npm test
npm run testbackend -- --runInBand
npm run build
npm run testsmoke
npm audit
```

Frontend tests use Vitest; `npm run test:watch` enables interactive testing.
Backend tests use Jest. The production build is written to `build`.

The smoke check requires Git and a production build. It uses a temporary Git
repository and a stand-in `pio` command to exercise the API, compilation process,
progress and downloads. It does not compile real firmware; check that separately
with PlatformIO, typically in the Docker image.

## Browser USB flashing

Use separate ESP8266, classic ESP32 (including ESP32-CAM), and ESP32-S2 test boards for hardware
verification. Build real firmware for `tasmota`, `tasmota2M`, `tasmota4M`,
`tasmota32`, `tasmota32-webcam`, and `tasmota32s2`. The ESP8266 layouts require at least 1, 2, and
4 MiB of flash respectively; ESP32 and ESP32-S2 require at least 4 MiB. Serial
flash uses the raw ESP8266 images and the merged ESP32/ESP32-S2 factory images.
ESP32-S2 boards flashed over native USB-OTG require a manual reset to exit
bootloader mode. Use only a suitable low-voltage test setup, never connect a
USB-to-serial adapter to a mains-powered device. Back up settings before testing
on an existing device.

In desktop Chrome or Edge, check a successful installation and reboot into
the expected build. Also check port-picker cancellation, final write confirmation,
chip or capacity mismatch before a write, and disconnect/retry. Flashing does
not perform full-chip erase. Compare the behavior on
`http://localhost:3000`, on a trusted HTTPS LAN URL and on a plain HTTP LAN
URL (manual download only). Automated tests do not exercise a physical port
or certify a firmware image's boot behavior.

## Dependency updates

Keep `package.json` and `package-lock.json` together and run the relevant checks
after each logical update. Keep the Nodemon pin aligned with the Dockerfile.
See the [modernization plan](plan.md) for dependency constraints, recorded audit
findings, verification limits and future work. Use `npm audit` for a current
report; known findings can make it exit nonzero.
