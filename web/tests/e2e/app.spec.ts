/* Copyright (C) 2026 Advanced Media Workflow Association

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

  Unless required by applicable law or agreed to in writing, software
  distributed under the License is distributed on an "AS IS" BASIS,
  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  See the License for the specific language governing permissions and
  limitations under the License.
*/

import { expect, test, type Page } from '@playwright/test';
import { readSource } from '../nodeResults';

const editor = (page: Page) => page.locator('.cm-content');
const status = (page: Page) => page.getByTestId('status');
// The error colour of the light theme
const errorColor = 'rgb(211, 47, 47)';

async function loadExample(page: Page, name: string) {
  await page.getByLabel('Load an example or test fixture').fill(name);
  await page.getByRole('option', { name, exact: true }).first().click();
  await expect(status(page)).toContainText(name);
}

async function selectedText(page: Page) {
  return page.evaluate(() => document.getSelection()?.toString());
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('an example is checked as soon as it is loaded, and its diagnostics lead to their lines', async ({ page }) => {
  const path = 'test/fixtures/invalid/missing-media.sdp';
  const lines = readSource(path).split('\r\n');
  await loadExample(page, 'missing-media.sdp');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (CRLF)');
  await expect(page.getByTestId('github-link')).toHaveAttribute(
    'href',
    `https://github.com/AMWA-TV/sdpoker/blob/master/${path}`,
  );

  await expect(page.getByTestId('error-count')).toHaveText('2 errors');
  await expect(page.getByTestId('duration')).toHaveText(/^\d+\.\d ms$/);
  await expect(page.getByTestId('endings-skipped')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'RFC 4566' }).getByTestId('validator-count')).toHaveText('1 error');
  await expect(page.getByRole('region', { name: 'RFC 4570' }).getByTestId('validator-count')).toHaveText('0 errors');
  await expect(page.getByRole('region', { name: 'ST 2110' }).getByTestId('validator-count')).toHaveText('1 error');

  // The missing connection data and the missing media description are both reported on the last line, line 4
  await expect(page.locator('.cm-sdp-error-marker')).toHaveCount(1);
  await expect(page.locator('.cm-line.cm-sdp-error-line')).toHaveText(lines[3]);
  await expect(page.locator('[data-testid="diagnostic"][data-line="4"]')).toHaveCount(2);

  await page.getByTestId('diagnostic').filter({ hasText: 'at least one media description' }).click();
  expect(await selectedText(page)).toBe(lines[3]);
});

test('editing marks the results stale and skips the line-ending check until reverted', async ({ page }) => {
  await loadExample(page, 'missing-media.sdp');
  await page.getByText('Validation options').click();
  await page.getByLabel('Check line endings').check();
  await page.getByRole('button', { name: 'Validate' }).click();
  await editor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('x');
  await expect(page.getByText('Out of date')).toBeVisible();
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings unknown');

  await expect(page.getByLabel('Check line endings')).toBeDisabled();
  await expect(page.getByLabel('Check line endings')).toBeChecked();
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Out of date')).toHaveCount(0);
  await expect(page.getByTestId('endings-skipped')).toContainText('Line-ending validation skipped');

  await page.getByRole('button', { name: 'Revert to original' }).click();
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (CRLF)');
  await expect(page.getByRole('button', { name: 'Revert to original' })).toHaveCount(0);
  await expect(page.getByLabel('Check line endings')).toBeEnabled();
  await expect(page.getByLabel('Check line endings')).toBeChecked();
  await expect(page.getByTestId('error-count')).toHaveText('2 errors');
  await expect(page.getByText('Out of date')).toHaveCount(0);
  await expect(page.getByTestId('endings-skipped')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(editor(page)).toHaveText('');
  await expect(status(page)).toContainText('0 lines');
});

test('changing an option marks the results out of date until it is changed back or the SDP is checked', async ({
  page,
}) => {
  await loadExample(page, 'missing-media.sdp');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByTestId('error-count')).toHaveText('2 errors');

  await page.getByText('Validation options').click();
  await page.getByLabel('Skip RFC 4566 checks').check();
  await expect(page.getByText('Out of date: the SDP or the options have changed')).toBeVisible();
  await expect(page.getByTestId('error-count')).toHaveText('2 errors');

  await page.getByLabel('Skip RFC 4566 checks').uncheck();
  await expect(page.getByText('Out of date')).toHaveCount(0);

  await page.getByLabel('Skip RFC 4566 checks').check();
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Out of date')).toHaveCount(0);
  await expect(page.getByTestId('error-count')).toHaveText('1 error');
});

test('the example box shows the example that is open, and has no clear button', async ({ page }) => {
  const box = page.getByLabel('Load an example or test fixture');
  await loadExample(page, 'missing-media.sdp');
  await expect(page.locator('.MuiAutocomplete-clearIndicator')).toHaveCount(0);

  await editor(page).click();
  await page.keyboard.type('x');
  await page.getByRole('button', { name: 'Revert to original' }).click();
  await expect(box).toHaveValue('missing-media.sdp');

  await editor(page).click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await editor(page).evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, readSource('examples/st2110-20.sdp'));
  await expect(status(page)).toContainText('Pasted SDP');
  await expect(box).toHaveValue('');

  await loadExample(page, 'missing-media.sdp');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(box).toHaveValue('');

  await loadExample(page, 'missing-media.sdp');
  await page
    .getByTestId('file-input')
    .setInputFiles({ name: 'opened.sdp', mimeType: 'application/sdp', buffer: Buffer.from('v=0\r\n') });
  await expect(status(page)).toContainText('opened.sdp');
  await expect(box).toHaveValue('');
});

test('pasted SDP is checked without its line endings, when the line-ending check is selected', async ({ page }) => {
  await loadExample(page, 'missing-media.sdp');
  await page.getByText('Validation options').click();
  await page.getByLabel('Check line endings').check();
  await page.getByRole('button', { name: 'Clear' }).click();
  await editor(page).click();
  await editor(page).evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, readSource('test/fixtures/valid/st2110-20.sdp'));
  await expect(status(page)).toContainText('Pasted SDP');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');
  await expect(page.getByTestId('endings-skipped')).toBeVisible();
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings unknown');
  await expect(page.getByTestId('line-endings')).not.toHaveCSS('color', errorColor);
});

test('an example that cannot be fetched is reported, and not opened', async ({ page }) => {
  await page.route('**/sdp/examples/st2110-20.sdp', (route) => route.fulfill({ status: 404, body: 'Not Found' }));
  await page.getByLabel('Load an example or test fixture').fill('st2110-20.sdp');
  await page.getByRole('option', { name: 'st2110-20.sdp', exact: true }).first().click();
  await expect(page.getByTestId('load-error')).toContainText('st2110-20.sdp could not be opened');
  await expect(editor(page)).toHaveText('');
  await expect(status(page)).toContainText('New SDP');
});

const remoteUrl = 'https://sdp.example.com/senders/1/transportfile';
const openUrl = (page: Page, url: string) => page.goto(`./?url=${encodeURIComponent(url)}`);
const fragment = (page: Page) => new URL(page.url()).hash;
const unreachable = (page: Page) => page.getByRole('dialog', { name: 'Unable to load SDP file' });

test('an SDP file given by the url parameter is fetched and checked as soon as it is loaded', async ({ page }) => {
  const text = readSource('examples/st2110-20.sdp');
  await page.route(remoteUrl, (route) =>
    route.fulfill({ body: text, contentType: 'application/sdp', headers: { 'Access-Control-Allow-Origin': '*' } }),
  );
  await openUrl(page, remoteUrl);
  await expect(status(page)).toContainText(remoteUrl);
  await expect(editor(page)).toContainText('m=video');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (CRLF)');
  await expect(page.getByTestId('line-endings')).not.toHaveCSS('color', errorColor);
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');
  await expect(unreachable(page)).toHaveCount(0);
});

test('an SDP file given by the url parameter shows its own line endings in red, and is checked with them when the line-ending check is selected', async ({
  page,
}) => {
  await page.route(remoteUrl, (route) =>
    route.fulfill({
      body: readSource('examples/st2110-20.sdp').replaceAll('\r\n', '\n'),
      headers: { 'Access-Control-Allow-Origin': '*' },
    }),
  );
  await openUrl(page, remoteUrl);
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (LF)');
  await expect(page.getByTestId('line-endings')).toHaveCSS('color', errorColor);
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');

  await page.getByText('Validation options').click();
  await page.getByLabel('Check line endings').check();
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByTestId('endings-skipped')).toHaveCount(0);
  await expect(page.getByTestId('diagnostic').filter({ hasText: 'CRLF' }).first()).toBeVisible();
});

test('a url parameter that is a relative path is resolved against the page', async ({ page }) => {
  await page.route('**/senders/1.sdp', (route) => route.fulfill({ body: readSource('examples/st2110-20.sdp') }));
  await openUrl(page, 'senders/1.sdp');
  await expect(status(page)).toContainText(new URL('senders/1.sdp', page.url()).href);
  await expect(editor(page)).toContainText('m=video');
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');
});

test('an SDP file that cannot be fetched from the url parameter is reported in a dialog that offers to open it in a new tab', async ({
  page,
}) => {
  await page.route(remoteUrl, (route) => route.abort('failed'));
  await openUrl(page, remoteUrl);
  await expect(unreachable(page)).toContainText("SDPoker couldn't retrieve the SDP file from:");
  await expect(unreachable(page).getByText(remoteUrl, { exact: true })).toBeVisible();
  await expect(unreachable(page)).toContainText(
    'This may be due to a network problem, or to browser security restrictions such as CORS, mixed content or local network access.',
  );
  const newTab = unreachable(page).getByRole('link', { name: 'Open in new tab' });
  await expect(newTab).toHaveAttribute('href', remoteUrl);
  await expect(newTab).toHaveAttribute('target', '_blank');
  await expect(newTab).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(newTab).not.toHaveAttribute('download');
  await expect(unreachable(page)).toContainText(
    'Save the SDP file from the new tab, then use Open SDP file to check it in SDPoker.',
  );
  const [popup] = await Promise.all([page.waitForEvent('popup'), newTab.click()]);
  await popup.close();
  await expect(unreachable(page)).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(unreachable(page)).toHaveCount(0);
  await expect(editor(page)).toHaveText('');
  await expect(status(page)).toContainText('New SDP');
  // Reloading the page tries to fetch the SDP file again
  await expect.poll(() => fragment(page)).toBe(`#url=${encodeURIComponent(remoteUrl)}`);
});

test('a url parameter that links to an example opens the example', async ({ page }) => {
  await openUrl(page, 'sdp/examples/st2110-20.sdp');
  await expect(page.getByLabel('Load an example or test fixture')).toHaveValue('st2110-20.sdp');
  await expect(status(page)).toContainText('st2110-20.sdp');
  await expect(page.getByTestId('github-link')).toBeVisible();
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');
  await expect.poll(() => fragment(page)).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp');
});

test('the query parameters set the options, and the ones that cannot be used are reported and removed', async ({
  page,
}) => {
  await page.goto('./?should=1&noCopy=0&useIP4=1&useIP6=1&ipmx=yes&foo=1');
  await expect(page.getByTestId('link-warnings')).toContainText(
    "'useIP4' and 'useIP6' cannot both be 1, so neither is set.",
  );
  await expect(page.getByTestId('link-warnings')).toContainText(
    "'ipmx=yes' is ignored, because the value of an option is 1 or 0.",
  );
  await expect(page.getByTestId('link-warnings')).toContainText(
    "'foo' is not a validation option that a link can set, so it is ignored.",
  );
  await expect(page.getByTestId('changed-options')).toHaveText('· 2 changed from defaults');
  await page.getByText('Validation options').click();
  await expect(page.getByLabel('Check "should" clauses')).toBeChecked();
  await expect(page.getByLabel('Fail copies of examples')).not.toBeChecked();
  await expect(page.getByLabel('IPv4 only')).not.toBeChecked();
  await expect(page.getByLabel('IPv6 only')).not.toBeChecked();
  await expect.poll(() => fragment(page)).toBe('#should=1&noCopy=0');
});

test('an SDP file given by the url parameter is checked as soon as it is loaded with the options from the query parameters', async ({
  page,
}) => {
  await page.route(remoteUrl, (route) =>
    route.fulfill({
      body: readSource('examples/st2110-20.sdp').replaceAll('\r\n', '\n'),
      headers: { 'Access-Control-Allow-Origin': '*' },
    }),
  );
  await page.goto(`./?url=${encodeURIComponent(remoteUrl)}&checkEndings=1`);
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (LF)');
  await expect(page.getByTestId('line-endings')).toHaveCSS('color', errorColor);
  await expect(page.getByTestId('endings-skipped')).toHaveCount(0);
  await expect(page.getByTestId('diagnostic').filter({ hasText: 'CRLF' }).first()).toBeVisible();
});

test('the address links to the example or fetched SDP file that is open, until it is edited, and to the options', async ({
  page,
}) => {
  await loadExample(page, 'st2110-20.sdp');
  await expect.poll(() => fragment(page)).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp');
  await page.getByText('Validation options').click();
  await page.getByLabel('Check "should" clauses').check();
  await expect.poll(() => fragment(page)).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp&should=1');

  await editor(page).click();
  await page.keyboard.type('x');
  await expect.poll(() => fragment(page)).toBe('#should=1');
  await page.getByRole('button', { name: 'Revert to original' }).click();
  await expect.poll(() => fragment(page)).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp&should=1');

  await page
    .getByTestId('file-input')
    .setInputFiles({ name: 'opened.sdp', mimeType: 'application/sdp', buffer: Buffer.from('v=0\r\n') });
  await expect(status(page)).toContainText('opened.sdp');
  await expect.poll(() => fragment(page)).toBe('#should=1');
  await page.getByLabel('Check "should" clauses').uncheck();
  await expect.poll(() => fragment(page)).toBe('');

  // Reverting a fetched SDP file links to it again
  await page.route(remoteUrl, (route) =>
    route.fulfill({ body: readSource('examples/st2110-20.sdp'), headers: { 'Access-Control-Allow-Origin': '*' } }),
  );
  await openUrl(page, remoteUrl);
  await expect(status(page)).toContainText(remoteUrl);
  await editor(page).click();
  await page.keyboard.type('x');
  await expect.poll(() => fragment(page)).toBe('');
  await page.getByRole('button', { name: 'Revert to original' }).click();
  await expect.poll(() => fragment(page)).toBe(`#url=${encodeURIComponent(remoteUrl)}`);
});

const sdpParameter = (text: string) => Buffer.from(text).toString('base64url');

test('SDP given by the sdp parameter is checked with its line endings, and opened again when the page is reloaded', async ({
  page,
}) => {
  const text = readSource('examples/st2110-20.sdp');
  await page.goto(`./#sdp=${sdpParameter(text)}&checkEndings=1`);
  await expect(status(page)).toContainText('SDP from link');
  await expect(editor(page)).toContainText('m=video');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (CRLF)');
  await expect(page.getByTestId('endings-skipped')).toHaveCount(0);
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');
  // The address keeps the options, but not the SDP
  await expect.poll(() => fragment(page)).toBe('#checkEndings=1');

  await page.reload();
  await expect(status(page)).toContainText('SDP from link');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (CRLF)');
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');

  await page.getByRole('button', { name: 'Clear' }).click();
  await page.reload();
  await expect(editor(page)).toHaveText('');
  await expect(status(page)).toContainText('New SDP');
});

test('SDP given by the sdp parameter with originalEndings=0 is checked without line endings', async ({ page }) => {
  await page.goto(`./#sdp=${sdpParameter(readSource('examples/st2110-20.sdp'))}&originalEndings=0&checkEndings=1`);
  await expect(status(page)).toContainText('SDP from link');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings unknown');
  await expect(page.getByTestId('endings-skipped')).toContainText('Line-ending validation skipped');
  await expect(page.getByTestId('link-warnings')).toHaveCount(0);
});

test('a link with a query and a fragment uses both, and the fragment overrides the query', async ({ page }) => {
  await page.goto('./?url=sdp%2Fexamples%2Fst2110-20.sdp&should=1&noCopy=0#should=0');
  await expect(status(page)).toContainText('st2110-20.sdp');
  await expect(page.getByTestId('link-warnings')).toContainText(
    "'should' is given more than once, so the last value is used.",
  );
  await expect.poll(() => fragment(page)).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp&noCopy=0');
  expect(new URL(page.url()).search).toBe('');
});

test('a new link that changes only the fragment of the address is opened', async ({ page }) => {
  await loadExample(page, 'st2110-20.sdp');
  await expect.poll(() => fragment(page)).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp');
  await page.goto(`./#sdp=${sdpParameter('v=0\r\n')}`);
  await expect(status(page)).toContainText('SDP from link');
  await expect(editor(page)).toHaveText('v=0');
});

test('Copy link copies a link to the example that is open, or to the SDP once it is edited, with the options', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const copied = async () => {
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  await loadExample(page, 'st2110-20.sdp');
  await page.getByText('Validation options').click();
  await page.getByLabel('Check "should" clauses').check();
  expect(new URL(await copied()).hash).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp&should=1');

  await editor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('x');
  const link = await copied();
  await page.goto('./');
  await page.goto(link);
  await expect(status(page)).toContainText('SDP from link');
  await expect(editor(page)).toContainText('m=video');
  await expect(editor(page)).toContainText('x');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings unknown');
  await expect(page.getByTestId('changed-options')).toHaveText('· 1 changed from defaults');
});

for (const [clipboard, disable] of [
  [
    'is not available',
    () => Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => undefined, configurable: true }),
  ],
  ['refuses the copy', () => (navigator.clipboard.writeText = () => Promise.reject(new Error('Not allowed')))],
] as const) {
  test(`Copy link shows the link selected in a dialog when the clipboard ${clipboard}`, async ({ page }) => {
    await page.addInitScript(disable);
    await loadExample(page, 'st2110-20.sdp');
    await page.getByRole('button', { name: 'Copy link' }).click();
    const dialog = page.getByRole('dialog', { name: 'Copy link' });
    const field = dialog.getByRole('textbox', { name: 'Link' });
    await expect(field).toBeFocused();
    expect(new URL(await field.inputValue()).hash).toBe('#url=sdp%2Fexamples%2Fst2110-20.sdp');
    expect(
      await field.evaluate((element: HTMLTextAreaElement) => [element.selectionStart, element.selectionEnd]),
    ).toEqual([0, (await field.inputValue()).length]);
    await expect(field).toHaveAttribute('readonly');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  });
}

test('an HTTP error from the url parameter is reported in the dialog with the status', async ({ page }) => {
  await page.route(remoteUrl, (route) =>
    route.fulfill({ status: 404, body: 'Not Found', headers: { 'Access-Control-Allow-Origin': '*' } }),
  );
  await openUrl(page, remoteUrl);
  await expect(unreachable(page)).toContainText("SDPoker couldn't retrieve the SDP file from:");
  await expect(unreachable(page).getByText(remoteUrl, { exact: true })).toBeVisible();
  await expect(unreachable(page)).toContainText('This is because the server responded 404 Not Found.');
  await unreachable(page).getByRole('button', { name: 'Close' }).click();
  await expect(unreachable(page)).toHaveCount(0);
});

test('an HTTP error with no reason phrase, as in HTTP/2, is reported with the status alone', async ({ page }) => {
  // A response fulfilled by page.route always has a reason phrase
  await page.addInitScript((url) => {
    const fetch = window.fetch;
    window.fetch = (input, init) =>
      input === url ? Promise.resolve(new Response('', { status: 404 })) : fetch(input, init);
  }, remoteUrl);
  await openUrl(page, remoteUrl);
  await expect(unreachable(page)).toContainText('This is because the server responded 404.');
});

test('the dialog for an SDP file that cannot be fetched opens the file picker, and a cancelled picker opens nothing', async ({
  page,
}) => {
  await page.route(remoteUrl, (route) => route.abort('failed'));
  await openUrl(page, remoteUrl);
  let [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    unreachable(page).getByRole('button', { name: 'Open SDP file' }).click(),
  ]);
  await expect(unreachable(page)).toHaveCount(0);
  await chooser.setFiles([]);
  await expect(status(page)).toContainText('New SDP');

  await openUrl(page, remoteUrl);
  [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    unreachable(page).getByRole('button', { name: 'Open SDP file' }).click(),
  ]);
  await chooser.setFiles({
    name: 'local.sdp',
    mimeType: 'application/sdp',
    buffer: Buffer.from(readSource('examples/st2110-20.sdp')),
  });
  await expect(status(page)).toContainText('local.sdp');
  await expect(page.getByTestId('error-count')).toHaveText('0 errors');
});

test('a url parameter that is not an HTTP or HTTPS URL is reported, and nothing is fetched', async ({ page }) => {
  for (const url of ['ftp://sdp.example.com/st2110-20.sdp', 'file:///tmp/st2110-20.sdp', '', ' ']) {
    await openUrl(page, url);
    await expect(page.getByTestId('load-error')).toHaveText(`The url parameter '${url}' is not an HTTP or HTTPS URL.`);
    await expect(unreachable(page)).toHaveCount(0);
    await expect(status(page)).toContainText('New SDP');
  }
});

test('SDP that is typed while the url parameter is being fetched is kept, whether the fetch succeeds or fails', async ({
  page,
}) => {
  for (const respond of ['fulfill', 'abort'] as const) {
    let release = () => {};
    const delayed = new Promise<void>((resolve) => (release = resolve));
    await page.route(remoteUrl, async (route) => {
      await delayed;
      await (respond === 'fulfill'
        ? route.fulfill({ body: readSource('examples/st2110-20.sdp'), headers: { 'Access-Control-Allow-Origin': '*' } })
        : route.abort('failed'));
    });
    const request = page.waitForRequest(remoteUrl);
    await openUrl(page, remoteUrl);
    await request;
    await editor(page).click();
    await page.keyboard.type('v=0');
    const finished =
      respond === 'fulfill'
        ? page.waitForResponse(remoteUrl).then((response) => response.finished())
        : page.waitForEvent('requestfailed');
    release();
    await finished;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(editor(page)).toHaveText('v=0');
    await expect(status(page)).toContainText('New SDP');
    await expect(unreachable(page)).toHaveCount(0);
    await page.unroute(remoteUrl);
  }
});

test('only the last example selected is opened', async ({ page }) => {
  let release = () => {};
  const delayed = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/sdp/examples/st2110-20.sdp', async (route) => {
    await delayed;
    await route.continue();
  });
  await page.getByLabel('Load an example or test fixture').fill('st2110-20.sdp');
  await page.getByRole('option', { name: 'st2110-20.sdp', exact: true }).first().click();
  await loadExample(page, 'missing-media.sdp');
  const response = page.waitForResponse('**/sdp/examples/st2110-20.sdp');
  release();
  await (await response).finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(status(page)).toContainText('missing-media.sdp');
});

test('an example selected before a revert is not opened', async ({ page }) => {
  let release = () => {};
  const delayed = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/sdp/examples/st2110-20.sdp', async (route) => {
    await delayed;
    await route.continue();
  });
  await loadExample(page, 'missing-media.sdp');
  await editor(page).click();
  await page.keyboard.type('x');
  await page.getByLabel('Load an example or test fixture').fill('st2110-20.sdp');
  await page.getByRole('option', { name: 'st2110-20.sdp', exact: true }).first().click();
  await page.getByRole('button', { name: 'Revert to original' }).click();
  const response = page.waitForResponse('**/sdp/examples/st2110-20.sdp');
  release();
  await (await response).finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(status(page)).toContainText('missing-media.sdp');
});

test('the results say the line-ending check was skipped only when it is selected and the line endings are unknown', async ({
  page,
}) => {
  await loadExample(page, 'missing-media.sdp');
  await editor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('x');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Out of date')).toHaveCount(0);
  await expect(page.getByTestId('endings-skipped')).toHaveCount(0);

  await page.getByRole('button', { name: 'Revert to original' }).click();
  await page.getByText('Validation options').click();
  await page.getByLabel('Check line endings').check();
  await editor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('x');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByTestId('endings-skipped')).toBeVisible();

  await page.getByLabel('Skip RFC 4566 checks').check();
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Out of date')).toHaveCount(0);
  await expect(page.getByTestId('endings-skipped')).toHaveCount(0);
});

test('an opened file keeps its line endings, and blank lines do not move the diagnostics', async ({ page }) => {
  const text = readSource('test/fixtures/invalid/bad-line-format.sdp').replace('\r\n', '\r\n\r\n');
  const badLine = text.split('\r\n').indexOf('i= leading space') + 1;
  expect(badLine).toBe(5);
  await page
    .getByTestId('file-input')
    .setInputFiles({ name: 'blank.sdp', mimeType: 'application/sdp', buffer: Buffer.from(text) });
  await expect(status(page)).toContainText('blank.sdp');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (CRLF)');
  const diagnostic = page.getByTestId('diagnostic').filter({ hasText: "of the form '<type>=<value>'" });
  await expect(diagnostic).toHaveAttribute('data-line', `${badLine}`);
  await expect(diagnostic).not.toContainText(`Line ${badLine}:`);
  await diagnostic.click();
  expect(await selectedText(page)).toBe('i= leading space');
});

test('a dropped file is opened', async ({ page }) => {
  await editor(page).evaluate((element, text) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([text], 'dropped.sdp', { type: 'application/sdp' }));
    element.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  }, readSource('examples/st2110-20.sdp'));
  await expect(status(page)).toContainText('dropped.sdp');
  await expect(page.getByTestId('line-endings')).toHaveText('Original line endings (CRLF)');
});

test('the options panel prevents rejected combinations and resets to the defaults', async ({ page }) => {
  await page.getByText('Validation options').click();
  const resetOptions = page.getByRole('button', { name: 'Reset options to defaults' });
  await expect(resetOptions).toBeDisabled();
  await page.getByLabel('IPv4 only').check();
  await expect(page.getByLabel('IPv6 only')).toBeDisabled();
  await page.getByLabel('Multicast only').check();
  await expect(page.getByLabel('Unicast only')).toBeDisabled();
  await page.getByLabel('Skip RFC 4566 checks').check();
  await page.getByLabel('Skip RFC 4570 checks').check();
  await expect(page.getByLabel('Skip ST 2110 checks')).toBeDisabled();

  await page.getByLabel('Traffic shaping').hover();
  // Tooltips of the earlier options can still be closing
  await expect(
    page.getByRole('tooltip').filter({ hasText: 'Check adherence to traffic shaping specification' }),
  ).toBeVisible();

  await expect(page.getByTestId('changed-options')).toHaveText('· 4 changed from defaults');
  await resetOptions.click();
  await expect(page.getByTestId('changed-options')).toHaveCount(0);
  await expect(resetOptions).toBeDisabled();
  await expect(page.getByLabel('IPv4 only')).not.toBeChecked();
  await expect(page.getByLabel('Skip RFC 4566 checks')).not.toBeChecked();
  await expect(page.getByLabel('Traffic shaping')).toBeChecked();
  await expect(page.getByLabel('Fail copies of examples')).toBeChecked();
});

test('the page shows the version, the commit, and that SDP stays in the browser', async ({ page }) => {
  await expect(page.getByTestId('version')).toHaveText(
    /^SDPoker \d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?, built from [0-9a-f]{7}$/,
  );
  await expect(page.getByTestId('privacy')).toHaveText(
    'SDP validation is performed entirely within your browser. Your SDP contents are not uploaded to a server.',
  );
});

test('the separator resizes the editor and results panels', async ({ page }) => {
  const panel = page.getByTestId('editor-panel');
  const before = (await panel.boundingBox())!.height;
  const separator = (await page.getByRole('separator', { name: 'Resize the editor and results' }).boundingBox())!;
  await page.mouse.move(separator.x + separator.width / 2, separator.y + separator.height / 2);
  await page.mouse.down();
  await page.mouse.move(separator.x + separator.width / 2, separator.y + separator.height / 2 + 100, { steps: 5 });
  await page.mouse.up();
  expect((await panel.boundingBox())!.height).toBeGreaterThan(before + 50);
});

test('dark mode changes the page and the editor, and is remembered', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const editorBackground = () => page.locator('.cm-editor').evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await background()).toBe('rgb(255, 255, 255)');
  const lightEditor = await editorBackground();
  await page.getByRole('button', { name: 'Use dark mode' }).click();
  expect(await background()).not.toBe('rgb(255, 255, 255)');
  expect(await editorBackground()).not.toBe(lightEditor);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Use light mode' })).toBeVisible();
});

test('SDP is highlighted', async ({ page }) => {
  await loadExample(page, 'st2110-20.sdp');
  const line = page
    .locator('.cm-line')
    .filter({ hasText: /^a=rtpmap:/ })
    .first();
  const color = (text: string) =>
    line
      .locator('span')
      .filter({ hasText: new RegExp(`^${text}$`) })
      .first()
      .evaluate((e) => getComputedStyle(e).color);
  const typeLetter = await color('a=');
  const attribute = await color('rtpmap');
  expect(typeLetter).not.toBe(attribute);
  expect(attribute).not.toBe(await line.evaluate((e) => getComputedStyle(e).color));
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 412, height: 600 }, hasTouch: true, isMobile: true });

  test('the validation options and results scroll when dragged by touch', async ({ page }) => {
    await loadExample(page, 'missing-media.sdp');
    const heading = page.getByRole('heading', { name: 'Validation results' });
    const before = (await heading.boundingBox())!.y;

    // Drag upwards from the validation options
    const options = (await page.getByText('Validation options').boundingBox())!;
    const x = options.x + options.width / 2;
    const y = options.y + options.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 10 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await expect.poll(async () => (await heading.boundingBox())!.y).toBeLessThan(before);
  });
});

test('citations in messages link to the cited document', async ({ page }) => {
  await loadExample(page, 'missing-media.sdp');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByRole('link', { name: 'RFC 4566 Section 5.7', exact: true })).toHaveAttribute(
    'href',
    'https://www.rfc-editor.org/rfc/rfc4566#section-5.7',
  );
});
