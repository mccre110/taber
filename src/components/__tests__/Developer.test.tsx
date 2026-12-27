import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { DeveloperLog } from '../developer/DeveloperLog';
import { DeveloperMode } from '../developer/DeveloperMode';
import {
  CompareTabs,
  Diagnostics,
  PreviewGrouping,
  ResetSession,
} from '../developer/DeveloperTools';
import type { LogEntry } from '@/lib/developer-log';

const sendMessage = chrome.runtime.sendMessage as jest.Mock;
const writeText = jest.fn();
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const copied = () => writeText.mock.lastCall![0] as string;

const entry = (id: number, more: Partial<LogEntry>): LogEntry => ({
  id,
  at: 0,
  level: 'info',
  area: 'run',
  message: `Entry ${id}`,
  ...more,
});
const entries = [
  entry(1, {}),
  entry(2, {
    area: 'groups',
    message: 'Create a group {name} in window 1',
    groupName: 'Falcon',
    tabs: [
      { id: 5, windowId: 1, title: 'Harbor', address: 'https://a.example/x' },
      { id: 6, windowId: 2, private: true, note: 'pinned' },
    ],
  }),
  entry(3, { level: 'error', area: 'browser' }),
];

const change = (areaName: string, changes: object) =>
  act(() => {
    for (const [listener] of (chrome.storage.onChanged.addListener as jest.Mock)
      .mock.calls) {
      listener(changes, areaName);
    }
  });

beforeEach(() => {
  jest.clearAllMocks();
  sendMessage.mockResolvedValue({ success: true });
  writeText.mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  chrome.runtime.getManifest = () =>
    ({ version: '1.0.0' }) as chrome.runtime.Manifest;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('DeveloperMode', () => {
  const developerSwitch = () =>
    screen.getByRole('switch', { name: 'Developer mode' });

  // The switch is not a form control, so toBeEnabled() always passes on it.
  const isReady = () =>
    waitFor(() =>
      expect(developerSwitch()).not.toHaveAttribute('aria-disabled', 'true')
    );

  it('is off by default and reveals the menu once on', async () => {
    render(<DeveloperMode />);
    await isReady();
    expect(developerSwitch()).not.toBeChecked();
    expect(screen.queryByText('Developer menu')).toBeNull();

    fireEvent.click(developerSwitch());
    await waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith({
        action: 'setDeveloperMode',
        enabled: true,
      })
    );
    change('local', { developerMode: { newValue: true } });
    expect(developerSwitch()).toBeChecked();
    expect(screen.getByText('Developer menu')).toBeInTheDocument();
  });

  it('stays off and says so when turning on fails', async () => {
    sendMessage.mockResolvedValue({ success: false });
    render(<DeveloperMode />);
    await isReady();
    fireEvent.click(developerSwitch());
    expect(
      await screen.findByText("Couldn't change Developer mode. Try again.")
    ).toBeInTheDocument();
    expect(developerSwitch()).not.toBeChecked();
  });
});

describe('DeveloperLog', () => {
  const open = async () => {
    render(<DeveloperLog />);
    change('session', { developerLog: { newValue: entries } });
    await screen.findByText('Entry 1');
  };
  const select = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('leaves names out of a copy unless they are chosen', async () => {
    await open();
    expect(screen.getByText(/“Falcon”/)).toBeInTheDocument();
    expect(screen.getByText(/Tab 5 .*“Harbor”/)).toBeInTheDocument();

    fireEvent.click(button('Copy all (3)'));
    await screen.findByText(/Copied 3 entries\. .* left out/);
    expect(copied()).toContain('names are left out');
    expect(copied()).toContain('Create a group in window 1');
    expect(copied()).toContain('Tab 6 in private window 2 (pinned)');
    expect(copied()).not.toMatch(/falcon|harbor|a\.example/i);

    fireEvent.click(screen.getByRole('switch'));
    expect(screen.getByText(/Copies will include/)).toBeInTheDocument();
    fireEvent.click(button('Copy all (3)'));
    await screen.findByText(/including tab titles/);
    expect(copied()).toContain('INCLUDES tab titles');
    expect(copied()).toContain('“Falcon”');
    expect(copied()).toContain('“Harbor” https://a.example/x');
  });

  it('filters by level and area, and copies only what is shown', async () => {
    await open();
    select('Level', 'problems');
    expect(screen.queryByText('Entry 1')).toBeNull();
    fireEvent.click(button('Copy filtered (1)'));
    await screen.findByText(/Copied 1 entry/);
    expect(copied()).toContain('ERROR [Browser errors] Entry 3');
    expect(copied()).not.toContain('Entry 1');

    select('Level', 'all');
    select('Area', 'run');
    expect(screen.getByText('Entry 1')).toBeInTheDocument();
    expect(screen.queryByText('Entry 3')).toBeNull();
    select('Area', 'titles');
    expect(screen.getByText(/No entries match/)).toBeInTheDocument();
    expect(button('Copy filtered (0)')).toBeDisabled();
  });

  it('asks before it clears', async () => {
    await open();
    fireEvent.click(button('Clear'));
    const dialog = await screen.findByRole('alertdialog');
    expect(sendMessage).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
    await screen.findByText('Log cleared.');
    expect(sendMessage).toHaveBeenCalledWith({ action: 'clearDeveloperLog' });
  });

  it('says so when copying fails', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    await open();
    fireEvent.click(button('Copy all (3)'));
    expect(await screen.findByText(/Couldn't copy the log/)).toBeVisible();
  });
});

describe('developer tools', () => {
  it('copies the diagnostics summary', async () => {
    sendMessage.mockResolvedValue({ success: true, result: 'Taber 1.0.0' });
    render(<Diagnostics />);
    fireEvent.click(button('Copy summary'));
    await screen.findByText('Copied.');
    expect(copied()).toBe('Taber 1.0.0');
  });

  it('previews, then runs', async () => {
    sendMessage.mockResolvedValue({
      success: true,
      result: [{ message: 'Create a group {name} here', groupName: 'Falcon' }],
    });
    render(<PreviewGrouping />);
    fireEvent.click(button('Preview'));
    await screen.findByText('Create a group “Falcon” here');
    expect(sendMessage).toHaveBeenCalledTimes(1);
    fireEvent.click(button('Run now'));
    await screen.findByText(/^Done\./);
    expect(sendMessage).toHaveBeenLastCalledWith({ action: 'runGroupingNow' });
    expect(screen.queryByText(/Falcon/)).toBeNull();
  });

  it('compares two tabs and hides private titles', async () => {
    (chrome.tabs.query as jest.Mock).mockResolvedValue([
      { id: 1, windowId: 1, title: 'Harbor' },
      { id: 2, windowId: 2, title: 'Quokka', incognito: true },
    ]);
    sendMessage.mockResolvedValue({
      success: true,
      result: {
        verdict: 'They match.',
        score: 0.5,
        threshold: 0.325,
        signals: [{ name: 'Title', value: 0.6, weight: 0.7 }],
      },
    });
    render(<CompareTabs />);
    await screen.findAllByText('Private tab 2');
    expect(screen.queryByText(/Quokka/)).toBeNull();
    for (const [label, value] of [
      ['First tab', '1'],
      ['Second tab', '2'],
    ]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(button('Compare'));
    await screen.findByText('They match.');
    expect(screen.getByText('0.600 × 70%')).toBeInTheDocument();
    expect(screen.getByText('0.500, needs 0.325')).toBeInTheDocument();
    expect(sendMessage).toHaveBeenCalledWith({
      action: 'compareTabs',
      tabIds: [1, 2],
    });
  });

  it('asks before it resets', async () => {
    render(<ResetSession />);
    fireEvent.click(button('Reset'));
    const dialog = await screen.findByRole('alertdialog');
    expect(sendMessage).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent(
      "Taber's groups come apart so the next grouping run can group those tabs again"
    );
    expect(dialog).toHaveTextContent('Groups you made stay as they are');
    expect(dialog).not.toHaveTextContent('use Ungroup all afterwards');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset' }));
    await screen.findByText('Session data was reset.');
    expect(sendMessage).toHaveBeenCalledWith({ action: 'resetSession' });
  });
});
