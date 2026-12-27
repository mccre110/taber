// Playwright E2E tests for user controls (cross-browser)
import { test, expect } from './fixtures';
import {
  wait,
  sendMessageToExtension,
  createTab,
  activateTab,
  removeTab,
  getTabGroups,
  clearExtensionState,
} from './setup';

test.describe('User Controls E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Clear extension state before each test
    await clearExtensionState(page);

    // Ensure auto-grouping is unpaused
    await page.evaluate(() => {
      return chrome.storage.local.set({ autogroupingPaused: false });
    });

    await wait(200);
  });

  test('should pause auto-grouping', async ({ page }) => {
    // Send pause message
    const response = await sendMessageToExtension(page, { action: 'pause' });
    expect(response).toEqual({ success: true });

    // Verify pause state
    const pauseState = await sendMessageToExtension(page, {
      action: 'getPauseState',
    });
    expect(pauseState.isPaused).toBe(true);
  });

  test('should resume auto-grouping', async ({ page }) => {
    // First pause
    await sendMessageToExtension(page, { action: 'pause' });

    // Then unpause
    const response = await sendMessageToExtension(page, {
      action: 'unpause',
    });
    expect(response).toEqual({ success: true });

    // Verify pause state
    const pauseState = await sendMessageToExtension(page, {
      action: 'getPauseState',
    });
    expect(pauseState.isPaused).toBe(false);
  });

  test('should not auto-group tabs when paused', async ({ page }) => {
    // Pause auto-grouping
    await sendMessageToExtension(page, { action: 'pause' });
    await wait(500);

    // Create 4 related tabs
    const tabIds: number[] = [];
    for (let i = 0; i < 4; i++) {
      const tabId = await createTab(page, `https://github.com/repo${i}`, false);
      tabIds.push(tabId);
      await wait(100);
    }

    // Switch between them
    for (const tabId of tabIds) {
      await activateTab(page, tabId);
      await wait(100);
    }

    // Wait to ensure clustering would have run
    await wait(2000);

    // Verify no groups were created
    const groups = await getTabGroups(page);
    expect(groups.length).toBe(0);

    // Clean up
    for (const tabId of tabIds) {
      await removeTab(page, tabId);
    }
  });

  test('should force regroup when paused', async ({ page }) => {
    // Pause auto-grouping
    await sendMessageToExtension(page, { action: 'pause' });

    // Create 4 related tabs
    const tabIds: number[] = [];
    for (let i = 0; i < 4; i++) {
      const tabId = await createTab(
        page,
        `https://github.com/test/repo${i}`,
        false
      );
      tabIds.push(tabId);
      await wait(100);
    }

    // Switch between them
    for (let i = 0; i < 3; i++) {
      for (const tabId of tabIds) {
        await activateTab(page, tabId);
        await wait(50);
      }
    }

    await wait(500);

    // Force regroup
    const response = await sendMessageToExtension(page, {
      action: 'regroup',
    });
    expect(response.success).toBe(true);

    await wait(1000);

    // Verify groups were created despite being paused
    const groups = await getTabGroups(page);
    expect(groups.length).toBeGreaterThan(0);

    // Clean up
    for (const tabId of tabIds) {
      await removeTab(page, tabId);
    }
  });

  test('should ungroup all tabs', async ({ page }) => {
    // Create tabs
    const tabIds: number[] = [];
    for (let i = 0; i < 4; i++) {
      const tabId = await createTab(
        page,
        `https://example.com/page${i}`,
        false
      );
      tabIds.push(tabId);
      await wait(100);
    }

    // Force regroup
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(1000);

    // Verify groups exist
    let groups = await getTabGroups(page);
    const initialGroupCount = groups.length;

    // Ungroup all
    const response = await sendMessageToExtension(page, {
      action: 'ungroupAll',
    });
    expect(response).toEqual({ success: true });

    await wait(500);

    // Verify no groups remain
    groups = await getTabGroups(page);
    expect(groups.length).toBe(0);
    expect(initialGroupCount).toBeGreaterThan(0);

    // Clean up
    for (const tabId of tabIds) {
      await removeTab(page, tabId);
    }
  });

  test('should leave a group the user made', async ({ page }) => {
    await sendMessageToExtension(page, { action: 'pause' });

    const userTabIds: number[] = [];
    for (const path of ['lesson', 'bow']) {
      userTabIds.push(
        await createTab(page, `https://example.com/user/${path}`, false)
      );
      await wait(100);
    }
    const userGroupId = await page.evaluate(async (ids: number[]) => {
      const groupId = await chrome.tabs.group({
        tabIds: ids as [number, ...number[]],
        createProperties: {
          windowId: (await chrome.tabs.get(ids[0])).windowId,
        },
      });
      await chrome.tabGroups.update(groupId, {
        title: 'MY GROUP',
        color: 'red',
      });
      return groupId;
    }, userTabIds);

    const taberTabIds: number[] = [];
    for (let i = 0; i < 4; i++) {
      taberTabIds.push(
        await createTab(page, `https://example.com/page${i}`, false)
      );
      await wait(100);
    }

    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(1000);

    const groupsBefore = await getTabGroups(page);
    expect(groupsBefore.length).toBeGreaterThan(1);

    const response = await sendMessageToExtension(page, {
      action: 'ungroupAll',
    });
    expect(response).toEqual({ success: true });
    await wait(500);

    const groupsAfter = await getTabGroups(page);
    expect(groupsAfter.map((group) => group.id)).toEqual([userGroupId]);
    expect(groupsAfter[0].title).toBe('MY GROUP');

    const remaining = await page.evaluate(async (ids: number[]) => {
      return Promise.all(
        ids.map(async (id) => (await chrome.tabs.get(id)).groupId)
      );
    }, userTabIds);
    expect(remaining).toEqual([userGroupId, userGroupId]);

    for (const tabId of [...userTabIds, ...taberTabIds]) {
      await removeTab(page, tabId);
    }
  });

  test('should resume and group after unpause', async ({ page }) => {
    // Pause
    await sendMessageToExtension(page, { action: 'pause' });

    // Create tabs while paused
    const tabIds: number[] = [];
    for (let i = 0; i < 3; i++) {
      const tabId = await createTab(
        page,
        `https://test.com/article${i}`,
        false
      );
      tabIds.push(tabId);
      await wait(100);
    }

    // Wait - should not group
    await wait(1000);

    let groups = await getTabGroups(page);
    expect(groups.length).toBe(0);

    // Unpause and regroup
    await sendMessageToExtension(page, { action: 'unpause' });
    await sendMessageToExtension(page, { action: 'regroup' });
    await wait(1000);

    // Verify groups were created
    groups = await getTabGroups(page);
    expect(groups.length).toBeGreaterThan(0);

    // Clean up
    for (const tabId of tabIds) {
      await removeTab(page, tabId);
    }
  });
});
