import React, { useState } from 'react';
import { Globe } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FaviconProps {
  url?: string;
  /** Used where the browser has no built-in favicon lookup, as in Firefox. */
  fallback?: string;
  className?: string;
}

export const Favicon: React.FC<FaviconProps> = ({
  url,
  fallback,
  className,
}) => {
  const sources = [
    url &&
      chrome.runtime.getURL(
        `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`
      ),
    fallback,
  ].filter(Boolean) as string[];
  const [failed, setFailed] = useState<string[]>([]);
  const src = sources.find((source) => !failed.includes(source));

  if (!src) {
    return (
      <Globe
        aria-hidden
        className={cn('text-muted-foreground size-4 shrink-0', className)}
      />
    );
  }
  return (
    <img
      src={src}
      alt=""
      className={cn('size-4 shrink-0 rounded-sm', className)}
      onError={() => setFailed((previous) => [...previous, src])}
    />
  );
};
