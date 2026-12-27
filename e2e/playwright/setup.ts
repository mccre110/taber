// Playwright setup utilities for extension E2E testing
import { BrowserContext, Page } from '@playwright/test';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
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

/** Serves a page for every path, titled by `?title=` or else by the path. */
export async function startTitleServer(): Promise<{
  site: string;
  /** Titles of the pages that were loaded, in order. */
  loaded: string[];
  close: () => void;
}> {
  const loaded: string[] = [];
  const server = http.createServer((request, response) => {
    const { pathname, searchParams } = new URL(
      request.url!,
      'http://localhost'
    );
    const title =
      searchParams.get('title') ?? decodeURIComponent(pathname.slice(1));
    if (pathname !== '/favicon.ico') {
      loaded.push(title);
    }
    response.setHeader('Content-Type', 'text/html');
    // A cached page would load without being counted in `loaded`.
    response.setHeader('Cache-Control', 'no-store');
    response.end(`<meta charset="utf-8"><title>${title}</title>`);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return {
    site: `http://localhost:${port}`,
    loaded,
    close: () => server.close(),
  };
}

/** Opens a window, and waits until each page has the title in its address. */
export const openWindow = (
  page: ExtensionPage,
  urls: string[],
  incognito: boolean
) =>
  page.evaluate(
    async ({ urls, incognito }: { urls: string[]; incognito: boolean }) => {
      const created = await chrome.windows.create({ incognito });
      const windowId = created!.id!;
      const tabs = [];
      for (const url of urls) {
        tabs.push(await chrome.tabs.create({ windowId, url }));
      }
      // Firefox can report a tab as complete while its title is still the URL.
      for (const [index, { id }] of tabs.entries()) {
        const { pathname, searchParams } = new URL(urls[index]);
        const title =
          searchParams.get('title') ?? decodeURIComponent(pathname.slice(1));
        while ((await chrome.tabs.get(id!)).title !== title) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      return { windowId, tabIds: tabs.map((tab) => tab.id!) };
    },
    { urls, incognito }
  );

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
