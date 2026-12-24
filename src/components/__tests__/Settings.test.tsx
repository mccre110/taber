// Unit tests for Settings component
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Settings } from '../Settings';

// Mock chrome.storage.local
const mockStorage: { [key: string]: any } = {};

global.chrome = {
  storage: {
    local: {
      get: jest.fn((keys: string[] | string) => {
        const result: { [key: string]: any } = {};
        const keyArray = Array.isArray(keys) ? keys : [keys];
        keyArray.forEach((key) => {
          if (mockStorage[key] !== undefined) {
            result[key] = mockStorage[key];
          }
        });
        return Promise.resolve(result);
      }),
      set: jest.fn((items: { [key: string]: any }) => {
        Object.assign(mockStorage, items);
        return Promise.resolve();
      }),
    },
  },
  runtime: {
    sendMessage: jest.fn(() => Promise.resolve({ success: true })),
  },
} as any;

describe('Settings component', () => {
  const mockOnClose = jest.fn();

  beforeEach(() => {
    // Clear mock storage before each test
    Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
    jest.clearAllMocks();
  });

  it('should render settings modal', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    expect(screen.getByLabelText('Auto-grouping Enabled')).toBeInTheDocument();
    expect(screen.getByLabelText(/Clustering Threshold/)).toBeInTheDocument();
    expect(
      screen.getByLabelText('Clustering Interval (seconds)')
    ).toBeInTheDocument();
  });

  it('should load default values when no settings exist', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const enabledCheckbox = screen.getByLabelText(
      'Auto-grouping Enabled'
    ) as HTMLInputElement;
    const thresholdSlider = screen.getByLabelText(
      /Clustering Threshold/
    ) as HTMLInputElement;
    const intervalInput = screen.getByLabelText(
      'Clustering Interval (seconds)'
    ) as HTMLInputElement;

    expect(enabledCheckbox.checked).toBe(true);
    expect(parseFloat(thresholdSlider.value)).toBe(0.4);
    expect(parseInt(intervalInput.value, 10)).toBe(60);
  });

  it('should load saved settings', async () => {
    mockStorage['clusteringSettings'] = {
      enabled: false,
      threshold: 0.5,
      intervalSeconds: 90,
      autogroupingPaused: false,
    };

    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const enabledCheckbox = screen.getByLabelText(
      'Auto-grouping Enabled'
    ) as HTMLInputElement;
    const thresholdSlider = screen.getByLabelText(
      /Clustering Threshold/
    ) as HTMLInputElement;
    const intervalInput = screen.getByLabelText(
      'Clustering Interval (seconds)'
    ) as HTMLInputElement;

    expect(enabledCheckbox.checked).toBe(false);
    expect(parseFloat(thresholdSlider.value)).toBe(0.5);
    expect(parseInt(intervalInput.value, 10)).toBe(90);
  });

  it('should update threshold slider value', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const thresholdSlider = screen.getByLabelText(
      /Clustering Threshold/
    ) as HTMLInputElement;

    fireEvent.change(thresholdSlider, { target: { value: '0.5' } });

    expect(parseFloat(thresholdSlider.value)).toBe(0.5);
    expect(screen.getByText(/Clustering Threshold: 0.50/)).toBeInTheDocument();
  });

  it('should update interval input value', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const intervalInput = screen.getByLabelText(
      'Clustering Interval (seconds)'
    ) as HTMLInputElement;

    fireEvent.change(intervalInput, { target: { value: '120' } });

    expect(parseInt(intervalInput.value, 10)).toBe(120);
  });

  it('should toggle enabled checkbox', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const enabledCheckbox = screen.getByLabelText(
      'Auto-grouping Enabled'
    ) as HTMLInputElement;

    expect(enabledCheckbox.checked).toBe(true);

    fireEvent.click(enabledCheckbox);

    expect(enabledCheckbox.checked).toBe(false);
  });

  it('should save settings when Save button is clicked', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const thresholdSlider = screen.getByLabelText(
      /Clustering Threshold/
    ) as HTMLInputElement;
    const intervalInput = screen.getByLabelText(
      'Clustering Interval (seconds)'
    ) as HTMLInputElement;
    const saveButton = screen.getByText('Save Settings');

    fireEvent.change(thresholdSlider, { target: { value: '0.5' } });
    fireEvent.change(intervalInput, { target: { value: '90' } });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith({
        clusteringSettings: {
          enabled: true,
          threshold: 0.5,
          intervalSeconds: 90,
          autogroupingPaused: false,
        },
      });
    });

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
      action: 'reloadSettings',
    });

    // Wait for success message to appear
    await waitFor(() => {
      expect(
        screen.getByText('Settings saved successfully!')
      ).toBeInTheDocument();
    });
  });

  it('should validate threshold when saving (clamp to 0.3-0.6)', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const thresholdSlider = screen.getByLabelText(
      /Clustering Threshold/
    ) as HTMLInputElement;
    const saveButton = screen.getByText('Save Settings');

    // Manually set value outside range (simulating edge case)
    Object.defineProperty(thresholdSlider, 'value', {
      value: '0.8',
      writable: true,
    });
    fireEvent.change(thresholdSlider, { target: { value: '0.8' } });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalled();
    });

    const savedSettings = (chrome.storage.local.set as jest.Mock).mock
      .calls[0][0].clusteringSettings;
    expect(savedSettings.threshold).toBe(0.6); // Clamped to max
  });

  it('should validate interval when saving (clamp to 30-300)', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const intervalInput = screen.getByLabelText(
      'Clustering Interval (seconds)'
    ) as HTMLInputElement;
    const saveButton = screen.getByText('Save Settings');

    fireEvent.change(intervalInput, { target: { value: '500' } });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalled();
    });

    const savedSettings = (chrome.storage.local.set as jest.Mock).mock
      .calls[0][0].clusteringSettings;
    expect(savedSettings.intervalSeconds).toBe(300); // Clamped to max
  });

  it('should reset to default values when Reset button is clicked', async () => {
    mockStorage['clusteringSettings'] = {
      enabled: false,
      threshold: 0.5,
      intervalSeconds: 90,
      autogroupingPaused: false,
    };

    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const resetButton = screen.getByText('Reset');
    fireEvent.click(resetButton);

    const enabledCheckbox = screen.getByLabelText(
      'Auto-grouping Enabled'
    ) as HTMLInputElement;
    const thresholdSlider = screen.getByLabelText(
      /Clustering Threshold/
    ) as HTMLInputElement;
    const intervalInput = screen.getByLabelText(
      'Clustering Interval (seconds)'
    ) as HTMLInputElement;

    expect(enabledCheckbox.checked).toBe(true);
    expect(parseFloat(thresholdSlider.value)).toBe(0.4);
    expect(parseInt(intervalInput.value, 10)).toBe(60);
  });

  it('should close modal when close button is clicked', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const closeButton = screen.getByLabelText('Close');
    fireEvent.click(closeButton);

    expect(mockOnClose).toHaveBeenCalled();
  });

  it('should show error message on save failure', async () => {
    (chrome.storage.local.set as jest.Mock).mockRejectedValueOnce(
      new Error('Storage error')
    );

    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const saveButton = screen.getByText('Save Settings');
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(screen.getByText('Failed to save settings')).toBeInTheDocument();
    });
  });

  it('should disable buttons while saving', async () => {
    render(<Settings onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    const saveButton = screen.getByText('Save Settings');
    const resetButton = screen.getByText('Reset');

    fireEvent.click(saveButton);

    // Buttons should be disabled while saving
    expect(saveButton).toBeDisabled();
    expect(resetButton).toBeDisabled();

    await waitFor(() => {
      expect(
        screen.getByText('Settings saved successfully!')
      ).toBeInTheDocument();
    });

    // Buttons should be enabled after saving
    expect(saveButton).not.toBeDisabled();
    expect(resetButton).not.toBeDisabled();
  });
});
