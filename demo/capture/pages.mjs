// Simple pages for the sample tabs. Titles and URLs come from the landing page,
// so the video, the screenshots and the live demo all show the same tabs.
import SAMPLE_TABS from '../../site/src/lib/sample-tabs.json' with { type: 'json' };

const CONTENT = {
  'Flights to Lisbon': {
    color: '#1a73e8',
    icon: 'F',
    rows: [
      ['Tue 12 May', '08:40 to 11:25', 'Direct'],
      ['Wed 13 May', '13:05 to 15:50', 'Direct'],
      ['Thu 14 May', '17:30 to 22:10', '1 stop'],
      ['Sat 16 May', '07:15 to 10:00', 'Direct'],
    ],
  },
  'useEffect cleanup guide': {
    color: '#087ea4',
    icon: 'R',
    rows: [
      ['Basics', 'Return a function from the effect', '1'],
      ['Fetching', 'Cancel requests that are still open', '2'],
      ['Events', 'Remove listeners you added', '3'],
      ['Timers', 'Clear timers and intervals', '4'],
    ],
  },
  'How to bake bread at home': {
    color: '#b8500a',
    icon: 'B',
    rows: [
      ['Mix', 'Flour, water, salt and yeast', '10 min'],
      ['Rise', 'Cover and leave somewhere warm', '90 min'],
      ['Shape', 'Fold, then rest in a tin', '40 min'],
      ['Bake', 'Hot oven, with steam', '35 min'],
    ],
  },
  'Hotels in Lisbon': {
    color: '#d01884',
    icon: 'H',
    rows: [
      ['Casa do Beco', 'Two minutes from the tram', '3 nights'],
      ['Miradouro Rooms', 'Terrace over the river', '3 nights'],
      ['Pátio Azul', 'Quiet courtyard', '3 nights'],
      ['Largo House', 'Next to the market', '3 nights'],
    ],
  },
  Inbox: {
    color: '#5f6368',
    icon: 'M',
    rows: [
      ['Ana', 'Review the race fix before lunch?', '09:12'],
      ['Team', 'Notes from Monday', '08:47'],
      ['Library', 'Your book is ready to collect', '08:05'],
      ['Joe', 'Saturday plans', 'Yesterday'],
    ],
  },
  'useEffect runs twice': {
    color: '#e8710a',
    icon: 'A',
    rows: [
      ['Accepted', 'Strict Mode mounts components twice', '42'],
      ['Answer', 'Add a cleanup function', '17'],
      ['Answer', 'Check the dependency array', '9'],
      ['Comment', 'Same here, in development only', '3'],
    ],
  },
  'Lisbon travel guide': {
    color: '#188038',
    icon: 'T',
    rows: [
      ['Alfama', 'Old town, best on foot', 'Day 1'],
      ['Belém', 'Tower and monastery', 'Day 2'],
      ['Graça', 'Viewpoints at sunset', 'Day 2'],
      ['Sintra', 'Palaces, 40 minutes by train', 'Day 3'],
    ],
  },
  'Sourdough loaf recipe': {
    color: '#8d5524',
    icon: 'S',
    rows: [
      ['Flour', '500 g', '100%'],
      ['Water', '350 g', '70%'],
      ['Starter', '100 g', '20%'],
      ['Salt', '10 g', '2%'],
    ],
  },
  'Fix useEffect race': {
    color: '#24292f',
    icon: 'C',
    rows: [
      ['src/search.tsx', 'Abort the stale request', '+12 −4'],
      ['src/results.tsx', 'Ignore late responses', '+6 −2'],
      ['src/search.test.tsx', 'Cover fast typing', '+31 −0'],
      ['CHANGELOG.md', 'Note the fix', '+1 −0'],
    ],
  },
};

export const PAGES = SAMPLE_TABS.map((tab) => {
  const content = CONTENT[tab.title];
  if (!content) throw new Error(`No page content for "${tab.title}".`);
  return { ...tab, ...content };
});

export function renderPage({ title, color, icon, rows, url }) {
  const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><text x="16" y="23" font-family="Arial, sans-serif" font-size="20" font-weight="700" text-anchor="middle" fill="#fff">${icon}</text></svg>`;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>${title}</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(favicon)}">
<style>
  body { margin: 0; font: 16px/1.5 Inter, Arial, sans-serif; color: #1f1f1f; }
  header { background: ${color}; color: #fff; padding: 14px 48px; font-weight: 600; }
  main { padding: 36px 48px; max-width: 620px; }
  h1 { margin: 0 0 24px; font-size: 32px; letter-spacing: -0.02em; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: 170px 1fr auto; gap: 16px; padding: 16px 0; border-top: 1px solid #e5e5e5; }
  b { font-weight: 600; }
  i { font-style: normal; color: #5f6368; }
</style>
<header>${new URL(url).hostname}</header>
<main>
  <h1>${title}</h1>
  <ul>${rows
    .map(([a, b, c]) => `<li><b>${a}</b><span>${b}</span><i>${c}</i></li>`)
    .join('')}</ul>
</main>
</html>`;
}
