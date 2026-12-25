import { act, renderHook } from '@testing-library/react';
import { useLiveTabs } from '../useLiveTabs';

const baseTab = {
  id: 1,
  title: 'Mail',
  url: 'https://mail.example/',
  pendingUrl: undefined,
  favIconUrl: 'https://mail.example/fav.png',
  windowId: 1,
  groupId: -1,
  pinned: false,
  active: true,
  index: 0,
  lastAccessed: 1,
};

describe('useLiveTabs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    (chrome.windows.getCurrent as jest.Mock).mockResolvedValue({ id: 1 });
    (chrome.tabs.query as jest.Mock).mockResolvedValue([baseTab]);
    (chrome.tabGroups.query as jest.Mock).mockResolvedValue([]);
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: false,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('coalesces tab events instead of treating the event object as immediate', async () => {
    const { result } = renderHook(() => useLiveTabs());
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    expect(chrome.tabs.query).toHaveBeenCalledTimes(1);

    const callsBefore = (chrome.tabs.query as jest.Mock).mock.calls.length;
    const [onUpdated] = (chrome.tabs.onUpdated.addListener as jest.Mock).mock
      .calls[0];
    await act(async () => {
      onUpdated(1, { status: 'complete' }, {});
      jest.advanceTimersByTime(40);
    });
    expect(chrome.tabs.query).toHaveBeenCalledTimes(callsBefore);
    await act(async () => {
      jest.advanceTimersByTime(40);
    });
    expect((chrome.tabs.query as jest.Mock).mock.calls.length).toBeGreaterThan(
      callsBefore
    );
    expect(result.current.isLoading).toBe(false);
  });

  it('updates a tab when only its favicon changes', async () => {
    const { result } = renderHook(() => useLiveTabs());
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    (chrome.tabs.query as jest.Mock).mockResolvedValue([
      { ...baseTab, favIconUrl: 'https://mail.example/new.png' },
    ]);
    const [onUpdated] = (chrome.tabs.onUpdated.addListener as jest.Mock).mock
      .calls[0];
    await act(async () => {
      onUpdated(1, { favIconUrl: 'https://mail.example/new.png' }, baseTab);
      await jest.advanceTimersByTimeAsync(80);
    });
    expect(result.current.tabs[0].favIconUrl).toBe(
      'https://mail.example/new.png'
    );
  });

  it('does not query while hidden until the page becomes visible', async () => {
    let pageHidden = true;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => pageHidden,
    });
    const addListener = jest.spyOn(document, 'addEventListener');
    renderHook(() => useLiveTabs());
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    const onVisibility = addListener.mock.calls.find(
      ([type]) => type === 'visibilitychange'
    )?.[1] as EventListener;
    const onUpdated = (
      chrome.tabs.onUpdated.addListener as jest.Mock
    ).mock.calls.at(-1)?.[0] as (
      tabId: number,
      change: object,
      tab: typeof baseTab
    ) => void;
    const callsBeforeEvent = (chrome.tabs.query as jest.Mock).mock.calls.length;
    await act(async () => {
      onUpdated(1, { title: 'New title' }, baseTab);
      jest.advanceTimersByTime(200);
    });
    expect((chrome.tabs.query as jest.Mock).mock.calls.length).toBe(
      callsBeforeEvent
    );
    pageHidden = false;
    await act(async () => {
      onVisibility(new Event('visibilitychange'));
      await jest.runOnlyPendingTimersAsync();
    });
    expect((chrome.tabs.query as jest.Mock).mock.calls.length).toBeGreaterThan(
      callsBeforeEvent
    );
    addListener.mockRestore();
  });

  it('drops a result that a newer load has replaced', async () => {
    const resolvers: ((tabs: object[]) => void)[] = [];
    (chrome.tabs.query as jest.Mock).mockImplementation(
      () => new Promise((resolve) => resolvers.push(resolve))
    );
    const { result } = renderHook(() => useLiveTabs());
    await act(async () => {
      await jest.runOnlyPendingTimersAsync();
    });
    const onUpdated = (
      chrome.tabs.onUpdated.addListener as jest.Mock
    ).mock.calls.at(-1)?.[0];
    await act(async () => {
      onUpdated(1, { title: 'New' }, baseTab);
      await jest.advanceTimersByTimeAsync(80);
    });
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[1]([{ ...baseTab, title: 'New' }]);
      resolvers[0]([{ ...baseTab, title: 'Old' }]);
    });
    expect(result.current.tabs[0].title).toBe('New');
  });
});
