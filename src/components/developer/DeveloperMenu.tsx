import React from 'react';
import { cn } from '@/lib/utils';
import { DeveloperLog } from './DeveloperLog';
import {
  CompareTabs,
  Diagnostics,
  PreviewGrouping,
  ResetSession,
} from './DeveloperTools';

/** Stacked in the popup, side by side in a tab. */
export const DeveloperMenu: React.FC<{ inTab?: boolean }> = ({
  inTab = false,
}) => (
  <div
    className={cn(
      'grid min-w-0 gap-6',
      inTab && 'lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)] lg:gap-10'
    )}
  >
    <DeveloperLog
      className={
        inTab ? 'h-[60vh] lg:h-[calc(100vh-19rem)] lg:min-h-80' : 'h-60'
      }
    />
    <div className="grid min-w-0 content-start gap-6">
      <Diagnostics />
      <PreviewGrouping />
      <CompareTabs />
      <ResetSession />
    </div>
  </div>
);
