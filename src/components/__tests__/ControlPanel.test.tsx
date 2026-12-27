// Unit tests for ControlPanel component
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ControlPanel } from '../ControlPanel';
import { useGroupControl } from '../../hooks/useGroupControl';

jest.mock('../../hooks/useGroupControl', () => ({
  useGroupControl: jest.fn(),
}));

describe('ControlPanel', () => {
  const regroup = jest.fn();
  const pause = jest.fn();
  const unpause = jest.fn();
  const ungroupAll = jest.fn();

  const mockControl = (state = {}) =>
    (useGroupControl as jest.Mock).mockReturnValue({
      isReady: true,
      isPaused: false,
      isLoading: false,
      regroup,
      pause,
      unpause,
      ungroupAll,
      ...state,
    });

  const autoGrouping = () =>
    screen.getByRole('switch', { name: 'Auto-grouping' });
  const groupButton = () =>
    screen.getByRole('button', { name: 'Group tabs now' });
  const ungroupButton = () =>
    screen.getByRole('button', { name: 'Ungroup all' });

  beforeEach(() => {
    jest.clearAllMocks();
    [regroup, pause, unpause, ungroupAll].forEach((mock) =>
      mock.mockResolvedValue(undefined)
    );
    (chrome.tabGroups.query as jest.Mock).mockResolvedValue([{ id: 1 }]);
    mockControl();
  });

  it('should pause when the switch is turned off', async () => {
    render(<ControlPanel />);
    expect(autoGrouping()).toBeChecked();

    fireEvent.click(autoGrouping());

    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    expect(unpause).not.toHaveBeenCalled();
  });

  it('should resume when the switch is turned on', async () => {
    mockControl({ isPaused: true });
    render(<ControlPanel />);
    expect(autoGrouping()).not.toBeChecked();
    expect(screen.getByText(/^Paused/)).toBeInTheDocument();

    fireEvent.click(autoGrouping());

    await waitFor(() => expect(unpause).toHaveBeenCalledTimes(1));
  });

  it('should regroup without a message when groups exist', async () => {
    render(<ControlPanel />);

    fireEvent.click(groupButton());

    await waitFor(() => expect(chrome.tabGroups.query).toHaveBeenCalled());
    expect(regroup).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('should say so when regrouping finds no groups', async () => {
    (chrome.tabGroups.query as jest.Mock).mockResolvedValue([]);
    render(<ControlPanel />);

    fireEvent.click(groupButton());

    expect(
      await screen.findByText('No tabs are similar enough to group.')
    ).toBeInTheDocument();
  });

  it('should show a message when regrouping fails', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    regroup.mockRejectedValue(new Error('Regroup failed'));
    render(<ControlPanel />);

    fireEvent.click(groupButton());

    expect(
      await screen.findByText("Couldn't group tabs. Try again.")
    ).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('should ungroup all only after confirmation', async () => {
    render(<ControlPanel />);

    fireEvent.click(ungroupButton());
    const dialog = await screen.findByRole('alertdialog');
    expect(ungroupAll).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent('tab groups Taber made');
    expect(dialog).toHaveTextContent('Groups you made stay as they are');
    expect(dialog).not.toHaveTextContent('including ones you made');
    expect(dialog).toHaveTextContent('will group them again');

    fireEvent.click(ungroupButton());
    await waitFor(() => expect(ungroupAll).toHaveBeenCalledTimes(1));
  });

  it('should not ungroup when the confirmation is cancelled', async () => {
    mockControl({ isPaused: true });
    render(<ControlPanel />);

    fireEvent.click(ungroupButton());
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Groups you made stay as they are');
    expect(dialog).not.toHaveTextContent('will group them again');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    );
    expect(ungroupAll).not.toHaveBeenCalled();
  });

  it('should disable the controls while loading', () => {
    mockControl({ isLoading: true });
    render(<ControlPanel />);

    expect(groupButton()).toBeDisabled();
    expect(ungroupButton()).toBeDisabled();
    expect(autoGrouping()).toHaveAttribute('aria-disabled', 'true');
  });
});
