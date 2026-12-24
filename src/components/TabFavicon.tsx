import React, { useState } from 'react';

interface TabFaviconProps {
  tab: Pick<chrome.tabs.Tab, 'favIconUrl' | 'title'>;
}

export const TabFavicon: React.FC<TabFaviconProps> = ({ tab }) => {
  const [failedUrl, setFailedUrl] = useState<string>();
  const { favIconUrl } = tab;

  if (favIconUrl && favIconUrl !== failedUrl) {
    return (
      <img
        src={favIconUrl}
        alt=""
        className="size-4 shrink-0 rounded-sm"
        onError={() => setFailedUrl(favIconUrl)}
      />
    );
  }

  return (
    <span
      aria-hidden
      className="bg-muted text-muted-foreground grid size-4 shrink-0 place-items-center rounded-sm text-[0.625rem] font-medium"
    >
      {(tab.title?.trim()[0] ?? '?').toUpperCase()}
    </span>
  );
};
