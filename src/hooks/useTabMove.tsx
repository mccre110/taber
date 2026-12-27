// Drag and keyboard moves for tabs and groups on Taber's pages.
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  applyGroupDrop,
  applyTabDrop,
  keyboardGroupDrop,
  keyboardTabDrop,
  keyboardTabOut,
  slotsFromTabs,
  type GroupDrop,
  type TabDrop,
} from '@/lib/move-tabs';
import { cn } from '@/lib/utils';

type DragItem = { kind: 'tab'; id: number } | { kind: 'group'; id: number };

interface TabMoveValue {
  enabled: boolean;
  dragging: DragItem | null;
  /** True after the pointer has moved far enough to count as a drag. */
  draggingMoved: boolean;
  announcement: string;
  dropTab: TabDrop | null;
  dropGroup: GroupDrop | null;
  startDrag: (item: DragItem, event: React.PointerEvent) => void;
  tabKeyDown: (tabId: number, event: React.KeyboardEvent) => void;
  groupKeyDown: (groupId: number, event: React.KeyboardEvent) => void;
  consumeClick: () => boolean;
  isDropTab: (drop: TabDrop) => boolean;
  isDropGroup: (drop: GroupDrop) => boolean;
}

const TabMoveContext = createContext<TabMoveValue | null>(null);

const sameTabDrop = (a: TabDrop | null, b: TabDrop | null) =>
  JSON.stringify(a) === JSON.stringify(b);
const sameGroupDrop = (a: GroupDrop | null, b: GroupDrop | null) =>
  JSON.stringify(a) === JSON.stringify(b);

function parseDrop(raw: string | undefined): TabDrop | GroupDrop | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as TabDrop | GroupDrop;
  } catch {
    return null;
  }
}

function readDrop(
  target: EventTarget | null,
  clientY: number,
  dragging: DragItem
): {
  tab: TabDrop | null;
  group: GroupDrop | null;
} {
  let element = target instanceof Element ? target : null;
  while (element) {
    const parsed =
      element instanceof HTMLElement ? parseDrop(element.dataset.drop) : null;
    if (parsed) {
      const rect = element.getBoundingClientRect();
      const after = clientY > rect.top + rect.height / 2;
      if (dragging.kind === 'group') {
        if (parsed.kind === 'before-group' || parsed.kind === 'after-group') {
          return {
            tab: null,
            group: {
              kind: after ? 'after-group' : 'before-group',
              groupId: parsed.groupId,
            },
          };
        }
        if (parsed.kind === 'into-group') {
          return {
            tab: null,
            group: {
              kind: after ? 'after-group' : 'before-group',
              groupId: parsed.groupId,
            },
          };
        }
      } else if (
        parsed.kind !== 'before-group' &&
        parsed.kind !== 'after-group'
      ) {
        if (parsed.kind === 'before-tab' || parsed.kind === 'after-tab') {
          return {
            tab: {
              kind: after ? 'after-tab' : 'before-tab',
              tabId: parsed.tabId,
            },
            group: null,
          };
        }
        return { tab: parsed, group: null };
      }
    }
    element = element.parentElement;
  }
  return { tab: null, group: null };
}

export function dropAttr(drop: TabDrop | GroupDrop): string {
  return JSON.stringify(drop);
}

export function TabMoveProvider({
  tabs,
  groupIds,
  enabled = true,
  children,
}: {
  tabs: chrome.tabs.Tab[];
  groupIds: number[];
  enabled?: boolean;
  children: React.ReactNode;
}) {
  const [dragging, setDragging] = useState<DragItem | null>(null);
  const [draggingMoved, setDraggingMoved] = useState(false);
  const [dropTab, setDropTab] = useState<TabDrop | null>(null);
  const [dropGroup, setDropGroup] = useState<GroupDrop | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const dragRef = useRef<DragItem | null>(null);
  const dropTabRef = useRef<TabDrop | null>(null);
  const dropGroupRef = useRef<GroupDrop | null>(null);
  const moved = useRef(false);
  const skipClick = useRef(false);
  const origin = useRef({ x: 0, y: 0 });
  const slots = useMemo(() => slotsFromTabs(tabs), [tabs]);

  const finish = useCallback(async () => {
    const item = dragRef.current;
    const tabTarget = dropTabRef.current;
    const groupTarget = dropGroupRef.current;
    dragRef.current = null;
    dropTabRef.current = null;
    dropGroupRef.current = null;
    setDragging(null);
    setDraggingMoved(false);
    setDropTab(null);
    setDropGroup(null);
    if (!item || !moved.current) return;
    try {
      if (item.kind === 'tab' && tabTarget) {
        await applyTabDrop(item.id, tabTarget);
        setAnnouncement('Moved the tab');
      } else if (item.kind === 'group' && groupTarget) {
        await applyGroupDrop(item.id, groupTarget);
        setAnnouncement('Moved the group');
      }
    } catch (error) {
      console.error('Failed to move:', error);
      setAnnouncement("Couldn't move");
    }
  }, []);

  const startDrag = useCallback(
    (item: DragItem, event: React.PointerEvent) => {
      if (!enabled || event.button !== 0) return;
      if ((event.target as HTMLElement).closest('[data-no-drag]')) return;
      moved.current = false;
      skipClick.current = false;
      origin.current = { x: event.clientX, y: event.clientY };
      dragRef.current = item;
      setDragging(item);
      setDraggingMoved(false);

      const stopNativeDrag = (dragEvent: Event) => {
        dragEvent.preventDefault();
      };
      const onMove = (moveEvent: PointerEvent) => {
        if (
          Math.hypot(
            moveEvent.clientX - origin.current.x,
            moveEvent.clientY - origin.current.y
          ) > 6
        ) {
          moved.current = true;
          skipClick.current = true;
          setDraggingMoved(true);
        }
        const hit = readDrop(
          document.elementFromPoint(moveEvent.clientX, moveEvent.clientY),
          moveEvent.clientY,
          item
        );
        if (item.kind === 'tab') {
          dropTabRef.current = hit.tab;
          dropGroupRef.current = null;
          setDropTab(hit.tab);
          setDropGroup(null);
        } else {
          dropGroupRef.current = hit.group;
          dropTabRef.current = null;
          setDropGroup(hit.group);
          setDropTab(null);
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('dragstart', stopNativeDrag);
        void finish();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('dragstart', stopNativeDrag);
    },
    [enabled, finish]
  );

  const runTab = useCallback(async (tabId: number, drop: TabDrop | null) => {
    if (!drop) return;
    try {
      await applyTabDrop(tabId, drop);
      setAnnouncement('Moved the tab');
    } catch (error) {
      console.error('Failed to move tab:', error);
      setAnnouncement("Couldn't move the tab");
    }
  }, []);

  const runGroup = useCallback(
    async (groupId: number, drop: GroupDrop | null) => {
      if (!drop) return;
      try {
        await applyGroupDrop(groupId, drop);
        setAnnouncement('Moved the group');
      } catch (error) {
        console.error('Failed to move group:', error);
        setAnnouncement("Couldn't move the group");
      }
    },
    []
  );

  const tabKeyDown = useCallback(
    (tabId: number, event: React.KeyboardEvent) => {
      if (!enabled || !event.altKey) return;
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        void runTab(tabId, keyboardTabDrop(slots, tabId, -1));
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        void runTab(tabId, keyboardTabDrop(slots, tabId, 1));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        void runTab(tabId, keyboardTabOut(slots, tabId));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        const tab = slots.find((candidate) => candidate.id === tabId);
        if (!tab) return;
        const nextGroup = groupIds.find((groupId) => {
          const members = slots
            .filter((candidate) => candidate.groupId === groupId)
            .sort((a, b) => a.index - b.index);
          return (
            members[0] &&
            members[0].windowId === tab.windowId &&
            members[0].index > tab.index
          );
        });
        void runTab(
          tabId,
          nextGroup === undefined
            ? null
            : { kind: 'into-group', groupId: nextGroup }
        );
      }
    },
    [enabled, groupIds, runTab, slots]
  );

  const groupKeyDown = useCallback(
    (groupId: number, event: React.KeyboardEvent) => {
      if (!enabled || !event.altKey) return;
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        void runGroup(groupId, keyboardGroupDrop(slots, groupIds, groupId, -1));
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        void runGroup(groupId, keyboardGroupDrop(slots, groupIds, groupId, 1));
      }
    },
    [enabled, groupIds, runGroup, slots]
  );

  const consumeClick = useCallback(() => {
    if (!skipClick.current) return false;
    skipClick.current = false;
    return true;
  }, []);

  const value = useMemo<TabMoveValue>(
    () => ({
      enabled,
      dragging,
      draggingMoved,
      announcement,
      dropTab,
      dropGroup,
      startDrag,
      tabKeyDown,
      groupKeyDown,
      consumeClick,
      isDropTab: (drop) => sameTabDrop(dropTab, drop),
      isDropGroup: (drop) => sameGroupDrop(dropGroup, drop),
    }),
    [
      announcement,
      consumeClick,
      dragging,
      draggingMoved,
      dropGroup,
      dropTab,
      enabled,
      groupKeyDown,
      startDrag,
      tabKeyDown,
    ]
  );

  return (
    <TabMoveContext.Provider value={value}>
      {children}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </TabMoveContext.Provider>
  );
}

export function useTabMove(): TabMoveValue {
  const value = useContext(TabMoveContext);
  if (value) return value;
  return {
    enabled: false,
    dragging: null,
    draggingMoved: false,
    announcement: '',
    dropTab: null,
    dropGroup: null,
    startDrag: () => {},
    tabKeyDown: () => {},
    groupKeyDown: () => {},
    consumeClick: () => false,
    isDropTab: () => false,
    isDropGroup: () => false,
  };
}

export function dropHighlight(active: boolean): string {
  return cn(active && 'ring-ring/60 bg-muted ring-2');
}
