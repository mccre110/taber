import React, { useState } from 'react';
import { Button } from '@/components/ui/button';

interface ExpandableListProps<T> {
  items: T[];
  limit: number;
  children: (item: T) => React.ReactNode;
}

/** A list that shows its first items and a button for the rest. */
export function ExpandableList<T>({
  items,
  limit,
  children,
}: ExpandableListProps<T>) {
  const [expanded, setExpanded] = useState(false);
  // A button that reveals a single row takes the space of that row.
  const collapsible = items.length > limit + 1;
  const visible = collapsible && !expanded ? items.slice(0, limit) : items;

  return (
    <>
      <ul>{visible.map(children)}</ul>
      {collapsible && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground w-full justify-start px-2"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : `Show ${items.length - limit} more`}
        </Button>
      )}
    </>
  );
}
