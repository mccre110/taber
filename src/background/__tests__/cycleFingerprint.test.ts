import {
  buildCycleFingerprint,
  buildCycleOutsideFingerprint,
  sessionHadPersistedState,
} from '../cycleFingerprint';
import { DEFAULT_SETTINGS, EMPTY_SESSION_STATE } from '../storage';
import * as groupManager from '../groupManager';
import { getObserver } from '../observer';

jest.mock('../groupManager', () => ({
  getGroupMapping: jest.fn(() => [{ clusterId: 'c1', groupId: 42 }]),
  getLastAppliedStyles: jest.fn(() => ({
    '42': { title: 'Work', color: 'blue' },
  })),
}));

jest.mock('../observer', () => ({
  getObserver: jest.fn(() => ({
    getActivationHistory: () => ({
      activations: new Map(),
      switchCounts: new Map([['1-2', 2.4]]),
    }),
  })),
}));

const ctx = {
  settings: { ...DEFAULT_SETTINGS },
  manualGroupAdditions: new Map<number, number>(),
  manualGroupRemovals: new Set<number>(),
};

const tabs = [
  {
    id: 1,
    title: 'A',
    url: 'https://a.test',
    windowId: 1,
    groupId: -1,
    pinned: false,
  },
];

describe('sessionHadPersistedState', () => {
  it('is false for an empty session', () => {
    expect(sessionHadPersistedState({ ...EMPTY_SESSION_STATE })).toBe(false);
  });

  it('is true when group mappings exist', () => {
    expect(
      sessionHadPersistedState({
        ...EMPTY_SESSION_STATE,
        groupMappings: [{ clusterId: 'c1', groupId: 1 }],
      })
    ).toBe(true);
  });

  it('is true when a prior cycle completed', () => {
    expect(
      sessionHadPersistedState({
        ...EMPTY_SESSION_STATE,
        lastCycleCompletedAt: Date.now(),
      })
    ).toBe(true);
  });
});

describe('buildCycleFingerprint', () => {
  beforeEach(() => {
    (chrome.tabs.query as jest.Mock).mockResolvedValue(tabs);
  });

  it('returns a short stable hash', async () => {
    const first = await buildCycleFingerprint(ctx);
    const second = await buildCycleFingerprint(ctx);
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    expect(getObserver).toHaveBeenCalled();
  });

  it('changes when a managed group title or color changes', async () => {
    const before = await buildCycleFingerprint(ctx);
    (groupManager.getLastAppliedStyles as jest.Mock).mockReturnValue({
      '42': { title: 'Renamed', color: 'blue' },
    });
    const renamed = await buildCycleFingerprint(ctx);
    (groupManager.getLastAppliedStyles as jest.Mock).mockReturnValue({
      '42': { title: 'Renamed', color: 'red' },
    });
    const recolored = await buildCycleFingerprint(ctx);
    expect(renamed).not.toBe(before);
    expect(recolored).not.toBe(renamed);
  });

  it('does not change the outside fingerprint when only styles change', async () => {
    const outsideBefore = await buildCycleOutsideFingerprint(ctx);
    (groupManager.getLastAppliedStyles as jest.Mock).mockReturnValue({
      '42': { title: 'Different', color: 'cyan' },
    });
    const outsideAfter = await buildCycleOutsideFingerprint(ctx);
    expect(outsideAfter).toBe(outsideBefore);
  });
});
