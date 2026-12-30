export type Page = 'gallery' | 'inbox' | 'board' | 'settings';

const PAGES: Page[] = ['gallery', 'inbox', 'board', 'settings'];

function parse(): Page {
  const name = location.hash.replace(/^#/, '').split('?')[0];
  return PAGES.includes(name as Page) ? (name as Page) : 'gallery';
}

export const route = $state({ page: parse() });

addEventListener('hashchange', () => {
  route.page = parse();
});

export const wantsDark = () => /[?&]dark\b/.test(location.hash);
