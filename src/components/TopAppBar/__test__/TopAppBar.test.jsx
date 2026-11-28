import React from 'react';
import { IntlProvider } from 'react-intl';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { render, screen } from '@testing-library/react';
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
