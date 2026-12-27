import React, { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { renameGroup } from '@/lib/rename-group';
import { cn } from '@/lib/utils';

interface GroupRenameProps {
  groupId: number;
  title: string;
  className?: string;
  /** Shown in place of the title when the group is not being renamed. */
  children: React.ReactNode;
}

export const GroupRename: React.FC<GroupRenameProps> = ({
  groupId,
  title,
  className,
  children,
}) => {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipBlur = useRef(false);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const cancel = () => {
    skipBlur.current = true;
    setEditing(false);
    setValue(title);
  };

  const save = async () => {
    if (busy) return;
    const name = value.trim();
    if (!name || name === title) {
      cancel();
      return;
    }
    setBusy(true);
    try {
      await renameGroup(groupId, name);
      skipBlur.current = true;
      setEditing(false);
    } catch (error) {
      console.error('Failed to rename group:', error);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <form
        data-no-drag=""
        className={cn('min-w-0 flex-1', className)}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Input
          ref={inputRef}
          aria-label={`Rename ${title}`}
          value={value}
          disabled={busy}
          className="h-7"
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => {
            if (skipBlur.current) {
              skipBlur.current = false;
              return;
            }
            void save();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              cancel();
            }
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        />
      </form>
    );
  }

  return (
    <div className={cn('flex min-w-0 flex-1 items-center gap-0.5', className)}>
      <div
        className="min-w-0 flex-1"
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setValue(title);
          setEditing(true);
        }}
      >
        {children}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-no-drag=""
        aria-label={`Rename ${title}`}
        title="Rename group"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setValue(title);
          setEditing(true);
        }}
      >
        <Pencil />
      </Button>
    </div>
  );
};
