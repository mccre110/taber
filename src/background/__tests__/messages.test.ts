// Unit tests for background message handlers

// Mock chrome API
const mockTabsQuery = jest.fn();
const mockTabsCreate = jest.fn();
const mockTabsUpdate = jest.fn();
const mockTabsGroup = jest.fn();
const mockTabsUngroup = jest.fn();
const mockTabGroupsUpdate = jest.fn();
const mockTabGroupsQuery = jest.fn();
const mockStorageGet = jest.fn();
const mockStorageSet = jest.fn();

(global as any).chrome = {
  tabs: {
    query: mockTabsQuery,
    create: mockTabsCreate,
    update: mockTabsUpdate,
    group: mockTabsGroup,
    ungroup: mockTabsUngroup,
    onCreated: { addListener: jest.fn() },
    onActivated: { addListener: jest.fn() },
    onRemoved: { addListener: jest.fn() },
    onUpdated: { addListener: jest.fn() },
  },
  tabGroups: {
    update: mockTabGroupsUpdate,
    query: mockTabGroupsQuery,
    get: jest.fn(),
  },
  storage: {
    local: {
      get: mockStorageGet,
      set: mockStorageSet,
    },
    session: {
      get: jest.fn().mockResolvedValue({}),
      set: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(undefined),
    },
  },
  alarms: {
    get: jest.fn().mockResolvedValue(undefined),
    create: jest.fn().mockResolvedValue(undefined),
    clear: jest.fn().mockResolvedValue(true),
    onAlarm: { addListener: jest.fn() },
  },
  runtime: {
    onMessage: {
      addListener: jest.fn(),
    },
    onInstalled: {
      addListener: jest.fn(),
    },
  },
  commands: {
    onCommand: {
      addListener: jest.fn(),
    },
  },
  windows: {
    getCurrent: jest.fn().mockResolvedValue({ id: 1 }),
  },
};

jest.mock('../embeddings', () => ({
  embedTabs: jest.fn(async () => new Map()),
  clearEmbeddingCache: jest.fn(async () => undefined),
  MINILM_SIMILARITY_CONFIG: {
    temporalWeight: 0,
    domainWeight: 0.2,
    titleWeight: 0.7,
    switchWeight: 0.1,
  },
}));

describe('Background Message Handlers', () => {
  let messageHandler: any;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockStorageGet.mockResolvedValue({ autogroupingPaused: false });
    mockTabsQuery.mockResolvedValue([]);

    // Clear the module cache and re-import to reset state
    jest.resetModules();

    // Re-import the background script to register the message handler
    await import('../index');

    // Get the registered message handler
    const addListenerCalls = (chrome.runtime.onMessage.addListener as jest.Mock)
      .mock.calls;
    if (addListenerCalls.length > 0) {
      messageHandler = addListenerCalls[addListenerCalls.length - 1][0];
    }
  });

  it('should respond to regroup message', async () => {
    const sendResponse = jest.fn();

    const result = messageHandler({ action: 'regroup' }, {}, sendResponse);

    expect(result).toBe(true); // Async response

    // Wait for async operations
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true })
    );
  });

  it('should respond to pause message', async () => {
    const sendResponse = jest.fn();

    const result = messageHandler({ action: 'pause' }, {}, sendResponse);

    expect(result).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sendResponse).toHaveBeenCalledWith({ success: true });
  });

  it('should respond to unpause message', async () => {
    const sendResponse = jest.fn();

    const result = messageHandler({ action: 'unpause' }, {}, sendResponse);

    expect(result).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sendResponse).toHaveBeenCalledWith({ success: true });
  });

  it('should turn a disabled auto-grouping setting back on when unpaused', async () => {
    const sendResponse = jest.fn();

    messageHandler({ action: 'unpause' }, {}, sendResponse);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      clusteringSettings: expect.objectContaining({
        enabled: true,
        autogroupingPaused: false,
      }),
    });
  });

  it('should respond to getPauseState message', async () => {
    const sendResponse = jest.fn();

    const result = messageHandler(
      { action: 'getPauseState' },
      {},
      sendResponse
    );

    expect(result).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ isPaused: expect.any(Boolean) })
    );
  });

  it('should respond to ungroupAll message', async () => {
    mockTabsQuery.mockResolvedValue([
      { id: 1, groupId: 1 },
      { id: 2, groupId: 1 },
    ]);
    mockTabsUngroup.mockResolvedValue(undefined);

    const sendResponse = jest.fn();

    const result = messageHandler({ action: 'ungroupAll' }, {}, sendResponse);

    expect(result).toBe(true);

    // Wait for async operations
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(sendResponse).toHaveBeenCalledWith({ success: true });
  });

  it('should respond to getClusters message', async () => {
    const sendResponse = jest.fn();

    const result = messageHandler({ action: 'getClusters' }, {}, sendResponse);

    expect(result).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ clusters: expect.any(Array) })
    );
  });

  it('should respond to getEventLog message', async () => {
    const sendResponse = jest.fn();

    const result = messageHandler({ action: 'getEventLog' }, {}, sendResponse);

    expect(result).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ events: expect.any(Array) })
    );
  });

  it('should respond to clear message', async () => {
    const sendResponse = jest.fn();

    const result = messageHandler({ action: 'clear' }, {}, sendResponse);

    expect(result).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sendResponse).toHaveBeenCalledWith({ success: true });
  });

  it('should return false for unknown messages', () => {
    const sendResponse = jest.fn();

    const result = messageHandler(
      { action: 'unknownAction' },
      {},
      sendResponse
    );

    expect(result).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('recolors a group and rejects an unknown color', async () => {
    mockTabGroupsUpdate.mockResolvedValue(undefined);
    (chrome.tabGroups.get as jest.Mock).mockResolvedValue({
      id: 9,
      title: 'Lisbon',
      color: 'blue',
    });
    const sendResponse = jest.fn();

    messageHandler(
      { action: 'recolorGroup', groupId: 9, color: 'pink' },
      {},
      sendResponse
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(mockTabGroupsUpdate).toHaveBeenCalledWith(9, { color: 'pink' });
    expect(sendResponse).toHaveBeenCalledWith({ success: true });

    const badResponse = jest.fn();
    messageHandler(
      { action: 'recolorGroup', groupId: 9, color: 'magenta' },
      {},
      badResponse
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(badResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false })
    );
  });

  it('renames a group and rejects an empty name', async () => {
    mockTabGroupsUpdate.mockResolvedValue(undefined);
    const sendResponse = jest.fn();

    messageHandler(
      { action: 'renameGroup', groupId: 9, title: '  Portugal trip  ' },
      {},
      sendResponse
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(mockTabGroupsUpdate).toHaveBeenCalledWith(9, {
      title: 'Portugal trip',
    });
    expect(sendResponse).toHaveBeenCalledWith({ success: true });

    const emptyResponse = jest.fn();
    messageHandler(
      { action: 'renameGroup', groupId: 9, title: '   ' },
      {},
      emptyResponse
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(emptyResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false })
    );
  });

  it('pauses and groups from keyboard commands', async () => {
    const commandListener = (chrome.commands.onCommand.addListener as jest.Mock)
      .mock.calls[0][0];

    commandListener('toggle-pause');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      clusteringSettings: expect.objectContaining({
        autogroupingPaused: true,
      }),
    });

    commandListener('toggle-pause');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      clusteringSettings: expect.objectContaining({
        autogroupingPaused: false,
      }),
    });

    commandListener('group-tabs-now');
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
});
