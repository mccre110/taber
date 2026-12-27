// Unit tests for the popup's tab list
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom';
import { TabBrowser } from '../TabBrowser';

const TABS = [
  {
    id: 1,
    index: 0,
    windowId: 1,
    groupId: -1,
    title: 'Mail',
    url: 'https://mail.example.com/',
  },
  {
    id: 2,
    index: 1,
    windowId: 1,
    groupId: 8,
    title: 'React docs',
    url: 'https://www.react.dev/learn',
  },
  {
    id: 3,
    index: 2,
    windowId: 1,
    groupId: 9,
    title: 'Lisbon hotels',
    url: 'https://booking.com/lisbon',
  },
  {
    id: 4,
    index: 3,
    windowId: 1,
    groupId: 9,
    title: 'Flights',
    url: 'https://fly.com/lisbon',
  },
];
const GROUPS = [
  { id: 9, title: 'Lisbon', color: 'blue' },
  { id: 8, title: '', color: 'grey' },
];

describe('TabBrowser', () => {
  const query = chrome.tabs.query as jest.Mock;

  beforeEach(async () => {
    jest.clearAllMocks();
    query.mockResolvedValue(TABS);
    (chrome.tabGroups.query as jest.Mock).mockResolvedValue(GROUPS);
    render(<TabBrowser />);
    await screen.findByText('Mail');
  });

  const search = (value: string) => {
    const input = screen.getByRole('searchbox', { name: 'Search tabs' });
    fireEvent.change(input, { target: { value } });
    return input;
  };

  it('should list groups in tab strip order, then loose tabs', () => {
    const headings = screen
      .getAllByRole('button', { expanded: true })
      .map((button) => button.textContent);
    expect(headings).toEqual([
      'Unnamed group1 tab',
      'Lisbon2 tabs',
      'Not grouped1 tab',
    ]);
    expect(screen.getByText('https://www.react.dev/learn')).toBeInTheDocument();
  });

  it('should focus a tab and its window when clicked', async () => {
    fireEvent.click(screen.getByText('Flights'));

    await waitFor(() =>
      expect(chrome.windows.update).toHaveBeenCalledWith(1, { focused: true })
    );
    expect(chrome.tabs.update).toHaveBeenCalledWith(4, { active: true });
  });

  it('should close a tab without focusing it', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close Flights' }));

    expect(chrome.tabs.remove).toHaveBeenCalledWith(4);
    expect(chrome.tabs.update).not.toHaveBeenCalled();
  });

  it('should filter by title and URL, and open the first match on Enter', () => {
    const input = search('lisbon');

    expect(screen.getByText('Lisbon hotels')).toBeInTheDocument();
    expect(screen.getByText('Flights')).toBeInTheDocument();
    expect(screen.queryByText('Mail')).not.toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(chrome.tabs.update).toHaveBeenCalledWith(3, { active: true });
  });

  it('should say when nothing matches', () => {
    search('zzz');
    expect(screen.getByText('No tabs match “zzz”')).toBeInTheDocument();
  });

  it('should show matches inside a collapsed group', async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Lisbon\s*2/ }));
    await waitFor(() =>
      expect(screen.queryByText('Flights')).not.toBeInTheDocument()
    );

    search('flights');
    expect(await screen.findByText('Flights')).toBeInTheDocument();
  });

  it('moves a tab out of its group from the keyboard', async () => {
    (chrome.tabs.query as jest.Mock).mockResolvedValue(TABS);
    (chrome.tabs.get as jest.Mock).mockImplementation(async (id: number) =>
      TABS.find((tab) => tab.id === id)
    );
    (chrome.tabs.ungroup as jest.Mock).mockResolvedValue(undefined);
    (chrome.tabs.move as jest.Mock).mockResolvedValue([]);

    fireEvent.keyDown(screen.getByRole('button', { name: /^Flights/ }), {
      key: 'ArrowLeft',
      altKey: true,
    });

    await waitFor(() => expect(chrome.tabs.ungroup).toHaveBeenCalledWith(4));
  });

  it('shows a drag handle on each tab', () => {
    expect(document.querySelectorAll('li svg').length).toBeGreaterThan(0);
    expect(screen.getByText('Flights').closest('li')).toHaveClass('group/tab');
  });

  it('recolors a group from the popup', async () => {
    (chrome.runtime.sendMessage as jest.Mock).mockResolvedValue({
      success: true,
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Change color of Lisbon' })
    );
    fireEvent.click(screen.getByRole('option', { name: 'pink' }));

    await waitFor(() =>
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
        action: 'recolorGroup',
        groupId: 9,
        color: 'pink',
      })
    );
  });

  it('renames a group from the popup', async () => {
    (chrome.runtime.sendMessage as jest.Mock).mockResolvedValue({
      success: true,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Rename Lisbon' }));
    const input = screen.getByRole('textbox', { name: 'Rename Lisbon' });
    fireEvent.change(input, { target: { value: 'Portugal trip' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() =>
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
        action: 'renameGroup',
        groupId: 9,
        title: 'Portugal trip',
      })
    );
  });

  it('should update when a tab is removed', async () => {
    jest.useFakeTimers();
    try {
      query.mockResolvedValue(TABS.slice(1));
      const [onRemoved] = (chrome.tabs.onRemoved.addListener as jest.Mock).mock
        .calls[0];

      await act(async () => {
        onRemoved();
        jest.advanceTimersByTime(80);
      });

      expect(screen.queryByText('Mail')).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});
