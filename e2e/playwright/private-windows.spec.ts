// Private windows in a real browser with the extension allowed in them: their
// tabs are grouped, but nothing about them reaches storage.local (cross-browser)
import http from 'http';
import type { AddressInfo } from 'net';
import { test, expect } from './fixtures';
import {
  wait,
  sendMessageToExtension,
  createTab,
  clearExtensionState,
} from './setup';

type Page = Parameters<typeof sendMessageToExtension>[0];

const PRIVATE_DATA = /quokka|zanzibar/i;

const storedOnDisk = (page: Page) =>
  page.evaluate(() => chrome.storage.local.get());

const openWindow = (page: Page, urls: string[], incognito: boolean) =>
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
        const title = decodeURIComponent(
          new URL(urls[index]).pathname.slice(1)
        );
        while ((await chrome.tabs.get(id!)).title !== title) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      return { windowId, tabIds: tabs.map((tab) => tab.id!) };
    },
    { urls, incognito }
  );

const openPrivateWindow = (page: Page, urls: string[]) =>
  openWindow(page, urls, true);

const groupsIn = (page: Page, windowId: number) =>
  page.evaluate(
    async (id: number) => chrome.tabGroups.query({ windowId: id }),
    windowId
  );

test.describe('Private windows E2E', () => {
  test.use({ allowPrivate: true });

  let server: http.Server;
  let site: string;

  test.beforeAll(async () => {
    server = http.createServer((request, response) => {
      const title = decodeURIComponent(request.url!.slice(1));
      response.setHeader('Content-Type', 'text/html');
      response.end(`<title>${title}</title>`);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    site = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(() => {
    server.close();
  });

  test.beforeEach(async ({ page }) => {
    await clearExtensionState(page);
    await wait(500);
  });

  test('should group private tabs without storing them', async ({ page }) => {
    for (const title of ['Falcon Migration Guide', 'Falcon Migration Map']) {
      await createTab(page, `${site}/${encodeURIComponent(title)}`, false);
    }
    const opened = await openPrivateWindow(page, [
      `${site}/${encodeURIComponent('Quokka Clinic Zanzibar')}`,
      `${site}/${encodeURIComponent('Quokka Clinic Zanzibar Prices')}`,
    ]);
    await sendMessageToExtension(page, { action: 'regroup' });

    const groups = await groupsIn(page, opened.windowId);
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toMatch(PRIVATE_DATA);

    const stored = await storedOnDisk(page);
    expect(JSON.stringify(stored)).not.toMatch(PRIVATE_DATA);
    const storedTabIds = stored.clusterState.flatMap(
      (cluster: { tabIds: number[] }) => cluster.tabIds
    );
    expect(storedTabIds.length).toBeGreaterThan(0);
    for (const tabId of opened.tabIds) {
      expect(storedTabIds).not.toContain(tabId);
    }
  });

  for (const [kind, incognito] of [
    ['private', true],
    ['normal', false],
  ] as const) {
    const other = incognito ? 'normal' : 'private';

    test(`should add a ${kind} tab to its group while a ${other} window is in front`, async ({
      page,
    }) => {
      const titles = [
        'Quokka Clinic Zanzibar',
        'Quokka Clinic Zanzibar Prices',
      ];
      const urls = titles.map(
        (title) => `${site}/${encodeURIComponent(title)}`
      );
      const { windowId, tabIds } = await openWindow(page, urls, incognito);
      await sendMessageToExtension(page, { action: 'regroup' });
      const [group] = await groupsIn(page, windowId);
      expect(group).toBeDefined();

      // The new window opens in front.
      const inFront = await openWindow(page, [], !incognito);
      const newTabId = await page.evaluate(
        async ({ windowId, url }: { windowId: number; url: string }) => {
          const { id } = await chrome.tabs.create({
            windowId,
            url,
            active: false,
          });
          while (!(await chrome.tabs.get(id!)).title?.startsWith('Quokka')) {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          return id!;
        },
        {
          windowId,
          url: `${site}/${encodeURIComponent('Quokka Clinic Zanzibar Hours')}`,
        }
      );
      const focused = await page.evaluate(
        async (id: number) => (await chrome.windows.get(id)).focused,
        inFront.windowId
      );
      expect(focused).toBe(true);
      await sendMessageToExtension(page, { action: 'regroup' });

      const tabs = await page.evaluate(
        async (ids: number[]) =>
          (await Promise.all(ids.map((id) => chrome.tabs.get(id)))).map(
            ({ groupId, windowId }) => ({ groupId, windowId })
          ),
        [...tabIds, newTabId]
      );
      expect(tabs).toEqual(tabs.map(() => ({ groupId: group.id, windowId })));
      if (incognito) {
        const stored = await storedOnDisk(page);
        expect(JSON.stringify(stored)).not.toMatch(PRIVATE_DATA);
      }
    });
  }

  test('should not save a private group', async ({ page }) => {
    const opened = await openPrivateWindow(page, [
      `${site}/${encodeURIComponent('Quokka Clinic Zanzibar')}`,
      `${site}/${encodeURIComponent('Quokka Clinic Zanzibar Prices')}`,
    ]);
    await sendMessageToExtension(page, { action: 'regroup' });
    const [group] = await groupsIn(page, opened.windowId);

    const response = await sendMessageToExtension(page, {
      action: 'minimizeGroup',
      groupId: group.id,
    });
    expect(JSON.stringify(await storedOnDisk(page))).not.toMatch(PRIVATE_DATA);
    expect(response.success).toBe(false);
    expect(await groupsIn(page, opened.windowId)).toHaveLength(1);

    await page.evaluate(
      async (id: number) => chrome.windows.remove(id),
      opened.windowId
    );
    await wait(1500);
    expect(JSON.stringify(await storedOnDisk(page))).not.toMatch(PRIVATE_DATA);
  });

  test('should embed private titles in their own batches', async ({ page }) => {
    // Messages for the title model page also reach other extension pages.
    await page.evaluate(() => {
      (window as any).batches = [];
      chrome.runtime.onMessage.addListener((message: any) => {
        if (message?.target === 'taber-offscreen') {
          (window as any).batches.push(message.texts);
        }
      });
    });
    for (const title of ['Falcon Migration Guide', 'Falcon Migration Map']) {
      await createTab(page, `${site}/${encodeURIComponent(title)}`, false);
    }
    await openPrivateWindow(page, [
      `${site}/${encodeURIComponent('Quokka Clinic Zanzibar')}`,
      `${site}/${encodeURIComponent('Quokka Clinic Zanzibar Prices')}`,
    ]);
    await sendMessageToExtension(page, { action: 'regroup' });

    const batches: string[][] = await page.evaluate(
      () => (window as any).batches
    );
    const sent = batches.flat().join();
    expect(sent).toContain('Falcon');
    expect(sent).toMatch(PRIVATE_DATA);
    for (const batch of batches) {
      const text = batch.join();
      expect(text.includes('Falcon') && PRIVATE_DATA.test(text)).toBe(false);
    }
  });
});
