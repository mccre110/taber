import { skipReason } from '../developerTools';

const tab = (extras: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab =>
  ({
    id: 1,
    url: 'https://mail.google.com/mail',
    title: 'Inbox',
    windowId: 1,
    groupId: chrome.tabGroups.TAB_GROUP_ID_NONE,
    pinned: false,
    ...extras,
  }) as chrome.tabs.Tab;

describe('skipReason skip sites', () => {
  const managed = new Set<number>();

  it('does not skip a host when the skip list is empty', () => {
    expect(skipReason(tab(), managed, [])).toBeUndefined();
    expect(skipReason(tab(), managed)).toBeUndefined();
  });

  it('skips a tab whose host is on the skip list', () => {
    expect(skipReason(tab(), managed, ['mail.google.com'])).toBe(
      'on a skipped site'
    );
  });

  it('still groups a host that is not on the skip list', () => {
    expect(
      skipReason(
        tab({ url: 'https://calendar.google.com/calendar', title: 'Calendar' }),
        managed,
        ['mail.google.com']
      )
    ).toBeUndefined();
  });
});
