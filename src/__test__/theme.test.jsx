import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { vi } from 'vitest';
import App from '../App';
import { THEME_MODE_STORAGE_KEY } from '../theme';

const socket = vi.hoisted(() => ({
  handlers: new Map(),
  connected: true,
  id: 'theme-socket',
  emit: vi.fn(),
  off: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock('socket.io-client', () => ({
  default: () => Object.assign(socket, { on: (event, handler) => socket.handlers.set(event, handler) }),
}));

const server = setupServer(
  http.get('/api/v1/tcversion', () => HttpResponse.json({ ok: true, version: '14.0.3' })),
  http.get('/api/v1/repoavailability', () => HttpResponse.json({ ok: true, result: true })),
  http.get('/api/v1/repotags', () => HttpResponse.json({ ok: true, tags: ['development', 'v16.0.0'] }))
);

function installMatchMedia(initialDark = false) {
  let matches = initialDark;
  const listeners = new Set();

  const matchMedia = vi.fn().mockImplementation((query) => ({
    get matches() {
      return query === '(prefers-color-scheme: dark)' ? matches : false;
    },
    media: query,
    onchange: null,
    addEventListener: (event, handler) => {
      if (event === 'change') listeners.add(handler);
    },
    removeEventListener: (event, handler) => {
      if (event === 'change') listeners.delete(handler);
    },
    addListener: (handler) => listeners.add(handler),
    removeListener: (handler) => listeners.delete(handler),
    dispatchEvent: () => false,
  }));

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: matchMedia,
  });

  return {
    setDark(nextDark) {
      matches = nextDark;
      listeners.forEach((handler) => handler({ matches: nextDark, media: '(prefers-color-scheme: dark)' }));
    },
  };
}

function ensureThemeColorMeta() {
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#3F51B5');
    document.head.appendChild(meta);
  }
  return meta;
}

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  socket.handlers.clear();
  socket.emit.mockClear();
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = '';
  ensureThemeColorMeta().setAttribute('content', '#3F51B5');
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = '';
  document.querySelector('meta[name="theme-color"]')?.remove();
  delete window.matchMedia;
});
afterAll(() => server.close());

it('defaults to system mode, follows prefers-color-scheme: dark and reacts live to OS changes', async () => {
  const media = installMatchMedia(true);
  render(<App />);
  await screen.findByText('TasmoCompiler v14.0.3');

  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(document.documentElement.style.colorScheme).toBe('dark');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#1F274D');
  expect(screen.getByRole('button', { name: 'System theme' })).toHaveAttribute('aria-pressed', 'true');

  act(() => media.setDark(false));
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(document.documentElement.style.colorScheme).toBe('light');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#3F51B5');

  act(() => media.setDark(true));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(document.documentElement.style.colorScheme).toBe('dark');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#1F274D');
});

it('switches modes via the 3-state toggle, persists to localStorage and ignores OS changes when pinned', async () => {
  const media = installMatchMedia(false);
  render(<App />);
  await screen.findByText('TasmoCompiler v14.0.3');

  const systemBtn = screen.getByRole('button', { name: 'System theme' });
  const lightBtn = screen.getByRole('button', { name: 'Light theme' });
  const darkBtn = screen.getByRole('button', { name: 'Dark theme' });

  fireEvent.click(darkBtn);
  expect(darkBtn).toHaveAttribute('aria-pressed', 'true');
  expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(document.documentElement.style.colorScheme).toBe('dark');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#1F274D');

  // OS changes should be ignored while pinned to dark
  act(() => media.setDark(false));
  expect(document.documentElement.dataset.theme).toBe('dark');

  fireEvent.click(lightBtn);
  expect(lightBtn).toHaveAttribute('aria-pressed', 'true');
  expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe('light');
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(document.documentElement.style.colorScheme).toBe('light');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#3F51B5');

  // OS changes should be ignored while pinned to light
  act(() => media.setDark(true));
  expect(document.documentElement.dataset.theme).toBe('light');

  // Returning to system follows the current OS preference (dark)
  fireEvent.click(systemBtn);
  expect(systemBtn).toHaveAttribute('aria-pressed', 'true');
  expect(localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe('system');
  expect(document.documentElement.dataset.theme).toBe('dark');
});

it('restores saved mode on remount and falls back to system for invalid stored values', async () => {
  installMatchMedia(false);
  localStorage.setItem(THEME_MODE_STORAGE_KEY, 'dark');

  const first = render(<App />);
  await screen.findByText('TasmoCompiler v14.0.3');
  expect(screen.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.documentElement.dataset.theme).toBe('dark');
  first.unmount();

  localStorage.setItem(THEME_MODE_STORAGE_KEY, 'sepia');
  render(<App />);
  await screen.findByText('TasmoCompiler v14.0.3');
  expect(screen.getByRole('button', { name: 'System theme' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.documentElement.dataset.theme).toBe('light');
});
