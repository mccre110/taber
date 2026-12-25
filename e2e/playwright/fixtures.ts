import {
  test as base,
  chromium,
  BrowserContext,
  Page,
} from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { builtPopupPath } from './setup';
import {
  closeFirefoxSession,
  launchFirefoxSession,
  SeleniumPage,
} from './selenium-page';

export interface ExtensionFixtures {
  context: BrowserContext | null;
  extensionId: string;
  page: Page | SeleniumPage;
}

const CHROME_EXTENSION = path.join(process.cwd(), 'dist/chrome');

function extensionIdFromUrl(url: string): string | undefined {
  const match = url.match(/^(?:chrome|moz)-extension:\/\/([^/]+)/);
  return match?.[1];
}

async function waitForChromeWorker(context: BrowserContext) {
  const existing = context.serviceWorkers()[0];
  if (existing) {
    return existing;
  }
  return context.waitForEvent('serviceworker', { timeout: 15000 });
}

async function launchChromiumWithExtension(): Promise<{
  context: BrowserContext;
  userDataDir: string;
}> {
  if (!fs.existsSync(path.join(CHROME_EXTENSION, 'manifest.json'))) {
    throw new Error('dist/chrome is missing. Run npm run build first.');
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-chrome-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${CHROME_EXTENSION}`,
      `--load-extension=${CHROME_EXTENSION}`,
      '--no-sandbox',
    ],
  });
  return { context, userDataDir };
}

export const test = base.extend<ExtensionFixtures>({
  // Playwright requires the first fixture argument to be an object pattern.
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, runTest, testInfo) => {
    if (testInfo.project.name === 'firefox') {
      await runTest(null);
      return;
    }

    const launched = await launchChromiumWithExtension();
    await runTest(launched.context);
    await launched.context.close();
    fs.rmSync(launched.userDataDir, { recursive: true, force: true });
  },

  extensionId: async ({ context }, runTest, testInfo) => {
    if (testInfo.project.name === 'firefox') {
      await runTest('firefox');
      return;
    }
    if (!context) {
      throw new Error('Chromium context was not created');
    }
    const worker = await waitForChromeWorker(context);
    const id = extensionIdFromUrl(worker.url());
    if (!id) {
      throw new Error(`Could not parse extension id from ${worker.url()}`);
    }
    await runTest(id);
  },

  page: async ({ context, extensionId }, runTest, testInfo) => {
    if (testInfo.project.name === 'firefox') {
      const session = await launchFirefoxSession();
      await runTest(session.page);
      await closeFirefoxSession(session);
      return;
    }

    if (!context) {
      throw new Error('Chromium context was not created');
    }
    const page = await context.newPage();
    await page.goto(
      `chrome-extension://${extensionId}/${builtPopupPath('chrome')}`
    );
    await page.waitForSelector('#root');
    await runTest(page);
  },
});

export { expect } from '@playwright/test';
