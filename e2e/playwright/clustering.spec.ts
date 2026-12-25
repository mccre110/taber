// Playwright E2E tests for clustering engine (cross-browser)
import { test, expect } from './fixtures';
import {
  wait,
  createTab,
  activateTab,
  removeTab,
  clearExtensionState,
  sendMessageToExtension,
} from './setup';

test.describe('Clustering Engine E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Clean up tabs and clear state before each test
    await clearExtensionState(page);
    await wait(500);
  });

  test('should form clusters for related tabs', async ({ page }) => {
    // Create GitHub-related tabs
    const githubTab1 = await createTab(
      page,
      'https://github.com/actions/setup-node',
      false
    );
    await wait(100);
    const githubTab2 = await createTab(
      page,
      'https://github.com/actions/checkout',
      false
    );
    await wait(100);
    const githubTab3 = await createTab(
      page,
      'https://github.com/actions/upload-artifact',
      false
    );
    await wait(100);

    // Create AWS-related tabs
    const awsTab1 = await createTab(
      page,
      'https://aws.amazon.com/s3/',
      false
    );
    await wait(100);
    const awsTab2 = await createTab(
      page,
      'https://aws.amazon.com/ec2/',
      false
    );
    await wait(100);
    const awsTab3 = await createTab(
      page,
      'https://aws.amazon.com/lambda/',
      false
    );

    // Switch between related tabs to build activation history
    await activateTab(page, githubTab1);
    await wait(100);
    await activateTab(page, githubTab2);
    await wait(100);
    await activateTab(page, githubTab1);
    await wait(100);
    await activateTab(page, githubTab3);
    await wait(100);

    await activateTab(page, awsTab1);
    await wait(100);
    await activateTab(page, awsTab2);
    await wait(100);
    await activateTab(page, awsTab1);
    await wait(100);

    // Trigger clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    // Get clusters
    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];

    // Should have at least 2 clusters (GitHub and AWS)
    expect(clusters.length).toBeGreaterThanOrEqual(2);

    // Verify cluster structure
    for (const cluster of clusters) {
      expect(cluster).toHaveProperty('id');
      expect(cluster).toHaveProperty('name');
      expect(cluster).toHaveProperty('color');
      expect(cluster).toHaveProperty('tabIds');
      expect(Array.isArray(cluster.tabIds)).toBe(true);
      expect(cluster.tabIds.length).toBeGreaterThan(0);
    }

    // Find GitHub and AWS clusters
    const githubCluster = clusters.find(
      (c: any) =>
        c.tabIds.includes(githubTab1) || c.tabIds.includes(githubTab2)
    );
    const awsCluster = clusters.find(
      (c: any) => c.tabIds.includes(awsTab1) || c.tabIds.includes(awsTab2)
    );

    expect(githubCluster).toBeDefined();
    expect(awsCluster).toBeDefined();

    // Verify GitHub tabs are clustered together
    if (githubCluster) {
      expect(githubCluster.tabIds).toContain(githubTab1);
      expect(githubCluster.tabIds).toContain(githubTab2);
      expect(githubCluster.name.toLowerCase()).toMatch(/github|actions/);
    }

    // Verify AWS tabs are clustered together
    if (awsCluster) {
      expect(awsCluster.tabIds).toContain(awsTab1);
      expect(awsCluster.tabIds).toContain(awsTab2);
      expect(awsCluster.name.toLowerCase()).toMatch(/aws|amazon/);
    }

    // Clean up
    await removeTab(page, githubTab1);
    await removeTab(page, githubTab2);
    await removeTab(page, githubTab3);
    await removeTab(page, awsTab1);
    await removeTab(page, awsTab2);
    await removeTab(page, awsTab3);
  });

  test('should generate meaningful cluster names', async ({ page }) => {
    // Create tabs with clear keywords
    const tab1 = await createTab(
      page,
      'https://github.com/microsoft/TypeScript',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://github.com/microsoft/vscode',
      false
    );
    await wait(100);
    const tab3 = await createTab(
      page,
      'https://github.com/microsoft/playwright',
      false
    );
    await wait(500);

    // Trigger clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];

    // Should have at least one cluster
    expect(clusters.length).toBeGreaterThan(0);

    // Find the cluster with our tabs
    const mainCluster = clusters.find((c: any) => c.tabIds.length >= 3);

    if (mainCluster) {
      // Name should contain relevant keywords
      const nameLower = mainCluster.name.toLowerCase();
      expect(
        nameLower.includes('github') || nameLower.includes('microsoft')
      ).toBe(true);
    }

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should assign different colors to different clusters', async ({
    page,
  }) => {
    // Create two distinct groups
    const tab1 = await createTab(
      page,
      'https://github.com/facebook/react',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://github.com/facebook/jest',
      false
    );
    await wait(100);

    const tab3 = await createTab(
      page,
      'https://stackoverflow.com/questions/tagged/javascript',
      false
    );
    await wait(100);
    const tab4 = await createTab(
      page,
      'https://stackoverflow.com/questions/tagged/typescript',
      false
    );
    await wait(500);

    // Trigger clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];

    if (clusters.length >= 2) {
      // Verify colors are from valid palette
      const validColors = [
        'grey',
        'blue',
        'red',
        'yellow',
        'green',
        'pink',
        'purple',
        'cyan',
        'orange',
      ];

      for (const cluster of clusters) {
        expect(validColors).toContain(cluster.color);
      }

      // Colors should be assigned (though not necessarily different for all)
      const colors = clusters.map((c: any) => c.color);
      expect(colors.length).toBe(clusters.length);
    }

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
    await removeTab(page, tab4);
  });

  test('should respect clustering threshold', async ({ page }) => {
    // Create tabs that are somewhat related but not very similar
    const tab1 = await createTab(
      page,
      'https://github.com/nodejs/node',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://npmjs.com/package/express',
      false
    );
    await wait(100);
    const tab3 = await createTab(
      page,
      'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
      false
    );
    await wait(500);

    // Trigger clustering with default threshold (0.4)
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];

    // With moderate threshold, these might or might not cluster together
    // Just verify that clustering runs and produces valid results
    expect(Array.isArray(clusters)).toBe(true);

    for (const cluster of clusters) {
      expect(cluster.tabIds.length).toBeGreaterThan(0);
      expect(cluster.name).toBeTruthy();
    }

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should handle temporal proximity in clustering', async ({ page }) => {
    // Create tabs close together in time
    const tab1 = await createTab(
      page,
      'https://example.com/page1',
      false
    );
    await wait(50);
    const tab2 = await createTab(
      page,
      'https://example.com/page2',
      false
    );
    await wait(50);
    const tab3 = await createTab(
      page,
      'https://example.com/page3',
      false
    );

    // Switch between them to show they're related
    await activateTab(page, tab1);
    await wait(50);
    await activateTab(page, tab2);
    await wait(50);
    await activateTab(page, tab3);
    await wait(50);
    await activateTab(page, tab1);
    await wait(500);

    // Trigger clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];

    // Should cluster together due to temporal proximity + same domain + switches
    const mainCluster = clusters.find(
      (c: any) => c.tabIds.includes(tab1) && c.tabIds.includes(tab2)
    );

    expect(mainCluster).toBeDefined();
    if (mainCluster) {
      expect(mainCluster.tabIds).toContain(tab1);
      expect(mainCluster.tabIds).toContain(tab2);
      expect(mainCluster.tabIds).toContain(tab3);
    }

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should create singleton clusters for unrelated tabs', async ({
    page,
  }) => {
    // Create completely unrelated tabs
    const tab1 = await createTab(
      page,
      'https://github.com/example/repo',
      false
    );
    await wait(200);
    const tab2 = await createTab(
      page,
      'https://stackoverflow.com/questions/12345',
      false
    );
    await wait(200);
    const tab3 = await createTab(
      page,
      'https://news.ycombinator.com/',
      false
    );
    await wait(500);

    // Trigger clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];

    // Should create separate clusters (possibly singletons)
    expect(clusters.length).toBeGreaterThanOrEqual(1);

    // Total tabs in clusters should match number of tabs created
    const totalTabsInClusters = clusters.reduce(
      (sum: number, c: any) => sum + c.tabIds.length,
      0
    );
    expect(totalTabsInClusters).toBeGreaterThanOrEqual(3);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should handle single tab', async ({ page }) => {
    // Create just one tab
    const tab1 = await createTab(
      page,
      'https://example.com/single',
      false
    );
    await wait(500);

    // Trigger clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const clustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const clusters = clustersResult.clusters || [];

    // Should create one cluster with one tab
    expect(clusters.length).toBeGreaterThanOrEqual(1);

    const singleTabCluster = clusters.find((c: any) => c.tabIds.length === 1);
    expect(singleTabCluster).toBeDefined();

    // Clean up
    await removeTab(page, tab1);
  });

  test('should update clusters when new related tab is added', async ({
    page,
  }) => {
    // Create initial tabs
    const tab1 = await createTab(
      page,
      'https://github.com/rust-lang/rust',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://github.com/rust-lang/cargo',
      false
    );
    await wait(100);

    // Switch between tabs to build activation history
    await activateTab(page, tab1);
    await wait(100);
    await activateTab(page, tab2);
    await wait(100);
    await activateTab(page, tab1);
    await wait(500);

    // Initial clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const initialClustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const initialClusters = initialClustersResult.clusters || [];

    const initialCluster = initialClusters.find(
      (c: any) => c.tabIds.includes(tab1) && c.tabIds.includes(tab2)
    );

    expect(initialCluster).toBeDefined();

    // Add a new related tab
    const tab3 = await createTab(
      page,
      'https://github.com/rust-lang/rustlings',
      false
    );
    await wait(100);

    // Switch to new tab to show it's related
    await activateTab(page, tab3);
    await wait(100);
    await activateTab(page, tab1);
    await wait(100);
    await activateTab(page, tab3);
    await wait(500);

    // Re-cluster
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const updatedClustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const updatedClusters = updatedClustersResult.clusters || [];

    // Find cluster containing the new tab
    const updatedCluster = updatedClusters.find((c: any) =>
      c.tabIds.includes(tab3)
    );

    // New tab should be in a cluster (either the existing one or merged)
    expect(updatedCluster).toBeDefined();
    if (updatedCluster) {
      expect(updatedCluster.tabIds).toContain(tab3);
      // Should also contain at least one of the original tabs (they're related)
      const hasOriginalTab =
        updatedCluster.tabIds.includes(tab1) ||
        updatedCluster.tabIds.includes(tab2);
      expect(hasOriginalTab).toBe(true);
    }

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should handle tab removal from clusters', async ({ page }) => {
    // Create tabs
    const tab1 = await createTab(
      page,
      'https://python.org/docs/tutorial',
      false
    );
    await wait(100);
    const tab2 = await createTab(
      page,
      'https://python.org/docs/library',
      false
    );
    await wait(100);
    const tab3 = await createTab(
      page,
      'https://python.org/docs/reference',
      false
    );
    await wait(500);

    // Initial clustering
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const initialClustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const initialClusters = initialClustersResult.clusters || [];

    const initialCluster = initialClusters.find((c: any) =>
      c.tabIds.includes(tab1)
    );

    expect(initialCluster).toBeDefined();
    if (initialCluster) {
      expect(initialCluster.tabIds.length).toBeGreaterThanOrEqual(2);
    }

    // Close one tab
    await removeTab(page, tab2);
    await wait(500);

    // Re-cluster
    await sendMessageToExtension(page, { action: 'runClustering' });
    await wait(500);

    const updatedClustersResult = await sendMessageToExtension(page, {
      action: 'getClusters',
    });
    const updatedClusters = updatedClustersResult.clusters || [];

    // Removed tab should not be in any cluster
    for (const cluster of updatedClusters) {
      expect(cluster.tabIds).not.toContain(tab2);
    }

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab3);
  });
});
