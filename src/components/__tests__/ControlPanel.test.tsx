// Unit tests for ControlPanel component
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ControlPanel } from '../ControlPanel';

// Mock the useGroupControl hook
jest.mock('../../hooks/useGroupControl', () => ({
  useGroupControl: jest.fn(),
}));

// Mock window.confirm
global.confirm = jest.fn();

import { useGroupControl } from '../../hooks/useGroupControl';

describe('ControlPanel', () => {
  const mockRegroup = jest.fn();
  const mockPause = jest.fn();
  const mockUnpause = jest.fn();
  const mockUngroupAll = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useGroupControl as jest.Mock).mockReturnValue({
      isPaused: false,
      isLoading: false,
      regroup: mockRegroup,
      pause: mockPause,
      unpause: mockUnpause,
      ungroupAll: mockUngroupAll,
    });
    (global.confirm as jest.Mock).mockReturnValue(true);
  });

  it('should render all control buttons', () => {
    render(<ControlPanel />);

    expect(screen.getByText(/Re-run Grouping Now/i)).toBeInTheDocument();
    expect(screen.getByText(/Pause Auto-Grouping/i)).toBeInTheDocument();
    expect(screen.getByText(/Ungroup All/i)).toBeInTheDocument();
  });

  it('should call regroup when "Re-run Grouping Now" button is clicked', async () => {
    mockRegroup.mockResolvedValue(undefined);
    render(<ControlPanel />);

    const regroupButton = screen.getByText(/Re-run Grouping Now/i);
    fireEvent.click(regroupButton);

    await waitFor(() => {
      expect(mockRegroup).toHaveBeenCalledTimes(1);
    });
  });

  it('should call pause when "Pause Auto-Grouping" button is clicked', async () => {
    mockPause.mockResolvedValue(undefined);
    render(<ControlPanel />);

    const pauseButton = screen.getByText(/Pause Auto-Grouping/i);
    fireEvent.click(pauseButton);

    await waitFor(() => {
      expect(mockPause).toHaveBeenCalledTimes(1);
    });
  });

  it('should call unpause when "Resume Auto-Grouping" button is clicked and paused', async () => {
    (useGroupControl as jest.Mock).mockReturnValue({
      isPaused: true,
      isLoading: false,
      regroup: mockRegroup,
      pause: mockPause,
      unpause: mockUnpause,
      ungroupAll: mockUngroupAll,
    });
    mockUnpause.mockResolvedValue(undefined);
    render(<ControlPanel />);

    const resumeButton = screen.getByText(/Resume Auto-Grouping/i);
    fireEvent.click(resumeButton);

    await waitFor(() => {
      expect(mockUnpause).toHaveBeenCalledTimes(1);
    });
  });

  it('should show confirmation and call ungroupAll when "Ungroup All" is clicked', async () => {
    mockUngroupAll.mockResolvedValue(undefined);
    render(<ControlPanel />);

    const ungroupButton = screen.getByText(/Ungroup All/i);
    fireEvent.click(ungroupButton);

    await waitFor(() => {
      expect(global.confirm).toHaveBeenCalledWith(
        expect.stringContaining('Are you sure')
      );
      expect(mockUngroupAll).toHaveBeenCalledTimes(1);
    });
  });

  it('should not call ungroupAll if confirmation is cancelled', async () => {
    (global.confirm as jest.Mock).mockReturnValue(false);
    render(<ControlPanel />);

    const ungroupButton = screen.getByText(/Ungroup All/i);
    fireEvent.click(ungroupButton);

    await waitFor(() => {
      expect(global.confirm).toHaveBeenCalled();
    });

    expect(mockUngroupAll).not.toHaveBeenCalled();
  });

  it('should disable buttons when loading', () => {
    (useGroupControl as jest.Mock).mockReturnValue({
      isPaused: false,
      isLoading: true,
      regroup: mockRegroup,
      pause: mockPause,
      unpause: mockUnpause,
      ungroupAll: mockUngroupAll,
    });
    render(<ControlPanel />);

    const allButtons = screen.getAllByRole('button');
    // All buttons should be disabled when loading
    allButtons.forEach((button) => {
      expect(button).toBeDisabled();
    });
    // Check that "Processing..." text appears (for regroup button)
    expect(screen.getAllByText(/Processing.../i).length).toBeGreaterThan(0);
  });

  it('should show pause warning when paused', () => {
    (useGroupControl as jest.Mock).mockReturnValue({
      isPaused: true,
      isLoading: false,
      regroup: mockRegroup,
      pause: mockPause,
      unpause: mockUnpause,
      ungroupAll: mockUngroupAll,
    });
    render(<ControlPanel />);

    expect(screen.getByText(/Auto-grouping is paused/i)).toBeInTheDocument();
  });

  it('should not show pause warning when not paused', () => {
    render(<ControlPanel />);

    expect(
      screen.queryByText(/Auto-grouping is paused/i)
    ).not.toBeInTheDocument();
  });

  it('should handle regroup error gracefully', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    mockRegroup.mockRejectedValue(new Error('Regroup failed'));
    render(<ControlPanel />);

    const regroupButton = screen.getByText(/Re-run Grouping Now/i);
    fireEvent.click(regroupButton);

    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to regroup tabs:',
        expect.any(Error)
      );
    });

    consoleError.mockRestore();
  });
});
