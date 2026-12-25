import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UsageData } from '../UsageData';
import type { UsageDataState, UsageReport } from '@/lib/usage-data';

const report: UsageReport = {
  schema: 1,
  extension: '1.0.0',
  tuning: 1,
  threshold: 'default',
  titles: 'model',
  tabs: '25-49',
  groups: '6-10',
  tabsGrouped: '10-29',
  tabsMovedOut: '3-5',
  tabsMovedIn: '0',
  groupsRenamed: '0',
  groupsUngrouped: '0',
  ungroupAll: '0',
  regroups: '0',
  titleMs: '200-999',
  groupingMs: '0-49',
};

describe('UsageData', () => {
  const sendMessage = chrome.runtime.sendMessage as jest.Mock;
  const usageSwitch = () =>
    screen.getByRole('switch', { name: 'Count my corrections' });
  const clear = () => screen.getByRole('button', { name: 'Clear totals' });

  const open = async (state: UsageDataState) => {
    sendMessage.mockResolvedValue({ success: true, usageData: state });
    render(<UsageData />);
    fireEvent.click(screen.getByRole('button', { name: 'Usage data' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('should show the switch off and every field before it is on', async () => {
    await open({ enabled: false, report: null });

    expect(usageSwitch()).not.toBeChecked();
    expect(clear()).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Off.');
    expect(screen.getAllByRole('term')).toHaveLength(
      Object.keys(report).length
    );
    expect(screen.queryByText('Show the exact report')).toBeNull();
  });

  it('should turn on', async () => {
    await open({ enabled: false, report: null });
    sendMessage.mockResolvedValue({
      success: true,
      usageData: { enabled: true, report: null },
    });
    fireEvent.click(usageSwitch());

    await waitFor(() => expect(usageSwitch()).toBeChecked());
    expect(sendMessage).toHaveBeenLastCalledWith({
      action: 'setUsageData',
      enabled: true,
    });
  });

  it('should show the exact report', async () => {
    await open({ enabled: true, report });

    expect(
      screen.getByText('Tabs you moved out of a group').nextSibling
    ).toHaveTextContent('3-5');
    fireEvent.click(screen.getByText('Show the exact report'));
    const json = await screen.findByText(/"schema": 1/);
    expect(JSON.parse(json.textContent!)).toEqual(report);
  });

  it('should clear totals', async () => {
    await open({ enabled: true, report });
    sendMessage.mockResolvedValue({
      success: true,
      usageData: { enabled: true, report: null },
    });
    fireEvent.click(clear());

    await waitFor(() =>
      expect(screen.queryByText('Show the exact report')).toBeNull()
    );
    expect(sendMessage).toHaveBeenLastCalledWith({ action: 'clearUsageData' });
  });

  it('should stay off and say so when turning on fails', async () => {
    await open({ enabled: false, report: null });
    sendMessage.mockResolvedValue({ success: false, error: 'nope' });
    fireEvent.click(usageSwitch());

    expect(
      await screen.findByText("Couldn't change usage data. Try again.")
    ).toBeInTheDocument();
    expect(usageSwitch()).not.toBeChecked();
  });
});
