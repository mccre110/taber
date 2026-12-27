import { ClusteringSettings, SessionState } from './storage';
import { getGroupMapping, getLastAppliedStyles } from './groupManager';
import { getObserver } from './observer';
import { mustLinkPairsForTabs } from './userGrouping';

export const CYCLE_FINGERPRINT_MAX_AGE_MS = 10 * 60 * 1000;

export interface CycleFingerprintContext {
  settings: ClusteringSettings;
  manualGroupAdditions: Map<number, number>;
  manualGroupRemovals: Set<number>;
  mustLinkUrls?: Array<[string, string]>;
  privateMustLink?: Set<string>;
}

function sortedRecord(
  entries: Iterable<[string, number]>
): Record<string, number> {
  const keys = Array.from(entries).sort((a, b) => a[0].localeCompare(b[0]));
  return Object.fromEntries(keys);
}

function sortedNumberRecord(map: Map<number, number>): Record<string, number> {
  return sortedRecord(
    Array.from(map.entries()).map(([id, value]) => [String(id), value])
  );
}

function tabParts(tabs: chrome.tabs.Tab[]) {
  return tabs
    .filter((tab) => tab.id !== undefined)
    .map((tab) => ({
      id: tab.id!,
      title: tab.title ?? '',
      url: tab.url ?? '',
      windowId: tab.windowId,
      pinned: Boolean(tab.pinned),
    }))
    .sort((a, b) => a.id - b.id);
}

function switchPartsFromObserver(): Record<string, number> {
  const history = getObserver().getActivationHistory();
  const switchParts: Record<string, number> = {};
  if (history.switchCounts.size > 0) {
    for (const [key, count] of history.switchCounts.entries()) {
      switchParts[key] = Math.round(count);
    }
  }
  return switchParts;
}

/** Inputs Taber does not change during a cycle (tabs, settings, manual, switches). */
function cycleOutsidePayload(
  ctx: CycleFingerprintContext,
  tabs: chrome.tabs.Tab[]
) {
  return {
    tabs: tabParts(tabs),
    settings: {
      enabled: ctx.settings.enabled,
      threshold: ctx.settings.threshold,
      intervalSeconds: ctx.settings.intervalSeconds,
      skipSites: [...(ctx.settings.skipSites ?? [])].sort(),
    },
    manualAdditions: sortedNumberRecord(ctx.manualGroupAdditions),
    manualRemovals: Array.from(ctx.manualGroupRemovals).sort((a, b) => a - b),
    mustLink: Array.from(
      new Set([
        ...(ctx.privateMustLink ?? []),
        ...mustLinkPairsForTabs(
          tabs
            .filter((tab) => tab.id !== undefined && tab.incognito === false)
            .map((tab) => ({
              id: tab.id!,
              url: tab.url,
              windowId: tab.windowId,
            })),
          ctx.mustLinkUrls ?? []
        ),
      ])
    ).sort(),
    switchCounts: switchPartsFromObserver(),
  };
}

function cycleFullPayload(
  ctx: CycleFingerprintContext,
  tabs: chrome.tabs.Tab[]
) {
  const mappings = getGroupMapping();
  const styles = getLastAppliedStyles();
  const styleParts = mappings
    .map((mapping) => {
      const style = styles[String(mapping.groupId)];
      return style
        ? `${mapping.groupId}:${style.title}:${style.color}`
        : String(mapping.groupId);
    })
    .sort();

  return {
    ...cycleOutsidePayload(ctx, tabs),
    styles: styleParts,
  };
}

function fnv1aHex(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(16, '0').slice(0, 16);
}

async function digestPayload(payload: unknown): Promise<string> {
  const text = JSON.stringify(payload);
  if (
    typeof globalThis.crypto?.subtle?.digest === 'function' &&
    globalThis.TextEncoder
  ) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (const byte of bytes) {
      hex += byte.toString(16).padStart(2, '0');
    }
    return hex.slice(0, 16);
  }
  return fnv1aHex(text);
}

export async function buildCycleOutsideFingerprint(
  ctx: CycleFingerprintContext
): Promise<string> {
  const tabs = await chrome.tabs.query({});
  return digestPayload(cycleOutsidePayload(ctx, tabs));
}

export async function buildCycleFingerprint(
  ctx: CycleFingerprintContext
): Promise<string> {
  const tabs = await chrome.tabs.query({});
  return digestPayload(cycleFullPayload(ctx, tabs));
}

export function sessionHadPersistedState(state: SessionState): boolean {
  return (
    Object.keys(state.tabCreationTimes).length > 0 ||
    state.groupMappings.length > 0 ||
    state.manualGroupRemovals.length > 0 ||
    Object.keys(state.manualGroupAdditions).length > 0 ||
    Object.keys(state.observer.switchCounts).length > 0 ||
    Object.keys(state.observer.lastActivatedByWindow).length > 0 ||
    (state.privateMustLink?.length ?? 0) > 0 ||
    state.lastCycleCompletedAt !== undefined
  );
}
