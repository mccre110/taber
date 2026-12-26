// The developer log: what an entry holds, and how it reads on screen and copied.

/** In storage.local. Present only while Developer mode is on. */
export const DEVELOPER_MODE_KEY = 'developerMode';
/** In storage.session, so it never outlives the browser session. */
export const DEVELOPER_LOG_KEY = 'developerLog';

export const LOG_LEVELS = {
  info: 'Info',
  warning: 'Warning',
  error: 'Error',
} as const;
export type LogLevel = keyof typeof LOG_LEVELS;

export const LOG_AREAS = {
  start: 'Start-up and settings',
  run: 'Grouping runs',
  tabs: 'Tabs and windows',
  groups: 'Groups',
  titles: 'Title matching',
  browser: 'Browser errors',
} as const;
export type LogArea = keyof typeof LOG_AREAS;

export interface LoggedTab {
  id: number;
  windowId: number;
  /** Set for private tabs, which never have a title or address here. */
  private?: true;
  title?: string;
  address?: string;
  note?: string;
}

export interface LogLine {
  /**
   * Never holds a title, address or group name, so that a copy can leave them
   * out. `{name}` marks where the group name goes.
   */
  message: string;
  groupName?: string;
  tabs?: LoggedTab[];
  /** Tabs left out of `tabs` to keep the entry small. */
  moreTabs?: number;
}

export interface LogEntry extends LogLine {
  id: number;
  at: number;
  level: LogLevel;
  area: LogArea;
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

export function formatTime(at: number): string {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/** Local date and time with the UTC offset, for the top of a copy. */
export function formatDateTime(at: number): string {
  const date = new Date(at);
  const offset = -date.getTimezoneOffset();
  const hours = pad(Math.floor(Math.abs(offset) / 60));
  const zone = `UTC${offset < 0 ? '-' : '+'}${hours}:${pad(Math.abs(offset) % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${formatTime(at).slice(0, 8)} ${zone}`;
}

export function formatMessage(line: LogLine, withNames: boolean): string {
  const name = withNames && line.groupName ? ` “${line.groupName}”` : '';
  return line.message.replace(' {name}', () => name);
}

export function formatTab(tab: LoggedTab, withNames: boolean): string {
  const place = `Tab ${tab.id} in ${tab.private ? 'private ' : ''}window ${tab.windowId}`;
  const title = withNames && tab.title ? `: “${tab.title}”` : '';
  const address = withNames && tab.address ? ` ${tab.address}` : '';
  return `${place}${title}${address}${tab.note ? ` (${tab.note})` : ''}`;
}

/** A line and its tabs as plain text. */
export function formatLine(line: LogLine, withNames: boolean): string[] {
  return [
    formatMessage(line, withNames),
    ...(line.tabs ?? []).map((tab) => `    - ${formatTab(tab, withNames)}`),
    ...(line.moreTabs ? [`    - and ${line.moreTabs} more tabs`] : []),
  ];
}

export function formatLog(
  entries: LogEntry[],
  options: { withNames: boolean; version: string; now: number }
): string {
  const { withNames, version, now } = options;
  return [
    `Taber ${version} developer log, copied ${formatDateTime(now)}`,
    withNames
      ? 'INCLUDES tab titles, addresses and group names.'
      : 'Tab titles, addresses and group names are left out.',
    '',
    ...entries.flatMap((entry) => {
      const [message, ...tabs] = formatLine(entry, withNames);
      return [
        `${formatTime(entry.at)} ${LOG_LEVELS[entry.level].toUpperCase()} [${LOG_AREAS[entry.area]}] ${message}`,
        ...tabs,
      ];
    }),
  ].join('\n');
}

export interface TabComparison {
  verdict: string;
  /** Missing when Taber does not compare the two tabs at all. */
  score?: number;
  threshold: number;
  signals: Array<{ name: string; value: number; weight: number }>;
}

export type DeveloperMessage =
  | { action: 'setDeveloperMode'; enabled: boolean }
  | { action: 'clearDeveloperLog' }
  | { action: 'getDiagnostics' }
  | { action: 'previewGrouping' }
  | { action: 'runGroupingNow' }
  | { action: 'compareTabs'; tabIds: [number, number] }
  | { action: 'resetSession' };

export async function sendDeveloperMessage<T = undefined>(
  message: DeveloperMessage
): Promise<T> {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.success) {
    throw new Error(response?.error || `${message.action} failed`);
  }
  return response.result;
}
