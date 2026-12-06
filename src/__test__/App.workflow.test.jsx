import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { vi } from 'vitest';
import App from '../App';

const socket = vi.hoisted(() => ({ handlers: new Map(), connected: true, id: 'workflow-socket', emit: vi.fn(), off: vi.fn(), disconnect: vi.fn() }));
const { serialPicker, writeFlash, disconnect } = vi.hoisted(() => ({
  serialPicker: vi.fn(), writeFlash: vi.fn(), disconnect: vi.fn(),
}));
vi.mock('socket.io-client', () => ({
  default: () => Object.assign(socket, { on: (event, handler) => socket.handlers.set(event, handler) }),
}));
vi.mock('esptool-js', () => ({
  Transport: class { disconnect = disconnect; },
  ESPLoader: class {
    chip = { CHIP_NAME: 'ESP8266' };
    detectChip() {}
    runStub() { this.IS_STUB = true; }
    detectFlashSize() { return '1MB'; }
    flashSizeBytes() { return 1024 * 1024; }
    writeFlash = writeFlash;
    after() {}
  },
}));

let compilation;
const server = setupServer(
  http.get('/api/v1/tcversion', () => HttpResponse.json({ ok: true, version: '14.0.3' })),
  http.get('/api/v1/repoavailability', () => HttpResponse.json({ ok: true, result: true })),
  http.get('/api/v1/repotags', () => HttpResponse.json({ ok: true, tags: ['development', 'v16.0.0'] })),
  http.post('/api/v1/compile', async ({ request }) => {
    compilation = await request.json();
    return HttpResponse.json({ ok: true });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  socket.connected = true;
  socket.emit.mockClear();
  socket.handlers.clear();
  compilation = undefined;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup(); server.resetHandlers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  delete navigator.serial;
});
afterAll(() => server.close());

async function startWifi() {
  render(<App />);
  const next = await screen.findByRole('button', { name: /^Next$/i });
  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.click(next);
  return screen.findByRole('textbox', { name: 'Wifi SSID' });
}

async function next() {
  fireEvent.click(await screen.findByRole('button', { name: /^Next$/i }));
}

function renderCompileInProgress() {
  sessionStorage.setItem('tasmocompiler.activeCompilation', JSON.stringify({
    jobId: 'flash-job', ownerToken: 'flash-owner', log: '',
    features: { board: { description: 'Generic', chip_type: 'esp8266', platformio_env_name: 'tasmota' } },
    version: { tasmotaVersion: 'v16.0.0' }, configuration: { tags: ['development', 'v16.0.0'] },
  }));
  return render(<App />);
}

function finishFlashJob(overrides = {}) {
  act(() => socket.handlers.get('compile:finished')({
    jobId: 'flash-job', endOffset: 0, ok: true,
    flashImage: { chipFamily: 'ESP8266', offset: 0, minFlashBytes: 1024 * 1024, expiresAt: Date.now() + 60000 }, ...overrides,
  }, vi.fn()));
}

function enableSerial() {
  vi.stubGlobal('isSecureContext', true);
  Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: serialPicker } });
  serialPicker.mockReset().mockResolvedValue({ readable: {} });
  writeFlash.mockReset().mockResolvedValue();
  disconnect.mockReset().mockResolvedValue();
}

it('prepares this job’s exact USB installation and writes only after localized confirmation and port selection', async () => {
  enableSerial();
  const requests = vi.fn();
  const bytes = Uint8Array.of(0xe9, 0x11, 0x22);
  server.use(http.get('/api/v1/compile/:jobId/flash-image', ({ request, params }) => {
    requests(params.jobId, request.headers.get('X-Compile-Owner'), new URL(request.url).search);
    return new HttpResponse(bytes, { headers: { 'Content-Type': 'application/octet-stream' } });
  }));
  renderCompileInProgress();
  finishFlashJob();
  const button = await screen.findByRole('button', { name: 'Flash via USB' });
  const download = screen.getByRole('link', { name: 'firmware.bin' });
  expect(button.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(requests).toHaveBeenCalledExactlyOnceWith('flash-job', 'flash-owner', '');
  expect(sessionStorage.getItem('tasmocompiler.activeCompilation')).toBeNull();
  expect(serialPicker).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(screen.getByRole('dialog', { name: 'Confirm USB installation' })).toBeVisible();
  expect(screen.getByRole('dialog')).toHaveTextContent('Use a USB data cable, close any serial monitor, and follow your board’s instructions for entering bootloader mode.');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Can’t connect?');
  expect(screen.getByText(/Back up.*settings.*rewrites flash sectors/)).toBeVisible();
  expect(screen.getAllByText(/Generic.*tasmota.*v16\.0\.0/).some((el) => el.closest('[role=dialog]'))).toBe(true);
  expect(serialPicker).not.toHaveBeenCalled();
  expect(writeFlash).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Choose USB port and flash' }));
  expect(serialPicker).toHaveBeenCalledExactlyOnceWith();
  expect(await screen.findByText(/Firmware written/)).toBeVisible();
  expect(writeFlash).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fileArray: [{ address: 0, data: bytes }] }));
  expect(disconnect).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: /English/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Polski' }));
  fireEvent.click(screen.getByRole('button', { name: 'Wgraj przez USB' }));
  expect(screen.getByRole('dialog', { name: 'Potwierdź instalację przez USB' })).toBeVisible();
  expect(requests).toHaveBeenCalledTimes(1);
});

it('handles picker cancellation and serial write failure with retry, while guarding active writes', async () => {
  enableSerial();
  serialPicker.mockRejectedValueOnce(new DOMException('No port selected', 'NotFoundError'));
  let rejectWrite;
  const pendingWrite = new Promise((resolve, reject) => { rejectWrite = reject; });
  writeFlash.mockImplementationOnce(({ reportProgress }) => {
    reportProgress(0, 1, 2);
    return pendingWrite;
  });
  server.use(http.get('/api/v1/compile/:jobId/flash-image', () =>
    new HttpResponse(Uint8Array.of(0xe9), { headers: { 'Content-Type': 'application/octet-stream' } })));
  renderCompileInProgress();
  finishFlashJob();
  fireEvent.click(await screen.findByRole('button', { name: 'Flash via USB' }));
  fireEvent.click(screen.getByRole('button', { name: 'Choose USB port and flash' }));
  expect(await screen.findByText('No USB serial port was selected.')).toBeVisible();
  expect(writeFlash).not.toHaveBeenCalled();
  expect(disconnect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(serialPicker).toHaveBeenCalledTimes(2);
  expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  const unload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  expect(unload()).toBe(false);
  rejectWrite(new Error('Unplugged device'));
  expect(await screen.findByText(/Serial flashing failed/)).toBeVisible();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(unload()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(/Firmware written/)).toBeVisible();
  expect(serialPicker).toHaveBeenCalledTimes(3);
});

it.each([
  ['LAN HTTP', false, true, /LAN HTTP.*HTTPS/],
  ['browser without Web Serial', true, false, /does not support Web Serial.*Chrome or Edge/],
])('keeps downloads and explains USB limitations on %s', (_label, secure, serial, hint) => {
  if (serial) enableSerial();
  vi.stubGlobal('isSecureContext', secure);
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  renderCompileInProgress();
  finishFlashJob();
  expect(screen.getByText(hint)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Flash via USB' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'firmware.bin' })).toBeVisible();
  expect(fetchSpy).not.toHaveBeenCalledWith('/api/v1/compile/flash-job/flash-image', expect.anything());
});

it.each([
  ['an expired artifact', { chipFamily: 'ESP8266', offset: 0, minFlashBytes: 1024 * 1024, expiresAt: 0 }, new HttpResponse(null, { status: 404 })],
  ['a missing artifact', undefined, new HttpResponse(null, { status: 404 })],
  ['an unexpected HTML page', undefined, HttpResponse.html('<p>Not a firmware image</p>')],
])('keeps downloads usable when preparation encounters %s', async (_label, flashImage, response) => {
  enableSerial();
  const requests = vi.fn();
  server.use(http.get('/api/v1/compile/:jobId/flash-image', () => { requests(); return response; }));
  renderCompileInProgress();
  finishFlashJob(flashImage ? { flashImage } : {});
  expect(await screen.findByText(/USB firmware image is unavailable/)).toBeVisible();
  expect(requests).toHaveBeenCalledTimes(flashImage ? 0 : 1);
  expect(screen.queryByRole('button', { name: 'Flash via USB' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'firmware.bin' })).toBeVisible();
});

it.each([
  ['metadata is absent', { flashImage: undefined }, true],
  ['minimum capacity is absent', { flashImage: { chipFamily: 'ESP8266', offset: 0, expiresAt: Date.now() + 60000 } }, true],
  ['chip family is unsupported', { flashImage: { chipFamily: 'ESP32-C3', offset: 0, expiresAt: Date.now() + 60000 } }, true],
  ['compilation failed', { ok: false }, false],
])('does not prepare a flash image when %s', (_label, result, downloads) => {
  enableSerial();
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  renderCompileInProgress();
  finishFlashJob(result);
  expect(screen.queryByRole('region', { name: 'USB installation' })).not.toBeInTheDocument();
  expect(Boolean(screen.queryByRole('link', { name: 'firmware.bin' }))).toBe(downloads);
  expect(fetchSpy).not.toHaveBeenCalledWith('/api/v1/compile/flash-job/flash-image', expect.anything());
});

it('aborts an unfinished flash fetch when a new compilation replaces the result', async () => {
  enableSerial();
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  let releaseFirst;
  const pendingResponse = new Promise((resolve) => { releaseFirst = resolve; });
  server.use(http.get('/api/v1/compile/:jobId/flash-image', async ({ params }) => {
    if (params.jobId === 'flash-job') await pendingResponse;
    return new HttpResponse(Uint8Array.of(0xe9), { headers: { 'Content-Type': 'application/octet-stream' } });
  }));
  try {
    renderCompileInProgress();
    finishFlashJob();
    const firstFetch = fetchSpy.mock.calls.find(([url]) => url === '/api/v1/compile/flash-job/flash-image');
    expect(firstFetch?.[1].signal.aborted).toBe(false);
    expect(screen.getByRole('status')).toHaveTextContent('Preparing the USB firmware image');
    fireEvent.click(screen.getByRole('button', { name: 'Compile' }));
    expect(firstFetch[1].signal.aborted).toBe(true);
    expect(screen.queryByRole('region', { name: 'USB installation' })).not.toBeInTheDocument();
    await waitFor(() => expect(compilation?.jobId).toBeTruthy());
    finishFlashJob({ jobId: compilation.jobId });
    expect(await screen.findByRole('button', { name: 'Flash via USB' })).toBeEnabled();
    expect(fetchSpy).toHaveBeenCalledWith(`/api/v1/compile/${compilation.jobId}/flash-image`, expect.objectContaining({
      headers: { 'X-Compile-Owner': compilation.ownerToken },
    }));
    expect(serialPicker).not.toHaveBeenCalled();
  } finally {
    releaseFirst();
  }
});

it('explains how to troubleshoot USB connection and bootloader mode', async () => {
  enableSerial();
  server.use(http.get('/api/v1/compile/:jobId/flash-image', () =>
    new HttpResponse(Uint8Array.of(0xe9), { headers: { 'Content-Type': 'application/octet-stream' } })));
  renderCompileInProgress();
  finishFlashJob();
  expect(await screen.findByRole('button', { name: 'Flash via USB' })).toBeEnabled();
  expect(screen.getByText(/USB data cable.*serial monitor.*bootloader mode/)).toBeVisible();
});

it('switches interface language through the language menu and updates translated controls', async () => {
  render(<App />);
  await screen.findByText('TasmoCompiler v14.0.3');
  fireEvent.click(screen.getByRole('button', { name: /English/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Polski' }));
  expect(await screen.findByText('Konfiguracja WiFi')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Polski/ })).toBeInTheDocument();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

it('retains WiFi values across back/next navigation and clears saved configuration', async () => {
  const ssid = await startWifi();
  fireEvent.change(ssid, { target: { value: 'test-network' } });
  const password = screen.getByLabelText('WiFi password');
  fireEvent.change(password, { target: { value: 'test-password' } });
  expect(password).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: 'toggle password visibility' }));
  expect(password).toHaveAttribute('type', 'text');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Static IP' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'IP address' }), { target: { value: '192.168.1.25' } });
  await next();
  await screen.findByRole('radio', { name: 'Wemos/NodeMCU' });
  expect(JSON.parse(localStorage.getItem('network'))).toMatchObject({ STA_SSID1: 'test-network', WIFI_IP_ADDRESS: '192.168.1.25' });
  fireEvent.click(await screen.findByRole('button', { name: /^Back$/i }));
  expect(await screen.findByRole('textbox', { name: 'Wifi SSID' })).toHaveValue('test-network');
  expect(screen.getByRole('textbox', { name: 'IP address' })).toHaveValue('192.168.1.25');
  fireEvent.click(screen.getByRole('button', { name: /^Clear$/i }));
  expect(screen.getByRole('textbox', { name: 'Wifi SSID' })).toHaveValue('');
  expect(screen.getByRole('checkbox', { name: 'Static IP' })).not.toBeChecked();
  expect(screen.queryByRole('textbox', { name: 'IP address' })).not.toBeInTheDocument();
  expect(localStorage.getItem('network')).toBeNull();
});

it('submits selected board, feature, version, language and custom parameters, then shows progress and downloads', async () => {
  fireEvent.change(await startWifi(), { target: { value: 'compile-network' } });
  await next();
  fireEvent.click(await screen.findByRole('radio', { name: 'Wemos/NodeMCU' }));
  const alexa = screen.getByRole('checkbox', { name: 'Amazon Alexa' });
  fireEvent.click(alexa);
  expect(alexa).toBeChecked();
  await next();
  fireEvent.change(await screen.findByRole('textbox', { name: 'Custom parameters' }), { target: { value: '#define STAGE4_TEST' } });
  await next();
  const version = await screen.findByRole('combobox', { name: 'Tasmota version' });
  expect(version).toHaveTextContent('v16.0.0');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Tasmota UI language' }));
  fireEvent.click(await screen.findByRole('option', { name: /Polish/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Compile$/i }));
  await waitFor(() => expect(compilation).toBeDefined());
  expect(compilation).toMatchObject({
    network: { STA_SSID1: 'compile-network' },
    features: { board: { name: 'esp82664M', platformio_env_name: 'tasmota4M' }, USE_EMULATION: true },
    customParams: '#define STAGE4_TEST',
    version: { tasmotaVersion: 'v16.0.0', MY_LANGUAGE: 'pl_PL' },
  });
  expect(screen.getByRole('button', { name: /^Compile$/i })).toBeDisabled();
  expect(await screen.findByRole('button', { name: /^Back$/i })).toBeDisabled();
  const text = 'Compiling selected board...\n';
  act(() => socket.handlers.get('compile:batch')({ jobId: compilation.jobId, offset: 0, text }, vi.fn()));
  expect(await screen.findByDisplayValue(/Compiling selected board/)).toBeInTheDocument();
  act(() => socket.handlers.get('compile:finished')({ jobId: compilation.jobId, endOffset: text.length, ok: true }, vi.fn()));
  expect(await screen.findByRole('link', { name: /^firmware.bin$/i })).toHaveAttribute('href', '/download/tasmota4M.bin');
  expect(screen.getByRole('link', { name: /^firmware.bin.gz$/i })).toHaveAttribute('href', '/download/tasmota4M.bin.gz');
  expect(screen.getByRole('link', { name: /^platformio_override.ini$/i })).toHaveAttribute('href', '/download/platformio_override.ini');
  expect(screen.getByRole('link', { name: /^user_config_override.h$/i })).toHaveAttribute('href', '/download/user_config_override.h');
  expect(screen.getByRole('button', { name: /^Compile$/i })).toBeEnabled();
});

it('shows a rejected compilation message, restores controls and withholds downloads', async () => {
  server.use(http.post('/api/v1/compile', () => HttpResponse.json({ ok: false, message: 'Fixture compilation rejected' })));
  await startWifi();
  await next();
  await screen.findByRole('radio', { name: 'Wemos/NodeMCU' });
  await next();
  await screen.findByRole('textbox', { name: 'Custom parameters' });
  await next();
  fireEvent.click(await screen.findByRole('button', { name: /^Compile$/i }));
  expect(await screen.findByDisplayValue(/Fixture compilation rejected/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Compile$/i })).toBeEnabled();
  expect(screen.queryByRole('link', { name: /^firmware.bin$/i })).not.toBeInTheDocument();
});

it('offers ESP32 factory firmware after success and removes downloads when navigating back', async () => {
  await startWifi();
  await next();
  await screen.findByRole('radio', { name: 'Wemos/NodeMCU' });
  fireEvent.click(document.querySelector('input[type="radio"][value="esp32generic"]'));
  await next();
  await screen.findByRole('textbox', { name: 'Custom parameters' });
  await next();
  fireEvent.click(await screen.findByRole('button', { name: /^Compile$/i }));
  await waitFor(() => expect(compilation?.features.board.name).toBe('esp32generic'));
  act(() => socket.handlers.get('compile:finished')({ jobId: compilation.jobId, endOffset: 0, ok: false }, vi.fn()));
  expect(screen.getByRole('button', { name: /^Compile$/i })).toBeEnabled();
  expect(screen.queryByRole('link', { name: /^firmware.bin$/i })).not.toBeInTheDocument();
  compilation = undefined;
  fireEvent.click(screen.getByRole('button', { name: /^Compile$/i }));
  await waitFor(() => expect(compilation).toBeDefined());
  act(() => socket.handlers.get('compile:finished')({ jobId: compilation.jobId, endOffset: 0, ok: true }, vi.fn()));
  expect(await screen.findByRole('link', { name: /^firmware.factory.bin$/i })).toHaveAttribute('href', '/download/tasmota32.factory.bin');
  expect(screen.queryByRole('link', { name: /^firmware.bin.gz$/i })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: /^Back$/i }));
  expect(await screen.findByRole('textbox', { name: 'Custom parameters' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /^firmware.factory.bin$/i })).not.toBeInTheDocument();
});

it('restores the owning tab after reload with its log, selected version and final downloads', async () => {
  const features = { board: { name: 'esp82664M', platformio_env_name: 'tasmota4M' } };
  sessionStorage.setItem('tasmocompiler.activeCompilation', JSON.stringify({
    jobId: 'restored-job', ownerToken: 'restored-owner', log: 'Before reload\n', features,
    version: { tasmotaVersion: 'v16.0.0', MY_LANGUAGE: 'pl_PL' },
    configuration: { network: { STA_SSID1: 'saved-network' }, customParams: '#define SAVED', tags: ['development', 'v16.0.0'] },
  }));
  render(<App />);
  expect(screen.getByDisplayValue(/Before reload/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Compile$/i })).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Tasmota version' })).toHaveTextContent('v16.0.0');
  expect(socket.emit).toHaveBeenCalledWith('compile:subscribe', { jobId: 'restored-job', ownerToken: 'restored-owner', offset: 14 }, expect.any(Function));
  const ack = vi.fn();
  act(() => socket.handlers.get('compile:batch')({ jobId: 'restored-job', offset: 14, text: 'After reload\n' }, ack));
  expect(ack).toHaveBeenCalledWith({ offset: 27 });
  act(() => socket.handlers.get('compile:finished')({ jobId: 'restored-job', endOffset: 27, ok: true }, vi.fn()));
  expect(screen.getByDisplayValue(/Before reload/)).toHaveValue('Before reload\nAfter reload\n');
  expect(await screen.findByRole('link', { name: /^firmware.bin$/i })).toHaveAttribute('href', '/download/tasmota4M.bin');
  expect(sessionStorage.getItem('tasmocompiler.activeCompilation')).toBeNull();
});