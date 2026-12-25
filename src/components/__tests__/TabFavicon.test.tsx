// Unit tests for tab icons, which must never load from the tab's site
import { fireEvent, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TabFavicon } from '../TabFavicon';
import { Favicon } from '@/newtab/Favicon';

const URL = 'https://mail.example.com/inbox';
const REMOTE_ICON = 'https://mail.example.com/icon.png';
const DATA_ICON = 'data:image/png;base64,AAAA';

const image = (container: HTMLElement) => container.querySelector('img');

describe('TabFavicon', () => {
  it("should use the browser's favicon lookup, not the site's address", () => {
    const { container } = render(
      <TabFavicon tab={{ title: 'Mail', url: URL, favIconUrl: REMOTE_ICON }} />
    );
    expect(image(container)?.src).toMatch(
      /^chrome-extension:\/\/.*_favicon\/\?pageUrl=https%3A%2F%2Fmail/
    );
  });

  it('should look the icon up again once a loading tab has one', () => {
    const tab = { title: 'Mail', url: URL };
    const { container, rerender } = render(<TabFavicon tab={tab} />);
    const before = image(container)?.src;
    rerender(<TabFavicon tab={{ ...tab, favIconUrl: REMOTE_ICON }} />);
    expect(image(container)?.src).not.toBe(before);
  });

  it('should show a letter when the lookup fails and the icon is remote', () => {
    const { container } = render(
      <TabFavicon tab={{ title: 'Mail', url: URL, favIconUrl: REMOTE_ICON }} />
    );
    fireEvent.error(image(container)!);
    expect(image(container)).toBeNull();
    expect(container).toHaveTextContent('M');
  });

  it('should use an embedded icon when the lookup fails, as in Firefox', () => {
    const { container } = render(
      <TabFavicon tab={{ title: 'Mail', url: URL, favIconUrl: DATA_ICON }} />
    );
    fireEvent.error(image(container)!);
    expect(image(container)?.src).toBe(DATA_ICON);
  });
});

describe('Favicon', () => {
  it('should never load a remote fallback on the new tab page', () => {
    const { container } = render(<Favicon url={URL} fallback={REMOTE_ICON} />);
    fireEvent.error(image(container)!);
    expect(image(container)).toBeNull();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });
});
