import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NewTab } from '../NewTab';

const event = () => ({ addListener: jest.fn(), removeListener: jest.fn() });

const TABS = [
  {
    id: 1,
    index: 0,
    windowId: 1,
    groupId: 10,
    pinned: false,
    title: 'Flights',
    url: 'https://flights.com/',
  },
  {
    id: 2,
    index: 0,
    windowId: 2,
    groupId: -1,
    pinned: false,
    title: 'News',
    url: 'https://news.com/',
  },
];

const originalChrome = globalThis.chrome;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let api: any;

beforeEach(() => {
  api = {
    ...originalChrome,
    runtime: { ...originalChrome.runtime, getURL: (path: string) => path },
    tabs: {
      ...originalChrome.tabs,
      query: jest.fn().mockResolvedValue(TABS),
      get: jest.fn(async (id: number) => TABS.find((tab) => tab.id === id)),
      update: jest.fn().mockResolvedValue({}),
      move: jest.fn().mockResolvedValue([]),
      group: jest.fn().mockResolvedValue(10),
      ungroup: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(undefined),
      getCurrent: jest.fn().mockResolvedValue({ id: 99 }),
      onMoved: event(),
      onAttached: event(),
      onDetached: event(),
    },
    tabGroups: {
      ...originalChrome.tabGroups,
      query: jest
        .fn()
        .mockResolvedValue([
          { id: 10, title: 'Lisbon trip', color: 'blue', windowId: 1 },
        ]),
      onCreated: event(),
      onRemoved: event(),
      onUpdated: event(),
      get: jest.fn().mockResolvedValue({
        id: 10,
        title: 'Lisbon trip',
        color: 'blue',
        windowId: 1,
      }),
      move: jest.fn().mockResolvedValue({}),
    },
    windows: {
      update: jest.fn().mockResolvedValue({}),
      getCurrent: jest.fn().mockResolvedValue({ id: 1 }),
    },
    sessions: {
      getRecentlyClosed: jest
        .fn()
        .mockResolvedValue([
          { tab: { sessionId: 's1', title: 'Hotels', url: 'https://h.com/' } },
        ]),
      restore: jest.fn().mockResolvedValue({}),
      onChanged: event(),
    },
    topSites: {
      get: jest
        .fn()
        .mockResolvedValue([{ title: 'Mail', url: 'https://mail.com/' }]),
    },
    search: { query: jest.fn().mockResolvedValue(undefined) },
  };
  globalThis.chrome = api;
});

afterEach(() => {
  globalThis.chrome = originalChrome;
});

describe('NewTab', () => {
  it('shows groups, loose tabs, closed tabs and top sites', async () => {
    render(<NewTab />);
    expect(
      await screen.findByRole('heading', { name: /^Lisbon trip/ })
    ).toBeInTheDocument();
    const loose = screen.getByRole('region', { name: 'Other open tabs' });
    expect(within(loose).getByText('News')).toBeInTheDocument();
    expect(await screen.findByText('Hotels')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mail' })).toHaveAttribute(
      'href',
      'https://mail.com/'
    );
  });

  it('still shows tabs when recently closed and top sites fail', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    api.sessions.getRecentlyClosed.mockRejectedValue(new Error('no'));
    api.topSites.get.mockRejectedValue(new Error('no'));
    render(<NewTab />);
    expect(await screen.findByText('Flights')).toBeInTheDocument();
    log.mockRestore();
  });

  it('switches to a tab, focuses its window, then closes itself', async () => {
    render(<NewTab />);
    await userEvent.click(await screen.findByText('News'));
    await waitFor(() => expect(api.tabs.remove).toHaveBeenCalledWith(99));
    expect(api.tabs.update).toHaveBeenCalledWith(2, { active: true });
    expect(api.windows.update).toHaveBeenCalledWith(2, { focused: true });
  });

  it('stays open when switching fails', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    api.tabs.update.mockRejectedValue(new Error('No tab with id 2'));
    render(<NewTab />);
    await userEvent.click(await screen.findByText('News'));
    await waitFor(() => expect(log).toHaveBeenCalled());
    expect(api.tabs.remove).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('closes only the chosen tab from its close button', async () => {
    render(<NewTab />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Close News' })
    );
    expect(api.tabs.remove.mock.calls).toEqual([[2]]);
  });

  it('focuses search with / and searches the web on Enter', async () => {
    render(<NewTab />);
    await screen.findByText('Flights');
    await userEvent.keyboard('/lisbon{Enter}');
    expect(api.search.query).toHaveBeenCalledWith({
      text: 'lisbon',
      disposition: 'CURRENT_TAB',
    });
  });

  it('reaches a matching open tab with the arrow keys', async () => {
    render(<NewTab />);
    await screen.findByText('Flights');
    await userEvent.keyboard('/lisbon{ArrowDown}{Enter}');
    await waitFor(() =>
      expect(api.tabs.update).toHaveBeenCalledWith(1, { active: true })
    );
    expect(api.search.query).not.toHaveBeenCalled();
  });

  it('moves a grouped tab out from the keyboard', async () => {
    render(<NewTab />);
    fireEvent.keyDown(await screen.findByRole('button', { name: /^Flights/ }), {
      key: 'ArrowLeft',
      altKey: true,
    });
    await waitFor(() => expect(api.tabs.ungroup).toHaveBeenCalledWith(1));
  });

  it('recolors a group from the new tab page', async () => {
    api.runtime.sendMessage.mockResolvedValue({ success: true });
    render(<NewTab />);
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Change color of Lisbon trip',
      })
    );
    await userEvent.click(screen.getByRole('option', { name: 'green' }));
    expect(api.runtime.sendMessage).toHaveBeenCalledWith({
      action: 'recolorGroup',
      groupId: 10,
      color: 'green',
    });
  });

  it('renames a group from the new tab page', async () => {
    api.runtime.sendMessage.mockResolvedValue({ success: true });
    render(<NewTab />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Rename Lisbon trip' })
    );
    const input = screen.getByRole('textbox', { name: 'Rename Lisbon trip' });
    await userEvent.clear(input);
    await userEvent.type(input, 'Portugal trip{Enter}');
    expect(api.runtime.sendMessage).toHaveBeenCalledWith({
      action: 'renameGroup',
      groupId: 10,
      title: 'Portugal trip',
    });
  });

  it('asks the background to minimize a group', async () => {
    api.runtime.sendMessage.mockResolvedValue({ success: true });
    render(<NewTab />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Minimize Lisbon trip' })
    );
    expect(api.runtime.sendMessage).toHaveBeenCalledWith({
      action: 'minimizeGroup',
      groupId: 10,
    });
  });

  it('does not offer to minimize a group in a private window', async () => {
    api.tabs.query.mockResolvedValue(
      TABS.map((tab) => ({ ...tab, incognito: true }))
    );
    render(<NewTab />);
    expect(
      await screen.findByRole('button', { name: 'Minimize Lisbon trip' })
    ).toBeDisabled();
  });

  it('reopens a saved group in this window, and says when it fails', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    api.storage.local.get.mockResolvedValue({
      savedGroups: [
        {
          id: 'g1',
          title: 'Taxes',
          color: 'red',
          savedAt: 1,
          tabs: [{ url: 'https://tax.com/', title: 'Tax form' }],
        },
      ],
    });
    api.runtime.sendMessage.mockResolvedValue({ success: false, error: 'no' });
    render(<NewTab />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Reopen Taxes' })
    );
    expect(api.runtime.sendMessage).toHaveBeenCalledWith({
      action: 'restoreGroup',
      id: 'g1',
      windowId: 1,
    });
    expect(
      await screen.findByText("Couldn't reopen the group. Try again.")
    ).toBeInTheDocument();
    api.storage.local.get.mockResolvedValue({});
    log.mockRestore();
  });
});
