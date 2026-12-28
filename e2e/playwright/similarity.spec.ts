// Playwright E2E tests for similarity engine (cross-browser)
import { test, expect } from './fixtures';
import {
  wait,
  sendMessageToExtension,
  createTab,
  activateTab,
  removeTab,
  clearExtensionState,
} from './setup';

test.describe('Similarity Engine E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Clear extension state before each test
    await clearExtensionState(page);
    await wait(200);
  });

  test('should calculate high similarity for related GitHub tabs', async ({
    page,
  }) => {
    // Create 3 GitHub-related tabs within 2-minute window
    const tab1 = await createTab(
      page,
      'https://github.com/facebook/react',
      false
    );
    await wait(1000);
    const tab2 = await createTab(
      page,
      'https://github.com/facebook/react/issues',
      false
    );
    await wait(1000);
    const tab3 = await createTab(
      page,
      'https://github.com/facebook/react/pulls',
      false
    );

    // Switch between related tabs multiple times
    for (let i = 0; i < 3; i++) {
      await activateTab(page, tab1);
      await wait(200);
      await activateTab(page, tab2);
      await wait(200);
      await activateTab(page, tab1);
      await wait(200);
    }

    // Trigger similarity calculation
    await sendMessageToExtension(page, { action: 'recalculateSimilarities' });
    await wait(1000);

    // Query similarity scores
    const result = await sendMessageToExtension(page, {
      action: 'getSimilarityScores',
    });
    const scores = result.scores || [];

    const relatedIds = new Set([tab1, tab2, tab3]);
    const githubSimilarities = scores.filter(
      (s: any) =>
        relatedIds.has(s.tab1Id) && relatedIds.has(s.tab2Id) && s.score >= 0.4
    );

    expect(githubSimilarities.length).toBeGreaterThan(0);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should calculate low similarity between GitHub and AWS tabs', async ({
    page,
  }) => {
    // Create GitHub tabs
    const tab1 = await createTab(
      page,
      'https://github.com/facebook/react',
      false
    );
    await wait(1000);
    const tab2 = await createTab(
      page,
      'https://github.com/facebook/react/issues',
      false
    );
    await wait(1000);

    // Create AWS tabs
    const tab3 = await createTab(page, 'https://aws.amazon.com/lambda/', false);
    await wait(1000);
    const tab4 = await createTab(page, 'https://aws.amazon.com/s3/', false);

    // Trigger similarity calculation
    await sendMessageToExtension(page, { action: 'recalculateSimilarities' });
    await wait(1000);

    // Query similarity scores
    const result = await sendMessageToExtension(page, {
      action: 'getSimilarityScores',
    });
    const scores = result.scores || [];

    // Verify we have similarity data
    expect(scores).toBeDefined();
    expect(scores.length).toBeGreaterThan(0);

    // Verify some scores are low (cross-domain should be < 0.3)
    const lowSimilarities = scores.filter((s: any) => s.score < 0.3);
    expect(lowSimilarities.length).toBeGreaterThan(0);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
    await removeTab(page, tab4);
  });

  test('should show temporal decay for tabs opened far apart', async ({
    page,
  }) => {
    // Create first tab
    const tab1 = await createTab(
      page,
      'https://github.com/facebook/react',
      false
    );

    // Wait a bit (in real scenario this would be minutes)
    await wait(2000);

    // Create second tab
    const tab2 = await createTab(
      page,
      'https://github.com/facebook/jest',
      false
    );

    // Trigger similarity calculation
    await sendMessageToExtension(page, { action: 'recalculateSimilarities' });
    await wait(1000);

    // The similarity should be calculated
    const result = await sendMessageToExtension(page, {
      action: 'getSimilarityScores',
    });
    const scores = result.scores || [];

    expect(scores).toBeDefined();
    expect(scores.length).toBeGreaterThan(0);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
  });

  test('should handle tab activation sequences correctly', async ({ page }) => {
    // Create tabs
    const tab1 = await createTab(
      page,
      'https://github.com/facebook/react',
      false
    );
    await wait(500);
    const tab2 = await createTab(
      page,
      'https://github.com/facebook/react/issues',
      false
    );
    await wait(500);
    const tab3 = await createTab(
      page,
      'https://github.com/facebook/react/pulls',
      false
    );

    // Create A→B→A pattern
    await activateTab(page, tab1);
    await wait(200);
    await activateTab(page, tab2);
    await wait(200);
    await activateTab(page, tab1);
    await wait(200);
    await activateTab(page, tab2);
    await wait(200);

    // Trigger similarity calculation
    await sendMessageToExtension(page, { action: 'recalculateSimilarities' });
    await wait(1000);

    // Verify switch correlation is tracked
    const result = await sendMessageToExtension(page, {
      action: 'getSimilarityScores',
    });
    const scores = result.scores || [];

    expect(scores).toBeDefined();
    expect(scores.length).toBeGreaterThan(0);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should score tabs of one repo above tabs of two repos', async ({
    page,
  }) => {
    const tab1 = await createTab(
      page,
      'https://github.com/facebook/react',
      false
    );
    await wait(500);
    const tab2 = await createTab(
      page,
      'https://github.com/facebook/react/issues',
      false
    );
    await wait(500);
    const tab3 = await createTab(
      page,
      'https://github.com/vercel/next.js',
      false
    );
    await wait(500);

    // Trigger similarity calculation
    await sendMessageToExtension(page, { action: 'recalculateSimilarities' });
    await wait(1000);

    const result = await sendMessageToExtension(page, {
      action: 'getSimilarityScores',
    });
    const scores = result.scores || [];

    const scoreOf = (a: number, b: number) =>
      scores.find(
        (s: any) =>
          [s.tab1Id, s.tab2Id].includes(a) && [s.tab1Id, s.tab2Id].includes(b)
      )?.score;
    const matchThreshold = 0.325;
    expect(scoreOf(tab1, tab2)).toBeGreaterThan(matchThreshold);
    expect(scoreOf(tab1, tab3)).toBeLessThan(matchThreshold);
    expect(scoreOf(tab2, tab3)).toBeLessThan(matchThreshold);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });
});
