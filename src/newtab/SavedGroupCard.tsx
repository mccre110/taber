import React, { useState } from 'react';
import { Maximize2, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { groupColor } from '@/lib/group-colors';
import type { SavedGroup } from '@/lib/saved-groups';
import { Favicon } from './Favicon';

interface SavedGroupCardProps {
  group: SavedGroup;
  onRestore: () => Promise<void>;
  onDelete: () => void;
}

const ICON_LIMIT = 8;

export const SavedGroupCard: React.FC<SavedGroupCardProps> = ({
  group,
  onRestore,
  onDelete,
}) => {
  const [isBusy, setIsBusy] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const title = group.title || 'Unnamed group';
  const count = `${group.tabs.length} ${group.tabs.length === 1 ? 'tab' : 'tabs'}`;

  return (
    <Card size="sm" className="gap-2 px-2">
      <div className="flex items-center gap-1 pr-0.5 pl-2">
        <span
          aria-hidden
          className="mr-1.5 ml-0.5 size-3 shrink-0 rounded-full border-2"
          style={{ borderColor: groupColor(group.color) }}
        />
        <h3 className="min-w-0 flex-1 truncate font-medium">{title}</h3>
        <span className="text-muted-foreground mr-1 shrink-0 text-xs">
          {count}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete ${title}`}
          title="Delete saved group"
          disabled={isBusy}
          onClick={() => setIsConfirming(true)}
        >
          <Trash2 />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Reopen ${title}`}
          title="Reopen group"
          disabled={isBusy}
          onClick={async () => {
            setIsBusy(true);
            await onRestore();
            setIsBusy(false);
          }}
        >
          <Maximize2 />
        </Button>
      </div>
      <ul aria-label="Tabs" className="flex h-6 items-center gap-2.5 px-2">
        {group.tabs.slice(0, ICON_LIMIT).map((tab, index) => (
          <li key={index} title={tab.title}>
            <Favicon url={tab.url} />
            <span className="sr-only">{tab.title}</span>
          </li>
        ))}
        {group.tabs.length > ICON_LIMIT && (
          <li className="text-muted-foreground text-xs">
            +{group.tabs.length - ICON_LIMIT}
          </li>
        )}
      </ul>

      <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {title}?</AlertDialogTitle>
            <AlertDialogDescription>
              Taber will forget this group and its {count}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setIsConfirming(false);
                onDelete();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};
