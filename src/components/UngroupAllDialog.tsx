import React from 'react';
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

interface UngroupAllDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whether auto-grouping is on and will group the tabs again. */
  willRegroup: boolean;
  onConfirm: () => void;
}

export const UngroupAllDialog: React.FC<UngroupAllDialogProps> = ({
  open,
  onOpenChange,
  willRegroup,
  onConfirm,
}) => {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ungroup all tabs?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes the tab groups Taber made in every window. Groups you
            made stay as they are. Your tabs stay open.
            {willRegroup &&
              ' Auto-grouping is on, so Taber will group them again at its next check.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              onOpenChange(false);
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
