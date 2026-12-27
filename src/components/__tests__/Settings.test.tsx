// Unit tests for Settings component
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Settings } from '../Settings';

describe('Settings component', () => {
  const onClose = jest.fn();
  const get = chrome.storage.local.get as jest.Mock;
  const set = chrome.storage.local.set as jest.Mock;
  const sendMessage = chrome.runtime.sendMessage as jest.Mock;

  const slider = (name: string) =>
    screen.getByLabelText(name, { selector: 'input' });
  const threshold = () => slider('Match threshold');
  const interval = () => slider('Check for new groups every');
  const save = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  const renderWith = async (settings?: object) => {
    get.mockResolvedValue(settings ? { clusteringSettings: settings } : {});
    const view = render(<Settings onClose={onClose} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    return view;
  };

  const saved = {
    enabled: true,
    threshold: 0.5,
    intervalSeconds: 90,
    autogroupingPaused: true,
    skipSites: [] as string[],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    set.mockResolvedValue(undefined);
    sendMessage.mockResolvedValue({ success: true });
    chrome.runtime.getManifest = () =>
      ({ version: '1.0.0' }) as chrome.runtime.Manifest;
  });

  it('should show defaults when nothing is saved', async () => {
    await renderWith();

    expect(threshold()).toHaveValue('0.325');
    expect(interval()).toHaveValue('60');
    expect(screen.getByText('1 minute')).toBeInTheDocument();
    expect(screen.getByText('No sites skipped.')).toBeInTheDocument();
    expect(screen.getByText('Version 1.0.0')).toBeInTheDocument();
  });

  it('should save a skip-sites list', async () => {
    await renderWith(saved);
    await waitFor(() => expect(threshold()).toHaveValue('0.5'));

    fireEvent.change(
      screen.getByLabelText('Leave these sites out of grouping'),
      {
        target: { value: 'https://mail.google.com/mail' },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('mail.google.com')).toBeInTheDocument();
    save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(set.mock.calls[0][0].clusteringSettings.skipSites).toEqual([
      'mail.google.com',
    ]);
  });

  it('should show saved settings', async () => {
    await renderWith(saved);

    await waitFor(() => expect(threshold()).toHaveValue('0.5'));
    expect(interval()).toHaveValue('90');
    expect(screen.getByText('0.500')).toBeInTheDocument();
    expect(screen.getByText('1.5 minutes')).toBeInTheDocument();
  });

  it('should save, keep the pause state, reload the worker and close', async () => {
    await renderWith(saved);
    await waitFor(() => expect(threshold()).toHaveValue('0.5'));

    fireEvent.change(threshold(), { target: { value: '0.45' } });
    fireEvent.change(interval(), { target: { value: '120' } });
    save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(set).toHaveBeenCalledWith({
      clusteringSettings: { ...saved, threshold: 0.45, intervalSeconds: 120 },
    });
    expect(sendMessage).toHaveBeenCalledWith({ action: 'reloadSettings' });
  });

  it('should clamp out-of-range saved values when saving', async () => {
    await renderWith({ ...saved, threshold: 0.9, intervalSeconds: 500 });
    await screen.findByText('0.900');

    save();

    await waitFor(() => expect(set).toHaveBeenCalled());
    expect(set.mock.calls[0][0].clusteringSettings).toMatchObject({
      threshold: 0.6,
      intervalSeconds: 300,
    });
  });

  it('should reset to defaults', async () => {
    await renderWith(saved);
    await waitFor(() => expect(threshold()).toHaveValue('0.5'));

    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));

    expect(threshold()).toHaveValue('0.325');
    expect(interval()).toHaveValue('60');
    expect(screen.getByText('No sites skipped.')).toBeInTheDocument();
    expect(set).not.toHaveBeenCalled();
  });

  it('should drop unsaved edits when reopened', async () => {
    const { rerender } = await renderWith(saved);
    await waitFor(() => expect(threshold()).toHaveValue('0.5'));
    fireEvent.change(threshold(), { target: { value: '0.35' } });

    rerender(<Settings onClose={onClose} open={false} />);
    rerender(<Settings onClose={onClose} open />);

    await waitFor(() => expect(threshold()).toHaveValue('0.5'));
  });

  it('should close from the close button', async () => {
    await renderWith();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    ['storage fails', () => set.mockRejectedValue(new Error('Storage error'))],
    [
      'the worker rejects the settings',
      () => sendMessage.mockResolvedValue({ success: false }),
    ],
  ])('should stay open with an error when %s', async (_, fail) => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    await renderWith();
    fail();

    save();

    expect(
      await screen.findByText("Couldn't save settings. Try again.")
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
