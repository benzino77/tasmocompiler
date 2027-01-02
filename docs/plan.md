# Node.js modernization plan

Updated on 2026-11-28.

## Scope

Establish a tested Node.js 22 baseline, refresh dependencies and frontend
libraries, replace legacy build/test tooling and styling, and prepare for later
backend and Node.js 24 migrations.

## Completed work

### Stage 1: Node.js 22 baseline

- Used the existing nvm installation and Node.js `22.23.5` for validation.
- Declared the Node.js 22 release line in `package.json`. The existing `.nvmrc`
  already selected `v22`; the Docker base remains `node:22-bookworm-slim`.
- Made the backend Jest environment, test selection and coverage scope explicit.
- Fixed tests that combined `async` with `done`, isolated Git mock state between
  tests, and aligned the manual mock with the production module path.
- Fixed the compilation error test so it actually reaches the failing file
  write; also covered checkout failure without writing files or launching PIO.
- Added Jest DOM setup, invoked the frontend assertion correctly, and supplied
  the component's internationalization provider in its test.
- Added a local smoke command covering the built frontend, HTTP API, Git
  operations, Socket.IO progress, configuration generation, process execution and
  downloads. It uses a private temporary repository and a stand-in `pio` command.
- Updated README installation and local verification instructions.
- Deferred the proposed additional GitHub workflow at the user's request. CI
  checks will be revisited together with repository protection settings.

### Stage 2: Compatible dependency refresh

Updated these resolved direct dependency versions:

| Dependency | Baseline lockfile | Updated version |
| --- | --- | --- |
| `fs-extra` | 11.3.1 | 11.4.1 |
| `semver` | 7.7.2 | 7.8.6 |
| `socket.io` | 4.8.1 | 4.8.4 |
| `socket.io-client` | 4.8.1 | 4.8.4 |
| `@testing-library/jest-dom` | 6.8.0 | 6.9.1 |
| `@testing-library/react` | 16.3.0 | 16.3.3 |
| `nodemon` | 2.0.22 | 3.1.11 |
| `supertest` | 6.3.4 | 7.3.2 |

- Raised manifest minimums to the tested versions, including dependencies whose
  newer versions were already present in the baseline lockfile.
- Refreshed compatible transitive dependencies and kept each manifest change
  paired with its lockfile changes.
- Pinned Nodemon `3.1.11` in both the project and Docker. The newer release
  reviewed during this work pulled in a Minimatch version affected by
  `GHSA-g3hv-75wg-m249`.
- Preserved TypeScript `4.9.5` with an override because an unrestricted refresh
  selected a major outside Create React App's supported peer range.
- Overrode JSONPath's pinned Underscore dependency with the patched `^1.13.8`
  release line.
- Kept React 18, MUI 6, Express 4, Create React App 5, MSW 0.32 and ShellJS 0.8
  on their existing release lines.

### Follow-up: Simple Git 4

- Upgraded `simple-git` from `3.36.0` to `4.1.0` and its argument parser from
  `1.1.1` to `3.0.0`.
- Migrated production code and the manual test mock to the named `simpleGit`
  export, without disabling the library's security checks.
- Strengthened the real-Git smoke check to verify an actual upstream update,
  hard reset of tracked changes, removal of untracked build files, and checkout
  of the selected release commit.
- Updated the README to describe the migration and remaining dependency work.

### Stage 3: Build and test tooling, still on Node 22

- Replaced Create React App with Vite `8.3.8` and React plugin `6.3.0`, retaining
  React 18 and MUI 6. Moved the HTML entry to the project root and renamed JSX
  source files to `.jsx`; the backend remains CommonJS.
- Kept the `build` output directory, public assets, development frontend port
  3000 and backend port 3001. Development proxy routes cover `/api`, `/download`
  and `/socket.io`, including WebSockets.
- Preserved `REACT_APP_*`, `NODE_ENV` and `PUBLIC_URL` client environment handling;
  HTML uses Vite's `%BASE_URL%`. Vite's native `VITE_*` variables also work.
  `API_PROXY_TARGET` can override the development proxy target.
- Declared backend Jest `30.5.2` explicitly, updating removed mock APIs and
  matcher aliases without changing the backend test scope.
- Migrated frontend tests to Vitest `5.1.1` and jsdom `31.0.1`, retaining
  Testing Library and Jest DOM assertions. `npm test` runs once;
  `npm run test:watch` starts interactive testing.
- Migrated MSW to `3.0.7`, using its modern HTTP handlers and native fetch.
- Removed the CRA Babel workaround and obsolete TypeScript/Underscore overrides.
- Raised the Node 22 minimum to `22.22.2` for the selected tooling. Node 24
  adoption remains Stage 6 work.
- Replaced CRA's Browserslist configuration with an explicit build target:
  Chrome/Edge 107, Firefox 104 and Safari 16 or newer.
- Updated Docker build inputs for Vite. Container packaging retains the existing
  approach pending Stage 6; images are not published by this migration.

### Stage 4: Frontend styling and library majors

- Removed `@mui/styles` / JSS and the `withStyles` wrapper. Shared theme-aware
  styles now use supported MUI `sx` callbacks and `Box` for native elements.
- Preserved theme spacing and explicit pixel values for progress offsets and
  donation panel border radius; retained the existing wizard layout.
- Updated input, label and select customization to supported slot APIs,
  preserving password visibility controls, field names and monospace outputs.
- Upgraded React Intl separately from `6.8.9` to `12.2.0` while still on
  React 18 / MUI 6. The existing message catalogs remain unchanged.
- Upgraded React / React DOM from `18.3.1` to `19.3.1` with MUI `7.3.11`
  first, then MUI Material / Icons to `9.5.0`. No temporary peer overrides
  or forced dependency resolution were used.
- Kept Emotion `11.14.0` / `11.14.1`, Node 22 and the backend release lines.
- Added frontend workflow tests covering language switching, WiFi form state,
  board and feature selection, compile payloads, progress, success/failure,
  downloads and navigation back from compilation.
- Raised the build browser targets to the MUI 9 baseline: Chrome 117, Edge 121,
  Firefox 121 and Safari 17 or newer. Updated README and Docker dependencies.

### Stage 5: Remaining backend major upgrades

- Upgraded Express from `4.22.3` to `5.3.0`, retaining CommonJS and Node 22.
  Replaced the direct `body-parser` dependency with `express.json()` and stopped
  request dispatch after parser errors while preserving the API's JSON envelope.
- Upgraded ShellJS from `0.8.5` to `0.10.0` without changing the fixed `pio run`
  command. Compilation completion now waits for drained stdout/stderr (`close`)
  and handles process errors with a single completion notification.
- Removed unused direct `ini` instead of migrating an API the application does
  not use. Reviewed other backend direct dependencies and kept their existing
  versions; no unrelated major upgrades or dependency overrides were needed.
- Added HTTP and compilation-process regression coverage, plus real-command smoke
  checks for both output streams, stream tails, nonzero exit, working-directory
  paths containing spaces and checkout failure without launching PlatformIO.
- Fixed a pre-existing download path escape confirmed using a harmless fixture:
  download routes reject decoded path separators, NUL and `.`/`..`
  before resolving a filename. Valid firmware/configuration downloads are retained.
- Preserved separately validated Express and ShellJS intermediate snapshots for
  later self-contained commits. Node 24/container packaging and asset compression
  remain separate work.

### Follow-up: Compilation progress delivery

- Replaced chunk-count throttling with a timer-driven in-memory job log and
  bounded Socket.IO packets, with one packet awaiting acknowledgement at a time.
- Bound compilation ownership to the initiating tab, retained active sessions
  across reload/reconnect and rejected competing compilations with HTTP 409.
- Batched GUI updates and session checkpoints; retained the complete small log.
  Added an explicit 2 MiB safety limit with cancellation on overflow.
- Removed completed server-side logs after final acknowledgement. A missing
  connection or acknowledgement gets a 15-second grace period before cancellation
  or removal of an orphaned result; a connected stalled client receives an expiry
  notification after process cleanup.
- Replaced the compilation runner's ShellJS invocation with native streaming
  `spawn`, preserving UTF-8 and stream tails without global working-directory
  changes. Cancellation stops the POSIX process group with TERM/KILL escalation
  and keeps the job locked through cleanup. Windows task-tree handling is present
  but has not been exercised.
- Validated on Node 22.23.5: 37 frontend tests, 86 backend tests, production build
  and integration smoke passed. Coverage includes a 300 KiB burst over real
  Socket.IO connections, second-tab ownership, HTTP 409, reconnect and a real
  Linux process group with a SIGTERM-resistant descendant. The smoke uses a
  stand-in PlatformIO executable; real firmware compilation was not repeated.
- The existing Vite bundle-size warning remains. No dependency versions changed.

### Follow-up: Browser USB flashing

- Successful supported builds retain an owner-bound serial image independently
  of the log acknowledgement. The browser checks the detected chip and flash
  capacity before writing. Manual downloads remain available.
- Built real Tasmota images for `tasmota`, `tasmota2M`, `tasmota4M`,
  `tasmota32`, `tasmota32-webcam`, and `tasmota32s2` and checked the serial
  image layouts and snapshot bytes. The ESP8266 validator also rejects
  mismatched image lengths and CRCs, and the ESP32-family validator checks the
  expected chip ID in the bootloader, safeboot, and app headers.
- Browser writes and subsequent boot were confirmed on an ESP8266 with 4 MiB
  (`tasmota`, `tasmota2M`, and `tasmota4M`), a classic dual-core ESP32
  (`tasmota32`), an ESP32-CAM (`ESP32-D0WDQ6 v1.0`, `tasmota32-webcam`,
  4096 KB flash, 4096 KB PSRAM, 2880 KB `app0`, 832 KB `safeboot`, 320 KB `fs`,
  booted over Wi-Fi after removing the GPIO0-GND jumper and resetting on
  external 5V power), and an ESP32-S2 mini (`ESP32-S2R2 v1.0`, `tasmota32s2`,
  4096 KB flash, 2880 KB `app0`, 832 KB `safeboot`, 320 KB `fs`, booted over
  Wi-Fi after manual reset from native USB-OTG download mode). Because native
  USB-OTG on ESP32-S2 cannot exit GPIO0 download mode via RTS, the flasher now
  prompts for a manual reset after writing over USB-OTG while retaining
  automatic hard reset over UART bridges. The `tasmota2M` test reported 4096 KB
  physical flash, 2048 KB program flash, and a 1000 KB filesystem. Acceptance of
  a detected 2 MiB device and rejection of a detected 1 MiB device are covered
  by automated tests; the browser write was not repeated on physical 2 MiB
  hardware.
- With Web Serial disabled in desktop Firefox, the flash action was hidden.
  On Node 22.23.5, 83 frontend tests, 148 backend tests, the production build,
  and the simulated PlatformIO smoke test passed.

### Follow-up: Multi-stage Docker packaging

- Separated the 8 backend runtime packages (`debug`, `express`,
  `express-rate-limit`, `fs-extra`, `lodash`, `semver`, `simple-git`,
  `socket.io`) from the 10 browser-only packages bundled by Vite, moving the
  latter to `devDependencies` in `package.json` and regenerating
  `package-lock.json` on Node 22.23.5 with no version or integrity changes.
- Replaced the single-stage `Dockerfile` and post-build `npm uninstall` with a
  3-stage build (`frontend-build` on `$BUILDPLATFORM`, `backend-deps` running
  `npm ci --omit=dev`, and `runtime` on `node:22-bookworm-slim`).
- Installed only `ca-certificates`, `git`, `python3` and `python3-venv` with
  `--no-install-recommends`, installed `uv` and `pioarduino` with
  `--no-cache-dir`, removed global `nodemon`, set `NODE_ENV=production`, and
  tightened `.dockerignore` to exclude docs, scripts, tests, mocks and tooling.
- Added guarded `SIGTERM`/`SIGINT` graceful shutdown handlers to `server/app.js`
  because `node server/app.js` now runs as PID 1.
- Reduced the AMD64 image size from `1.08GB` (`tasmocompiler:14.1.0`) to
  `464MB` (`tasmocompiler:multistage-test`, ~57% smaller). `node_modules`
  dropped from `218M` to `20M` on disk (`11.1MB` layer); `/home/node/.cache`
  and `nodemon` are absent; `/tasmocompiler` contains only `build`,
  `node_modules`, `package.json` and `server` without test/mock directories.
- Validated on Node 22.23.5: clean offline `npm ci`, 83 frontend tests, 149
  backend tests, production build, smoke test, and `npm audit` /
  `npm audit --omit=dev` (0 vulnerabilities).
- Validated the AMD64 `tasmocompiler:multistage-test` image end-to-end: static
  frontend and asset MIME types, API version, `repoavailability`,
  `tasmota-minimal.bin.gz`, path-traversal rejection, HTTPS `git clone` of
  Tasmota `development`, real ESP8266 (`tasmota`, 130.6s) compilation with all
  four downloads and flash image, and real ESP32 (`tasmota32`, 329.5s)
  compilation with `tasmota32.factory.bin` and flash image. Graceful `SIGTERM`
  shutdown completed in `410ms` with exit code `0`.
- Note: ARM64 and ARMv7 multi-stage images were subsequently built and
  verified under QEMU after installing `qemu-user-static`:
  - `tasmocompiler:multistage-arm64`: `483MB` (down from `1.05GB`, ~54%
    smaller), built in `272.7s` with `frontend-build` served from cache via
    `--platform=$BUILDPLATFORM`. Verified `aarch64`, `node v22.24.0`, `git
    2.39.5`, `Python 3.11.2`, `PlatformIO Core 6.2.2`, `uv 0.14.0
    (aarch64-unknown-linux-gnu)`, `ca-certificates.crt`, clean `server/` and
    absent `nodemon`/`.cache`, static frontend/assets, API version,
    `repoavailability`, `tasmota-minimal.bin.gz`, traversal rejection (`400`),
    Socket.IO WebSocket and polling upgrade, and graceful `SIGTERM` shutdown in
    `279ms` (`ExitCode=0`).
  - `tasmocompiler:multistage-armv7`: `399MB` (down from `812MB`, ~51%
    smaller), built in `252.6s` with `frontend-build` served from cache.
    Verified `armv7l`, `node v22.24.0`, `git 2.39.5`, `Python 3.11.2`,
    `PlatformIO Core 6.2.2`, `uv 0.14.0 (armv7-unknown-linux-gnueabihf)`,
    `ca-certificates.crt`, clean `server/` and absent `nodemon`/`.cache`,
    static frontend/assets, API version, `repoavailability`,
    `tasmota-minimal.bin.gz`, traversal rejection (`400`), Socket.IO WebSocket
    and polling upgrade, and graceful `SIGTERM` shutdown in `312ms`
    (`ExitCode=0`).
  - Validation limits: native ARM hardware and real firmware compilation on ARM
    were not executed.

## Verification recorded during this work

| Change set | Verification |
| --- | --- |
| Node 22 baseline / compatible refresh | Clean install, 19 frontend tests, 25 backend tests, production build and integration smoke checks passed. |
| Compatible refresh Docker images | AMD64, ARM64 and ARMv7 images built successfully; ARM builds used emulation. |
| Simple Git 4 | Clean install, 25 backend tests, strengthened real-Git smoke check and AMD64 Docker build passed. |
| Stage 3 | Clean install on Node 22.23.5, 19 frontend tests, 25 backend tests, production build, integration smoke checks and AMD64 Docker build passed. Development API/download proxies and Socket.IO polling/WebSocket connections, production/development Chromium rendering, public asset subpath builds and client environment filtering passed independent checks. |
| Stage 4 | Clean install on Node 22.23.5, 24 frontend tests, 25 backend tests, production build, integration smoke checks and peer dependency checks passed. Styling-only desktop/mobile Chromium workflow and measured layout matched Stage 3. React Intl 12 on React 18/MUI 6 and React 19/MUI 7 intermediate snapshots each passed frontend tests, build and integration smoke checks. Final desktop/mobile Chromium wizard checks, translation/keyboard menu checks, AMD64 Docker build and container UI/API/assets checks passed. |
| Stage 4 ARM images | Unmodified Dockerfile built successfully for ARM64 and ARMv7 under QEMU. Both images passed emulated startup, runtime architecture/Node/PlatformIO version checks, API version, HTML, actual JS/CSS and public asset checks. ARMv7 also passed repo availability and WebSocket checks; ARM64 passed an existing minimal firmware download check. |
| Stage 5 | Final clean install on Node 22.23.5, 24 frontend tests, 57 backend tests, build, extended integration smoke and runtime dependency checks passed. The Express intermediate snapshot independently passed clean install, 45 backend tests, build and smoke; the ShellJS snapshot passed clean install, 24 frontend tests, 50 backend tests, build and smoke. The download guard adds seven rejection regressions while retaining valid attachments. The final AMD64 image passed Chromium initial render/API version and asset MIME checks, plus real Tasmota v16.0.0 minimal ESP8266 compilation and all four API downloads. |
| Stage 5 ARM images | Unchanged Dockerfile built successfully for ARM64 and ARMv7 under QEMU. Both passed runtime architecture/Node/PlatformIO checks, HTML and actual JS/CSS, version/repo-availability APIs, public assets, packaged minimal firmware download hash, filename rejection, and Socket.IO polling/WebSockets. Test containers were removed; images remain local. |
| Real firmware checks | Tasmota `v16.0.0` ESP8266 firmware compiled successfully in the baseline, refreshed, Simple Git 4, Stage 3 and Stage 5 AMD64 images; firmware and generated configuration downloads were verified through the API. Stages 3 and 5 verified both `.bin` and `.bin.gz` firmware downloads. |

The recorded npm audit changed from 38 findings before the compatible refresh,
to 32 afterward, to 30 after Simple Git 4, and to 18 after Stage 3. The Stage 3
snapshot contains 18 moderate findings, with zero low, high or critical findings.
Stages 4 and 5 retain the same counts and zero production dependency findings.
All remaining findings are in Jest's development dependency tree (Glob/Minimatch,
`GHSA-3g3m-2fjr-6pw4` and `GHSA-g3hv-75wg-m249`). `npm audit --omit=dev`
reports zero findings. Cross-major transitive overrides were deliberately avoided;
these results describe the supported dependency tree at validation time.
The current single-stage Docker image still contains development dependencies,
so its packaging remains part of Stage 6. Audit results are dated snapshots,
not a guarantee against future advisories.

Validation limits:

- Stage 5 images were built and checked on AMD64, ARM64 and ARMv7. ARM builds
  and startup/resource/API checks used QEMU emulation; native ARM hardware and
  real firmware compilation on ARM were not tested.
- The repeatable local smoke check simulates PlatformIO. Stage 5 separately
  verified real Tasmota `v16.0.0` minimal ESP8266 compilation and firmware/config
  downloads on AMD64. The complete board/configuration matrix and real firmware
  compilation on ARM were not run. Stage 4 did not repeat real compilation.
- Stage 4 browser checks used Chromium desktop and mobile viewports. Stage 5
  checked initial Chromium render and version loading against the final Express 5
  container; frontend code was unchanged. Native mobile devices, Safari and
  Firefox were not exercised.
- The Stage 4 build reports an approximately 704 kB uncompressed JavaScript
  chunk, above Vite's unchanged 500 kB warning threshold. Its approximately
  213 kB gzip figure is a build estimate; Express currently serves assets without
  compression middleware. Actual transfer size depends on deployment/proxy
  compression. Stage 3 reported approximately 651 kB uncompressed.

Production source maps use Vite's default (`build.sourcemap: false`). The old
CRA-specific `GENERATE_SOURCEMAP=false` override is no longer used. Enabling
production source maps has not been validated during this migration.

Current setup and verification commands are maintained in the
[development guide](DEVELOPMENT.md).

Images built locally during this work (not published):

| Image | Platform / purpose |
| --- | --- |
| `tasmocompiler:stage1-node22` | AMD64 baseline |
| `tasmocompiler:stage2-node22` | AMD64 compatible dependency refresh |
| `tasmocompiler:stage2-node22-arm64` | ARM64 compatible dependency refresh |
| `tasmocompiler:stage2-node22-armv7` | ARMv7 compatible dependency refresh |
| `tasmocompiler:simple-git4-node22` | AMD64 refresh including Simple Git 4 |
| `tasmocompiler:stage3-node22` | AMD64 Vite/Vitest/Jest/MSW migration |
| `tasmocompiler:stage4-node22` | AMD64 React/MUI/React Intl and styling migration |
| `tasmocompiler:stage4-node22-arm64` | ARM64 Stage 4 migration; built and smoke-tested under QEMU |
| `tasmocompiler:stage4-node22-armv7` | ARMv7 Stage 4 migration; built and smoke-tested under QEMU |
| `tasmocompiler:stage5-node22` | AMD64 Express/ShellJS migration and download guard; latest test image |
| `tasmocompiler:stage5-node22-arm64` | ARM64 Stage 5 backend migration; built and smoke-tested under QEMU |
| `tasmocompiler:stage5-node22-armv7` | ARMv7 Stage 5 backend migration; built and smoke-tested under QEMU |
| `tasmocompiler:multistage-test` | AMD64 multi-stage Docker build (`464MB`); verified with real ESP8266 and ESP32 builds |
| `tasmocompiler:multistage-arm64` | ARM64 multi-stage Docker build (`483MB`); verified under QEMU |
| `tasmocompiler:multistage-armv7` | ARMv7 multi-stage Docker build (`399MB`); verified under QEMU |

## Future work

### Stage 6: Node.js 24 and container packaging (deferred until April 2027)

Deferred at the user's request until April 2027. Plan the migration early enough
in that month to finish before Node 22 reaches end of life on **30 April 2027**
([Node.js release schedule](https://github.com/nodejs/Release#release-schedule)).
Recheck supported Node releases and architecture availability when resuming;
ARMv7 retention/deprecation remains a Stage 6 decision.

- [ ] Choose and validate a glibc-based stable Debian runtime image.
- [ ] Resolve Node 24 packaging for ARMv7. Official Node 24 images omit ARMv7;
  changing to Debian 13 alone does not provide that missing Node binary.
- [ ] If retaining ARMv7 requires a custom Node build, agree on its maintenance,
  patching and validation approach before adopting it.
- [ ] Avoid Debian Sid; Alpine was set aside because musl compatibility adds
  uncertainty for downloaded firmware toolchains.
- [x] Review a multi-stage Docker build and separation of build/runtime
  dependencies to replace the current post-build npm uninstall approach.
- [ ] Update the Node engine declaration, `.nvmrc`, documentation and Docker
  runtime together; test retained architectures and real firmware workflows.

### Deferred: Frontend delivery performance

Evaluated on 28 November 2026 and deferred for TasmoCompiler's intended local use.
Compression reduced transfer bytes but did not demonstrate a local loading-time
improvement; it added processing and maintenance costs. Retain the existing static
serving, bundle and cache behavior. Revisit if deployment requirements change.

### Deferred: CI and repository protection

- [ ] Agree on workflow structure and required status checks together with the
  repository protection settings. Define the build warning policy explicitly;
  Vite does not fail warnings merely because `CI=true` is set.
- [ ] Add PR/push JavaScript checks at that time, keeping image publishing and
  scheduled/manual firmware checks scoped appropriately.
