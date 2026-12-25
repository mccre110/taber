import { useEffect, useState } from 'react';

/**
 * A live value from extension storage. Reading storage directly leaves the
 * background worker asleep, unlike a message to it.
 */
export function useStoredValue<T>(
  area: 'local' | 'session',
  key: string
): { isLoaded: boolean; value: T | undefined } {
  const [state, setState] = useState<{
    isLoaded: boolean;
    value: T | undefined;
  }>({ isLoaded: false, value: undefined });

  useEffect(() => {
    let changed = false;
    const handleChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName !== area || !changes[key]) return;
      changed = true;
      setState({ isLoaded: true, value: changes[key].newValue });
    };
    chrome.storage.onChanged.addListener(handleChange);
    chrome.storage[area]
      .get([key])
      .then((result) => {
        if (!changed) setState({ isLoaded: true, value: result[key] });
      })
      .catch((error) => console.error(`Failed to read ${key}:`, error));
    return () => {
      changed = true;
      chrome.storage.onChanged.removeListener(handleChange);
    };
  }, [area, key]);

  return state;
}
