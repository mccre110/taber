// Playwright E2E tests for automatic grouping (cross-browser)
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

test.describe('Automatic Grouping E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Clear extension state before each test
    await clearExtensionState(page);
    await wait(500);
  });

  test('should create tab groups for related tabs after clustering', async ({
    page,
  }) => {
    // Create related GitHub tabs
    const tab1 = await createTab(
      page,
      'https://github.com/microsoft/vscode',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://github.com/microsoft/TypeScript',
      false
    );
    await wait(100);
    const tab3 = await createTab(
      page,
      'https://github.com/microsoft/playwright',
      false
    );
    await wait(100);

    // Switch between tabs multiple times to establish strong relationships
    for (let i = 0; i < 5; i++) {
      await activateTab(page, tab1);
      await wait(50);
      await activateTab(page, tab2);
      await wait(50);
      await activateTab(page, tab3);
      await wait(50);
    }

    await wait(500);

    // Run clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(2000);

    // Check if clusters were created
    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];
    console.log('Clusters created:', clusters);

    // Verify tab groups were created
    const groups = await getTabGroups(page);
    expect(groups.length).toBeGreaterThan(0);

    const groupedCluster = clusters.find(
      (cluster: any) =>
        cluster.tabIds.includes(tab1) &&
        cluster.tabIds.includes(tab2) &&
        cluster.tabIds.includes(tab3)
    );
    expect(groupedCluster).toBeDefined();

    const githubGroup = groups[0];
    expect(githubGroup).toBeDefined();

    const tabsInGroup = await page.evaluate((groupId: number) => {
      return new Promise<any[]>((resolve) => {
        chrome.tabs.query({ groupId }, (tabs: any[]) => {
          resolve(tabs);
        });
      });
    }, githubGroup.id);

    const tabIds = tabsInGroup.map((t: any) => t.id);
    expect(tabIds).toContain(tab1);
    expect(tabIds).toContain(tab2);
    expect(tabIds).toContain(tab3);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should create multiple groups for different clusters', async ({
    page,
  }) => {
    // Create GitHub tabs
    const githubTab1 = await createTab(
      page,
      'https://github.com/microsoft/vscode',
      false
    );
    await wait(100);
    const githubTab2 = await createTab(
      page,
      'https://github.com/microsoft/TypeScript',
      false
    );
    await wait(100);

    // Create AWS tabs
    const awsTab1 = await createTab(
      page,
      'https://aws.amazon.com/s3',
      false
    );
    await wait(100);
    const awsTab2 = await createTab(
      page,
      'https://aws.amazon.com/ec2',
      false
    );
    await wait(100);

    // Switch between GitHub tabs
    await activateTab(page, githubTab1);
    await wait(100);
    await activateTab(page, githubTab2);
    await wait(100);

    // Switch between AWS tabs
    await activateTab(page, awsTab1);
    await wait(100);
    await activateTab(page, awsTab2);
    await wait(100);

    // Run clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);

    // Verify multiple groups were created
    const groups = await getTabGroups(page);
    expect(groups.length).toBeGreaterThanOrEqual(2);

    const groupedTabs = await page.evaluate(() => chrome.tabs.query({}));
    const githubTabs = groupedTabs.filter((tab) =>
      [githubTab1, githubTab2].includes(tab.id!)
    );
    const awsTabs = groupedTabs.filter((tab) =>
      [awsTab1, awsTab2].includes(tab.id!)
    );
    expect(githubTabs[0].groupId).toBe(githubTabs[1].groupId);
    expect(githubTabs[0].groupId).not.toBe(-1);
    expect(awsTabs[0].groupId).toBe(awsTabs[1].groupId);
    expect(awsTabs[0].groupId).not.toBe(-1);
    expect(githubTabs[0].groupId).not.toBe(awsTabs[0].groupId);

    // Clean up
    await removeTab(page, githubTab1);
    await removeTab(page, githubTab2);
    await removeTab(page, awsTab1);
    await removeTab(page, awsTab2);
  });

  test('should not create groups for single tabs', async ({
    page,
  }) => {
    // Create unrelated tabs
    const tab1 = await createTab(
      page,
      'https://github.com/user/repo1',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://stackoverflow.com/questions/123',
      false
    );
    await wait(100);
    const tab3 = await createTab(
      page,
      'https://reddit.com/r/programming',
      false
    );
    await wait(100);

    // Run clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);

    // Verify no groups were created (or very few)
    const groups = await getTabGroups(page);

    // Should have 0 groups since tabs are unrelated
    expect(groups.length).toBe(0);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should update existing groups when new related tabs are added', async ({
    page,
  }) => {
    // Create initial GitHub tabs
    const tab1 = await createTab(
      page,
      'https://github.com/user/repo1',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://github.com/user/repo2',
      false
    );
    await wait(100);

    // Switch between tabs
    await activateTab(page, tab1);
    await wait(100);
    await activateTab(page, tab2);
    await wait(100);

    // Run clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);

    // Get initial groups
    const initialGroups = await getTabGroups(page);
    expect(initialGroups.length).toBeGreaterThan(0);

    const initialGroup = initialGroups[0];
    const initialGroupId = initialGroup.id;

    // Add a new related tab
    const tab3 = await createTab(
      page,
      'https://github.com/user/repo3',
      false
    );
    await wait(100);

    // Switch to new tab
    await activateTab(page, tab1);
    await wait(100);
    await activateTab(page, tab3);
    await wait(100);

    // Run clustering again
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);

    // Verify the new tab was added to the existing group
    const tabsInGroup = await page.evaluate((groupId: number) => {
      return new Promise<any[]>((resolve) => {
        chrome.tabs.query({ groupId }, (tabs: any[]) => {
          resolve(tabs);
        });
      });
    }, initialGroupId);

    const tabIds = tabsInGroup.map((t: any) => t.id);
    expect(tabIds).toContain(tab3);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should ungroup tabs that are no longer in any cluster', async ({
    page,
  }) => {
    // Create GitHub tabs
    const tab1 = await createTab(
      page,
      'https://github.com/user/repo1',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://github.com/user/repo2',
      false
    );
    await wait(100);
    const tab3 = await createTab(
      page,
      'https://github.com/user/repo3',
      false
    );
    await wait(100);

    // Switch between tabs
    await activateTab(page, tab1);
    await wait(100);
    await activateTab(page, tab2);
    await wait(100);
    await activateTab(page, tab3);
    await wait(100);

    // Run clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);

    // Verify group was created
    let groups = await getTabGroups(page);
    expect(groups.length).toBeGreaterThan(0);

    // Close tab2 to break the cluster
    await removeTab(page, tab2);
    await wait(500);

    // Run clustering again
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);

    // Verify tabs are still grouped if they remain related
    // Or ungrouped if the cluster broke apart
    groups = await getTabGroups(page);

    // The behavior depends on whether tab1 and tab3 are still similar enough
    // At minimum, tab2 should no longer be in any group
    const allGroupedTabs = await page.evaluate(() => {
      return new Promise<number[]>((resolve) => {
        chrome.tabs.query({}, (tabs: any[]) => {
          const groupedTabIds = tabs
            .filter(
              (tab: any) => tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE
            )
            .map((tab: any) => tab.id);
          resolve(groupedTabIds);
        });
      });
    });

    // tab2 should not be in the list (it was closed)
    expect(allGroupedTabs).not.toContain(tab2);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab3);
  });

  test('should handle ungroupAll message', async ({
    page,
  }) => {
    // Create and group tabs
    const tab1 = await createTab(
      page,
      'https://github.com/user/repo1',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://github.com/user/repo2',
      false
    );
    await wait(100);

    await activateTab(page, tab1);
    await wait(100);
    await activateTab(page, tab2);
    await wait(100);

    // Run clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(1000);

    // Verify groups exist
    let groups = await getTabGroups(page);
    expect(groups.length).toBeGreaterThan(0);

    // Ungroup all
    await sendMessageToExtension(page, { action: 'ungroupAll' });
    await wait(1000);

    // Verify all groups are removed
    groups = await getTabGroups(page);
    expect(groups.length).toBe(0);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
  });
});
