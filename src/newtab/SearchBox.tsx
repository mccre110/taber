import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { tabHost } from '@/lib/tabs';
import { cn } from '@/lib/utils';
import { Favicon } from './Favicon';
import { goOrSearch, switchTo } from './actions';
import { groupColor } from '@/lib/group-colors';
import { matchTabs, toAddress, type TaskGroup } from './model';

interface SearchBoxProps {
  tasks: TaskGroup[];
  loose: chrome.tabs.Tab[];
}

const MATCH_LIMIT = 6;

export const SearchBox: React.FC<SearchBoxProps> = ({ tasks, loose }) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Chrome keeps focus in the address bar on a new tab, so offer a way in.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !target.closest('input, textarea, [contenteditable], [role="dialog"]')
      ) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const text = query.trim();
  const matches = matchTabs(text, tasks, loose, MATCH_LIMIT);
  const showList = isOpen && text !== '';
  const address = toAddress(text);
  // Option 0 is the web; open tabs follow it.
  const current = Math.min(active, matches.length);

  const choose = (index: number) => {
    const action =
      index === 0 ? goOrSearch(text) : switchTo(matches[index - 1].tab);
    action.catch((error) => console.error('Search failed:', error));
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const count = matches.length + 1;
    if (event.key === 'Escape') {
      if (showList) setIsOpen(false);
      else setQuery('');
    } else if (event.key === 'Enter' && text) {
      event.preventDefault();
      choose(showList ? current : 0);
    } else if (text && event.key === 'ArrowDown') {
      event.preventDefault();
      setIsOpen(true);
      setActive((current + 1) % count);
    } else if (text && event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
      setActive((current - 1 + count) % count);
    }
  };

  const optionProps = (index: number) => ({
    id: `${listId}-${index}`,
    role: 'option' as const,
    'aria-selected': index === current,
    className: cn(
      'flex h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm',
      index === current && 'bg-muted'
    ),
    onMouseMove: () => setActive(index),
    // Keep focus in the input so that blur does not close the list first.
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => choose(index),
  });

  return (
    <div className="relative">
      <Search
        aria-hidden
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2"
      />
      <Input
        ref={inputRef}
        role="combobox"
        aria-label="Search the web and open tabs"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${current}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Search the web and open tabs"
        className="h-12 rounded-xl pr-12 pl-11 md:text-base"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        onKeyDown={onKeyDown}
      />
      {!query && (
        <kbd
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 rounded-md border px-1.5 font-mono text-xs leading-5"
        >
          /
        </kbd>
      )}
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Results"
          className="bg-popover text-popover-foreground absolute inset-x-0 top-full z-20 mt-2 rounded-xl border p-1.5 shadow-lg"
        >
          <li {...optionProps(0)}>
            {address ? (
              <ArrowRight className="text-muted-foreground size-4 shrink-0" />
            ) : (
              <Search className="text-muted-foreground size-4 shrink-0" />
            )}
            <span className="truncate">
              {address ? `Go to ${text}` : `Search the web for “${text}”`}
            </span>
          </li>
          {matches.map(({ tab, task }, index) => (
            <li key={tab.id} {...optionProps(index + 1)}>
              <Favicon url={tab.url} fallback={tab.favIconUrl} />
              <span className="min-w-0 flex-1 truncate">{tab.title}</span>
              <span className="text-muted-foreground flex max-w-40 shrink-0 items-center gap-1.5 text-xs">
                {task && (
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: groupColor(task.color) }}
                  />
                )}
                <span className="truncate">
                  {task ? task.title : tabHost(tab.url)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
