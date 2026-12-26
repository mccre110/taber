import { test as base, chromium, BrowserContext, Page } from '@playwright/test';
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
  /** Runs the extension in private windows too, as a user can allow. */
  allowPrivate: boolean;
  context: BrowserContext | null;
  extensionId: string;
  page: Page | SeleniumPage;
}

const CHROME_EXTENSION = path.join(process.cwd(), 'dist/chrome');

function extensionIdFromUrl(url: string): string | undefined {
  const match = url.match(/^(?:chrome|moz)-extension:\/\/([^/]+)/);
  return match?.[1];
}

export async function waitForChromeWorker(context: BrowserContext) {
  const existing = context.serviceWorkers()[0];
  if (existing) {
    return existing;
  }
  return context.waitForEvent('serviceworker', { timeout: 15000 });
}

export async function launchChromiumWithExtension(
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taber-chrome-')),
  moreArgs: string[] = []
): Promise<{
  context: BrowserContext;
  userDataDir: string;
}> {
  if (!fs.existsSync(path.join(CHROME_EXTENSION, 'manifest.json'))) {
    throw new Error('dist/chrome is missing. Run npm run build first.');
  }

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${CHROME_EXTENSION}`,
      `--load-extension=${CHROME_EXTENSION}`,
      '--no-sandbox',
      ...moreArgs,
    ],
  });
  return { context, userDataDir };
}

async function allowChromePrivateWindows(
  context: BrowserContext,
  extensionId: string
): Promise<void> {
  const page = await context.newPage();
  await page.goto('chrome://extensions');
  await page.evaluate(async (id) => {
    const { developerPrivate } = chrome as any;
    // Granting access reloads the extension, and Chrome disables a reloaded
    // unpacked extension outside developer mode.
    await developerPrivate.updateProfileConfiguration({
      inDeveloperMode: true,
    });
    await developerPrivate.updateExtensionConfiguration({
      extensionId: id,
      incognitoAccess: true,
    });
    while ((await developerPrivate.getExtensionInfo(id)).state !== 'ENABLED') {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }, extensionId);
  await page.close();
}

export const test = base.extend<ExtensionFixtures>({
  allowPrivate: [false, { option: true }],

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

  extensionId: async ({ context, allowPrivate }, runTest, testInfo) => {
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
    if (allowPrivate) {
      await allowChromePrivateWindows(context, id);
    }
    await runTest(id);
  },

  page: async ({ context, extensionId, allowPrivate }, runTest, testInfo) => {
    if (testInfo.project.name === 'firefox') {
      const session = await launchFirefoxSession(allowPrivate);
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
