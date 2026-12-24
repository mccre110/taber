// Unit tests for useGroupControl hook
import { renderHook, act, waitFor } from '@testing-library/react';
import { useGroupControl } from '../useGroupControl';

// Mock chrome API
const mockSendMessage = jest.fn();
const mockStorageGet = jest.fn();
const mockStorageSet = jest.fn();
const mockAddListener = jest.fn();
const mockRemoveListener = jest.fn();

(global as any).chrome = {
  runtime: {
    sendMessage: mockSendMessage,
  },
  storage: {
    local: {
      get: mockStorageGet,
      set: mockStorageSet,
    },
    onChanged: {
      addListener: mockAddListener,
      removeListener: mockRemoveListener,
    },
  },
};

describe('useGroupControl', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStorageGet.mockResolvedValue({
      clusteringSettings: { autogroupingPaused: false },
    });
    mockSendMessage.mockResolvedValue({ success: true });
  });

  it('should initialize with isPaused as false when storage is empty', async () => {
    mockStorageGet.mockResolvedValue({});

    const { result } = renderHook(() => useGroupControl());

    await waitFor(() => {
      expect(result.current.isPaused).toBe(false);
    });
  });

  it('should load pause state from storage on mount', async () => {
    mockStorageGet.mockResolvedValue({
      clusteringSettings: { autogroupingPaused: true },
    });

    const { result } = renderHook(() => useGroupControl());

    await waitFor(() => {
      expect(result.current.isPaused).toBe(true);
    });

    expect(mockStorageGet).toHaveBeenCalledWith(['clusteringSettings']);
  });

  it('should send regroup message when regroup is called', async () => {
    mockSendMessage.mockResolvedValue({ success: true });

    const { result } = renderHook(() => useGroupControl());

    await act(async () => {
      await result.current.regroup();
    });

    expect(mockSendMessage).toHaveBeenCalledWith({ action: 'regroup' });
  });

  it('should set loading state during regroup', async () => {
    let resolveMessage: (value: any) => void;
    const messagePromise = new Promise((resolve) => {
      resolveMessage = resolve;
    });
    mockSendMessage.mockReturnValue(messagePromise);
    mockStorageGet.mockResolvedValue({});

    const { result } = renderHook(() => useGroupControl());

    // Wait for initial load
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    // Start regroup
    act(() => {
      result.current.regroup();
    });

    // Should be loading immediately
    expect(result.current.isLoading).toBe(true);

    // Resolve the message
    await act(async () => {
      resolveMessage!({ success: true });
      await messagePromise;
    });

    // Should not be loading anymore
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
  });

  it('should send pause message and update storage when pause is called', async () => {
    mockSendMessage.mockResolvedValue({ success: true });
    mockStorageGet.mockResolvedValue({});

    const { result } = renderHook(() => useGroupControl());

    // Wait for hook to initialize
    await waitFor(() => {
      expect(result.current).toBeDefined();
      expect(result.current.pause).toBeDefined();
    });

    await act(async () => {
      await result.current.pause();
    });

    expect(mockSendMessage).toHaveBeenCalledWith({ action: 'pause' });
    expect(result.current.isPaused).toBe(true);
  });

  it('should send unpause message and update storage when unpause is called', async () => {
    mockStorageGet.mockResolvedValue({
      clusteringSettings: { autogroupingPaused: true },
    });
    mockSendMessage.mockResolvedValue({ success: true });

    const { result } = renderHook(() => useGroupControl());

    await waitFor(() => {
      expect(result.current).toBeDefined();
      expect(result.current.isPaused).toBe(true);
    });

    await act(async () => {
      await result.current.unpause();
    });

    expect(mockSendMessage).toHaveBeenCalledWith({ action: 'unpause' });
    expect(result.current.isPaused).toBe(false);
  });

  it('should show as paused when the older "enabled" setting is off', async () => {
    mockStorageGet.mockResolvedValue({
      clusteringSettings: { enabled: false, autogroupingPaused: false },
    });

    const { result } = renderHook(() => useGroupControl());

    await waitFor(() => {
      expect(result.current.isReady).toBe(true);
    });
    expect(result.current.isPaused).toBe(true);
  });

  it('should send ungroupAll message when ungroupAll is called', async () => {
    mockSendMessage.mockResolvedValue({ success: true });
    mockStorageGet.mockResolvedValue({});

    const { result } = renderHook(() => useGroupControl());

    // Wait for hook to initialize
    await waitFor(() => {
      expect(result.current).toBeDefined();
      expect(result.current.ungroupAll).toBeDefined();
    });

    await act(async () => {
      await result.current.ungroupAll();
    });

    expect(mockSendMessage).toHaveBeenCalledWith({ action: 'ungroupAll' });
  });

  it('should throw error when regroup fails', async () => {
    mockSendMessage.mockResolvedValue({ success: false });

    const { result } = renderHook(() => useGroupControl());

    await expect(
      act(async () => {
        await result.current.regroup();
      })
    ).rejects.toThrow();
  });

  it('should throw error when pause fails', async () => {
    mockSendMessage.mockResolvedValue({ success: false });

    const { result } = renderHook(() => useGroupControl());

    await expect(
      act(async () => {
        await result.current.pause();
      })
    ).rejects.toThrow();
  });

  it('should throw error when unpause fails', async () => {
    mockSendMessage.mockResolvedValue({ success: false });

    const { result } = renderHook(() => useGroupControl());

    await expect(
      act(async () => {
        await result.current.unpause();
      })
    ).rejects.toThrow();
  });

  it('should throw error when ungroupAll fails', async () => {
    mockSendMessage.mockResolvedValue({ success: false });

    const { result } = renderHook(() => useGroupControl());

    await expect(
      act(async () => {
        await result.current.ungroupAll();
      })
    ).rejects.toThrow();
  });

  it('should listen for storage changes', async () => {
    mockStorageGet.mockResolvedValue({});
    const { result } = renderHook(() => useGroupControl());

    // Wait for hook to initialize
    await waitFor(() => {
      expect(result.current).toBeDefined();
    });

    expect(mockAddListener).toHaveBeenCalled();
  });

  it('should update isPaused when storage changes', async () => {
    let storageChangeListener: any;
    mockAddListener.mockImplementation((listener) => {
      storageChangeListener = listener;
    });
    mockStorageGet.mockResolvedValue({});

    const { result } = renderHook(() => useGroupControl());

    await waitFor(() => {
      expect(result.current).toBeDefined();
      expect(result.current.isPaused).toBe(false);
    });

    // Simulate storage change
    act(() => {
      storageChangeListener(
        {
          clusteringSettings: {
            oldValue: { autogroupingPaused: false },
            newValue: { autogroupingPaused: true },
          },
        },
        'local'
      );
    });

    await waitFor(() => {
      expect(result.current.isPaused).toBe(true);
    });
  });

  it('should remove listener on unmount', async () => {
    mockStorageGet.mockResolvedValue({});
    const { result, unmount } = renderHook(() => useGroupControl());

    // Wait for hook to initialize
    await waitFor(() => {
      expect(result.current).toBeDefined();
    });

    unmount();

    expect(mockRemoveListener).toHaveBeenCalled();
  });
});
