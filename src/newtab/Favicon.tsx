import React, { useState } from 'react';
import { Globe } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FaviconProps {
  url?: string;
  /** Used where the browser has no built-in favicon lookup, as in Firefox. */
  fallback?: string;
  /** Shown when no icon loads. */
  placeholder?: React.ReactElement;
  className?: string;
}

/** Loading an icon from its site would tell the site that Taber was opened. */
const isRemote = (source: string) => /^https?:/i.test(source);

export const Favicon: React.FC<FaviconProps> = ({
  url,
  fallback,
  placeholder,
  className,
}) => {
  // The extra parameter makes the browser look again once a loading tab's icon
  // is known, instead of reusing the default icon it already returned.
  const known = fallback ? '&known=1' : '';
  const sources = [
    url &&
      chrome.runtime.getURL(
        `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32${known}`
      ),
    fallback && !isRemote(fallback) && fallback,
  ].filter(Boolean) as string[];
  const [failed, setFailed] = useState<string[]>([]);
  const src = sources.find((source) => !failed.includes(source));

  if (!src) {
    return (
      placeholder ?? (
        <Globe
          aria-hidden
          className={cn('text-muted-foreground size-4 shrink-0', className)}
        />
      )
    );
  }
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      className={cn('size-4 shrink-0 rounded-sm', className)}
      onError={() => setFailed((previous) => [...previous, src])}
    />
  );
};
