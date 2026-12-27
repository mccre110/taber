import React from 'react';
import { GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Six-dot handle shown on hover so a tab looks movable. */
export const DragHandle: React.FC<{ className?: string }> = ({ className }) => (
  <span
    aria-hidden
    className={cn(
      'tab-drag-handle text-muted-foreground flex shrink-0 cursor-grab items-center',
      className
    )}
  >
    <GripVertical className="size-4" />
  </span>
);
