import React, { useEffect, useRef, useState } from 'react';
import { GROUP_COLORS, groupColor } from '@/lib/group-colors';
import { recolorGroup } from '@/lib/recolor-group';
import { cn } from '@/lib/utils';

interface GroupColorProps {
  groupId: number;
  title: string;
  color: chrome.tabGroups.ColorEnum;
  className?: string;
}

export const GroupColor: React.FC<GroupColorProps> = ({
  groupId,
  title,
  color,
  className,
}) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = async (next: chrome.tabGroups.ColorEnum) => {
    if (busy || next === color) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await recolorGroup(groupId, next);
      setOpen(false);
    } catch (error) {
      console.error('Failed to recolor group:', error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={rootRef}
      data-no-drag=""
      className={cn('relative shrink-0', className)}
    >
      <button
        type="button"
        aria-label={`Change color of ${title}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        title="Change group color"
        disabled={busy}
        className="focus-visible:ring-ring/50 flex size-6 items-center justify-center rounded-md outline-none focus-visible:ring-3"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen((current) => !current);
        }}
      >
        <span
          aria-hidden
          className="size-3 rounded-full"
          style={{ backgroundColor: groupColor(color) }}
        />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={`Colors for ${title}`}
          className="bg-popover absolute top-full left-0 z-20 mt-1 flex w-36 flex-wrap gap-1 rounded-lg border p-1.5 shadow-md"
        >
          {GROUP_COLORS.map((entry) => (
            <button
              key={entry}
              type="button"
              role="option"
              aria-label={entry}
              aria-selected={entry === color}
              title={entry}
              disabled={busy}
              className={cn(
                'focus-visible:ring-ring/50 size-6 rounded-full outline-none focus-visible:ring-3',
                entry === color && 'ring-ring ring-2 ring-offset-1'
              )}
              style={{ backgroundColor: groupColor(entry) }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void pick(entry);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
