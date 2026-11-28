import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { vi } from 'vitest';
import App from '../App';

const socket = vi.hoisted(() => ({ handlers: new Map(), connected: true, id: 'workflow-socket', emit: vi.fn(), off: vi.fn(), disconnect: vi.fn() }));
vi.mock('socket.io-client', () => ({
  default: () => Object.assign(socket, { on: (event, handler) => socket.handlers.set(event, handler) }),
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
afterEach(() => { cleanup(); server.resetHandlers(); });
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
