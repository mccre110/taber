// Playwright setup utilities for extension E2E testing
import { BrowserContext, Page } from '@playwright/test';
import fs from 'fs';
import type { SeleniumPage } from './selenium-page';

type ExtensionPage = Page | SeleniumPage;

export async function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function builtPopupPath(browser: 'chrome' | 'firefox'): string {
  const manifestPath =
    browser === 'firefox'
      ? 'dist/firefox/manifest.json'
      : 'dist/chrome/manifest.json';
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    action?: { default_popup?: string };
  };
  return manifest.action?.default_popup || 'popup.html';
}

export async function sendMessageToExtension(
  page: ExtensionPage,
  message: Record<string, unknown>
): Promise<any> {
  return page.evaluate((msg) => chrome.runtime.sendMessage(msg), message);
}

export async function createTab(
  page: ExtensionPage,
  url: string,
  active: boolean = true
): Promise<number> {
  const tabId = await page.evaluate(
    ({ url, active }) =>
      new Promise<number>((resolve, reject) => {
        chrome.tabs.create({ url, active }, (tab) => {
          if (chrome.runtime.lastError || tab.id === undefined) {
            reject(
              new Error(
                chrome.runtime.lastError?.message || 'tab create failed'
              )
            );
            return;
          }
          resolve(tab.id);
        });
      }),
    { url, active }
  );

  await page.evaluate(async (id) => {
    const start = Date.now();
    while (Date.now() - start < 15000) {
      const tab = await chrome.tabs.get(id);
      if (tab.status === 'complete') {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }, tabId);

  return tabId;
}

export async function activateTab(
  page: ExtensionPage,
  tabId: number
): Promise<void> {
  await page.evaluate((id) => chrome.tabs.update(id, { active: true }), tabId);
}

export async function removeTab(
  page: ExtensionPage,
  tabId: number
): Promise<void> {
  await page.evaluate(async (id) => {
    try {
      await chrome.tabs.remove(id);
    } catch {
      // Tab may already be closed.
    }
  }, tabId);
}

export async function getTabGroups(
  page: ExtensionPage
): Promise<chrome.tabGroups.TabGroup[]> {
  return page.evaluate(() => chrome.tabGroups.query({}));
}

export async function closeExtraTabs(page: ExtensionPage): Promise<void> {
  await page.evaluate(async () => {
    const current = await chrome.tabs.getCurrent();
    const tabs = await chrome.tabs.query({});
    const extras = tabs
      .map((tab) => tab.id)
      .filter((id): id is number => id !== undefined && id !== current?.id);
    if (extras.length > 0) {
      await chrome.tabs.remove(extras);
    }
  });
}

export async function clearExtensionState(page: ExtensionPage): Promise<void> {
  await sendMessageToExtension(page, { action: 'unpause' });
  await sendMessageToExtension(page, { action: 'ungroupAll' });
  await sendMessageToExtension(page, { action: 'clear' });
  await page.evaluate(() => chrome.storage.local.clear());
  await closeExtraTabs(page);
  await wait(200);
}

/** Puts the background worker to sleep, as the browser does after a while idle. */
export async function stopWorker(page: ExtensionPage): Promise<void> {
  if (!('context' in page)) {
    await page.stopBackground();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const workers = async () =>
    (await cdp.send('Target.getTargets')).targetInfos.filter(
      ({ type }) => type === 'service_worker'
    );
  for (const { targetId } of await workers()) {
    await cdp.send('Target.closeTarget', { targetId });
  }
  while ((await workers()).length > 0) await wait(50);
  await cdp.detach();
}

export async function closeBrowser(context: BrowserContext): Promise<void> {
  await context.close();
}
