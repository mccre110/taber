// Usage data in a real browser: off by default, counts only the user's changes,
// and leaves nothing behind when turned off (cross-browser)
import { test, expect } from './fixtures';
import {
  wait,
  sendMessageToExtension,
  createTab,
  clearExtensionState,
} from './setup';

type Page = Parameters<typeof sendMessageToExtension>[0];

const storedKeys = (page: Page) =>
  page.evaluate(async () => [
    ...Object.keys(await chrome.storage.local.get()),
    ...Object.keys(await chrome.storage.session.get()),
  ]);

const report = async (page: Page) =>
  (await sendMessageToExtension(page, { action: 'getUsageData' })).usageData;

test.describe('Usage data E2E', () => {
  test.beforeEach(async ({ page }) => {
    await clearExtensionState(page);
    await wait(500);
  });

  test('should count corrections only while on', async ({ page }) => {
    const tabIds: number[] = [];
    for (const path of ['vscode', 'vscode/issues', 'vscode/pulls']) {
      tabIds.push(
        await createTab(page, `https://github.com/microsoft/${path}`, false)
      );
    }
    await wait(1000);

    await sendMessageToExtension(page, { action: 'regroup' });
    expect(await report(page)).toEqual({ enabled: false, report: null });
    expect(await storedKeys(page)).not.toContain('usageData');

    await sendMessageToExtension(page, {
      action: 'setUsageData',
      enabled: true,
    });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(1500);
    const untouched = (await report(page)).report;
    expect(untouched).toMatchObject({
      regroups: '1-2',
      tabsMovedOut: '0',
      tabsMovedIn: '0',
      groupsRenamed: '0',
      groupsUngrouped: '0',
    });

    const groupId = await page.evaluate(
      async (tabId: number) => (await chrome.tabs.get(tabId)).groupId,
      tabIds[0]
    );
    expect(groupId).toBeGreaterThan(-1);
    await page.evaluate(async (id: number) => {
      await chrome.tabGroups.update(id, { title: 'Private name' });
    }, groupId);
    await page.evaluate(async (tabId: number) => {
      await chrome.tabs.ungroup(tabId);
    }, tabIds[0]);
    await wait(1500);

    const corrected = (await report(page)).report;
    expect(corrected).toMatchObject({
      tabsMovedOut: '1-2',
      groupsRenamed: '1-2',
      groupsUngrouped: '0',
    });
    expect(JSON.stringify(corrected)).not.toMatch(/private|github|microsoft/i);

    await sendMessageToExtension(page, {
      action: 'setUsageData',
      enabled: false,
    });
    const keys = await storedKeys(page);
    expect(keys).not.toContain('usageData');
    expect(keys).not.toContain('usageDataSession');
  });
});
