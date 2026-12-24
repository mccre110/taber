// Playwright setup utilities for cross-browser extension testing
import { chromium, firefox, BrowserContext, Page } from '@playwright/test';
import path from 'path';

export interface ExtensionTestContext {
  context: BrowserContext;
  page: Page;
  extensionId?: string;
}

/**
 * Setup Chromium browser with extension loaded
 */
export async function setupChromium(): Promise<ExtensionTestContext> {
  const pathToExtension = path.join(process.cwd(), '.extension/chrome-mv3');

  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${pathToExtension}`,
      `--load-extension=${pathToExtension}`,
      '--no-sandbox',
    ],
  });

  // Wait for extension to load
  await new Promise((resolve) => setTimeout(resolve, 2000));

  // Get extension ID from service worker
  let extensionId: string | undefined;
  const serviceWorker = context.serviceWorkers()[0];
  if (serviceWorker) {
    const url = serviceWorker.url();
    const match = url.match(/chrome-extension:\/\/([a-z]{32})/);
    if (match) {
      extensionId = match[1];
    }
  }

  const page = context.pages()[0] || (await context.newPage());

  return { context, page, extensionId };
}

/**
 * Setup Firefox browser with extension loaded
 */
export async function setupFirefox(): Promise<ExtensionTestContext> {
  const pathToExtension = path.join(process.cwd(), '.extension/firefox-mv2');

  const context = await firefox.launchPersistentContext('', {
    headless: false,
    args: [
      // Firefox specific args if needed
    ],
    firefoxUserPrefs: {
      // Allow extension installation
      'xpinstall.signatures.required': false,
      'extensions.experiments.enabled': true,
    },
  });

  // Load the extension manually
  // Note: Firefox extension loading in Playwright requires the extension to be zipped
  // For now, we'll rely on the extension CLI to build for Firefox

  await new Promise((resolve) => setTimeout(resolve, 2000));

  const page = context.pages()[0] || (await context.newPage());

  return { context, page };
}

/**
 * Close browser context
 */
export async function closeBrowser(context: BrowserContext): Promise<void> {
  await context.close();
}

/**
 * Wait utility
 */
export async function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Send message to extension background script
 */
export async function sendMessageToExtension(
  page: Page,
  message: any
): Promise<any> {
  return await page.evaluate((msg) => {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (response) => {
        resolve(response);
      });
    });
  }, message);
}

/**
 * Create a new tab via Chrome API
 */
export async function createTab(
  page: Page,
  url: string,
  active: boolean = true
): Promise<number> {
  return await page.evaluate(
    ({ url, active }) => {
      return new Promise<number>((resolve) => {
        chrome.tabs.create({ url, active }, (tab) => {
          resolve(tab.id!);
        });
      });
    },
    { url, active }
  );
}

/**
 * Activate a tab
 */
export async function activateTab(page: Page, tabId: number): Promise<void> {
  await page.evaluate((id) => {
    return new Promise<void>((resolve) => {
      chrome.tabs.update(id, { active: true }, () => resolve());
    });
  }, tabId);
}

/**
 * Remove a tab
 */
export async function removeTab(page: Page, tabId: number): Promise<void> {
  await page.evaluate((id) => {
    return new Promise<void>((resolve) => {
      chrome.tabs.remove(id, () => resolve());
    });
  }, tabId);
}

/**
 * Get all tab groups
 */
export async function getTabGroups(page: Page): Promise<any[]> {
  return await page.evaluate(() => {
    return new Promise<any[]>((resolve) => {
      chrome.tabGroups.query({}, (groups) => {
        resolve(groups);
      });
    });
  });
}

/**
 * Clear extension state (for test cleanup)
 */
export async function clearExtensionState(page: Page): Promise<void> {
  await sendMessageToExtension(page, { action: 'clear' });
  await wait(200);
}
