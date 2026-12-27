// Playwright E2E tests for grouping by project (cross-browser)
import { test, expect } from './fixtures';
import {
  clearExtensionState,
  openWindow,
  sendMessageToExtension,
  startTitleServer,
} from './setup';

test('should group the pages of two sites by project', async ({ page }) => {
  // Ports tell sites apart on localhost.
  const code = await startTitleServer();
  const tracker = await startTitleServer();
  const at = (site: string, path: string, title: string) =>
    `${site}/${path}?title=${encodeURIComponent(title)}`;
  try {
    await clearExtensionState(page);
    const { windowId, tabIds } = await openWindow(
      page,
      [
        at(code.site, 'acme/billing', 'acme/billing: Invoicing service'),
        at(tracker.site, 'acme/issue/BIL-142', 'BIL-142 Totals off by a cent'),
        at(
          code.site,
          'acme/mobile-app/pulls',
          'Pull requests · acme/mobile-app'
        ),
        at(
          tracker.site,
          'acme/issue/MOB-77',
          'MOB-77 Crash when opening camera'
        ),
        at(
          code.site,
          'acme/billing/pull/418',
          'Round lines before summing · Pull Request #418 · acme/billing'
        ),
        at(tracker.site, 'acme/issue/MOB-81', 'MOB-81 Push arrives twice'),
      ],
      false
    );
    await sendMessageToExtension(page, { action: 'regroup' });

    const groups = () =>
      page.evaluate(async (id: number) => {
        const found = await chrome.tabGroups.query({ windowId: id });
        const tabs = await chrome.tabs.query({ windowId: id });
        return Object.fromEntries(
          found.map((group) => [
            group.title,
            tabs
              .filter((tab) => tab.groupId === group.id)
              .map((tab) => tab.id!)
              .sort((a, b) => a - b),
          ])
        );
      }, windowId);
    const [billing, bil142, mobile, mob77, pull418, mob81] = tabIds;
    await expect.poll(groups, { timeout: 20000 }).toEqual({
      Billing: [billing, bil142, pull418],
      'Mobile App': [mobile, mob77, mob81],
    });
  } finally {
    code.close();
    tracker.close();
  }
});
