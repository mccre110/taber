import React, { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

interface UngroupAllDialogProps {
  /** The button that opens the dialog. */
  trigger: React.ReactElement<Record<string, unknown>>;
  /** Whether auto-grouping is on and will group the tabs again. */
  willRegroup: boolean;
  onConfirm: () => void;
}

export const UngroupAllDialog: React.FC<UngroupAllDialogProps> = ({
  trigger,
  willRegroup,
  onConfirm,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={trigger} />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ungroup all tabs?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes the tab groups in every window, including ones you
            made. Your tabs stay open.
            {willRegroup &&
              ' Auto-grouping is on, so Taber will group them again at its next check.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            Ungroup all
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
