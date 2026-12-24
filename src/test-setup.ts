import '@testing-library/jest-dom';

// Mock Chrome API for unit tests
global.chrome = {
  tabs: {
    query: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
    group: jest.fn(),
    ungroup: jest.fn(),
    onCreated: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
    onActivated: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
    onRemoved: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
    onUpdated: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
  },
  tabGroups: {
    update: jest.fn(),
    query: jest.fn(),
    get: jest.fn(),
    TAB_GROUP_ID_NONE: -1,
  },
  storage: {
    local: {
      get: jest.fn(),
      set: jest.fn(),
      remove: jest.fn(),
    },
  },
  runtime: {
    sendMessage: jest.fn(),
    onMessage: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
    onInstalled: {
      addListener: jest.fn(),
      removeListener: jest.fn(),
    },
  },
  windows: {
    update: jest.fn(),
  },
} as any;
