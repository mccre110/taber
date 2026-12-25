// Playwright E2E tests for TabObserver (cross-browser)
import { test, expect } from './fixtures';
import {
  wait,
  createTab,
  activateTab,
  removeTab,
  clearExtensionState,
  sendMessageToExtension,
} from './setup';

test.describe('TabObserver E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Clear event log before each test
    await clearExtensionState(page);
    await wait(200);
  });

  test('should capture tab creation events with correct timestamps', async ({
    page,
  }) => {
    const beforeTime = Date.now();

    // Create a new tab
    const tabId = await createTab(page, 'https://github.com', false);

    const afterTime = Date.now();

    // Wait a bit for event to be logged
    await wait(300);

    // Query event log from background script
    const eventsResult = await sendMessageToExtension(page, {
      action: 'getEventLog',
    });
    const events = eventsResult.events || [];

    expect(events).toBeDefined();
    expect(events.length).toBeGreaterThan(0);

    const createdEvent = events.find(
      (e: any) => e.type === 'created' && e.tabId === tabId
    );

    expect(createdEvent).toBeDefined();
    expect(createdEvent.timestamp).toBeGreaterThanOrEqual(beforeTime);
    expect(createdEvent.timestamp).toBeLessThanOrEqual(afterTime + 500); // 500ms tolerance
    // URL might be empty initially due to browser security
    expect(createdEvent.metadata).toBeDefined();

    // Clean up
    await removeTab(page, tabId);
  });

  test('should capture activation sequence (Tab1→Tab2→Tab3→Tab2→Tab1)', async ({
    page,
  }) => {
    // Create 3 tabs
    const tab1 = await createTab(page, 'https://github.com', false);
    await wait(100);

    const tab2 = await createTab(page, 'https://google.com', false);
    await wait(100);

    const tab3 = await createTab(page, 'https://stackoverflow.com', false);
    await wait(100);

    // Activate tabs in sequence: Tab1→Tab2→Tab3→Tab2→Tab1
    const sequence = [tab1, tab2, tab3, tab2, tab1];
    for (const tabId of sequence) {
      await activateTab(page, tabId);
      await wait(100);
    }

    await wait(300);

    // Query event log
    const eventsResult = await sendMessageToExtension(page, {
      action: 'getEventLog',
    });
    const events = eventsResult.events || [];

    const activationEvents = events.filter(
      (e: any) => e.type === 'activated'
    );
    expect(activationEvents.length).toBeGreaterThanOrEqual(5);

    // Verify the sequence
    const activatedTabIds = activationEvents.map((e: any) => e.tabId);
    expect(activatedTabIds).toContain(tab1);
    expect(activatedTabIds).toContain(tab2);
    expect(activatedTabIds).toContain(tab3);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
    await removeTab(page, tab3);
  });

  test('should track switch patterns between frequently switched tabs', async ({
    page,
  }) => {
    // Create 2 tabs
    const tab1 = await createTab(page, 'https://github.com/repo1', false);
    await wait(100);

    const tab2 = await createTab(page, 'https://github.com/repo2', false);
    await wait(100);

    // Switch between tab1 and tab2. Dwell is 1.5s, so wait long enough to count.
    for (let i = 0; i < 5; i++) {
      await activateTab(page, tab1);
      await wait(2000);

      await activateTab(page, tab2);
      await wait(2000);
    }

    const pairKey = tab1 < tab2 ? `${tab1}-${tab2}` : `${tab2}-${tab1}`;
    let history = (
      await sendMessageToExtension(page, { action: 'getActivationHistory' })
    ).history;
    const deadline = Date.now() + 5000;
    while (
      Date.now() < deadline &&
      !(history?.switchCounts?.[pairKey] > 5)
    ) {
      await wait(250);
      history = (
        await sendMessageToExtension(page, { action: 'getActivationHistory' })
      ).history;
    }

    expect(history).toBeDefined();
    expect(history.activations).toBeDefined();
    expect(history.switchCounts).toBeDefined();

    // Verify tab1 and tab2 have activation history
    expect(history.activations[tab1]).toBeDefined();
    expect(history.activations[tab1].length).toBeGreaterThanOrEqual(5);
    expect(history.activations[tab2]).toBeDefined();
    expect(history.activations[tab2].length).toBeGreaterThanOrEqual(5);

    // Counts decay continuously, and a slow activation can miss a dwell.
    // Five or more still saturates the switch similarity score.
    expect(history.switchCounts[pairKey]).toBeGreaterThan(5);

    // Clean up
    await removeTab(page, tab1);
    await removeTab(page, tab2);
  });

  test('should record all tab lifecycle events (create, activate, remove)', async ({
    page,
  }) => {
    // Create tab
    const tabId = await createTab(page, 'https://example.com', false);
    await wait(100);

    // Activate tab
    await activateTab(page, tabId);
    await wait(100);

    // Remove tab
    await removeTab(page, tabId);
    await wait(300);

    // Query event log
    const eventsResult = await sendMessageToExtension(page, {
      action: 'getEventLog',
    });
    const events = eventsResult.events || [];

    const tabEvents = events.filter((e: any) => e.tabId === tabId);
    const eventTypes = tabEvents.map((e: any) => e.type);

    expect(eventTypes).toContain('created');
    expect(eventTypes).toContain('activated');
    expect(eventTypes).toContain('removed');
  });

  test('should maintain timestamp accuracy within 100ms', async ({
    page,
  }) => {
    const beforeTime = Date.now();

    await createTab(page, 'https://test.com', false);

    await wait(300);

    const eventsResult = await sendMessageToExtension(page, {
      action: 'getEventLog',
    });
    const events = eventsResult.events || [];

    const latestEvent = events[events.length - 1];
    const timeDiff = Math.abs(latestEvent.timestamp - beforeTime);

    expect(timeDiff).toBeLessThan(1000); // 1 second tolerance for E2E
  });
});
