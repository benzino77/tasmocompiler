import React from 'react';
import { IntlProvider } from 'react-intl';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import TopAppBar from '../TopAppBar';
import { allMessages } from '../../../locales/languages';

const expectedVersion = '6.0.2';

const server = setupServer(
  http.get('/api/v1/tcversion', () => {
    return HttpResponse.json({ ok: true, version: expectedVersion });
  })
);

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => server.resetHandlers());
afterAll(() => {
  server.close();
});

it('should render TasmoCompiler version for language', async () => {
  render(
    <IntlProvider locale='pl' messages={allMessages.pl.source}>
      <TopAppBar classes={{}} locale='pl' changeLanguage={() => {}} />
    </IntlProvider>
  );
  const regex = new RegExp(`${expectedVersion}`);
  const titleElement = await screen.findByText(regex);
  expect(titleElement).toBeInTheDocument();
});

it('renders 3-state theme toggle and reports mode changes without deselecting active mode', async () => {
  const changeThemeMode = vi.fn();
  render(
    <IntlProvider locale='pl' messages={allMessages.pl.source}>
      <TopAppBar
        classes={{}}
        locale='pl'
        changeLanguage={() => {}}
        themeMode='system'
        changeThemeMode={changeThemeMode}
      />
    </IntlProvider>
  );

  await screen.findByText(new RegExp(expectedVersion));
  const systemBtn = screen.getByRole('button', { name: 'Motyw systemowy' });
  const lightBtn = screen.getByRole('button', { name: 'Motyw jasny' });
  const darkBtn = screen.getByRole('button', { name: 'Motyw ciemny' });

  expect(systemBtn).toHaveAttribute('aria-pressed', 'true');
  expect(lightBtn).toHaveAttribute('aria-pressed', 'false');
  expect(darkBtn).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(systemBtn);
  expect(changeThemeMode).not.toHaveBeenCalled();

  fireEvent.click(darkBtn);
  expect(changeThemeMode).toHaveBeenCalledWith('dark');

  fireEvent.click(lightBtn);
  expect(changeThemeMode).toHaveBeenCalledWith('light');
});
