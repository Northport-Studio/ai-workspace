import { useEffect, useState } from 'react';
import { ToastProvider } from './components';
import { Board } from './pages/Board';
import { Gallery } from './pages/Gallery';
import { Inbox } from './pages/Inbox';
import { Settings } from './pages/Settings';

export type PageId = 'gallery' | 'inbox' | 'board' | 'settings';
const pages: PageId[] = ['gallery', 'inbox', 'board', 'settings'];

/** Hash routes: #inbox, #board, #settings, #gallery. "?dark" turns on the dark theme. */
function readHash() {
  const [path, query = ''] = window.location.hash.replace(/^#/, '').split('?');
  const page = (pages.includes(path as PageId) ? path : 'gallery') as PageId;
  return { page, dark: query.split('&').includes('dark') };
}

export function App() {
  const [route, setRoute] = useState(readHash);
  const [dark, setDark] = useState(route.dark);

  useEffect(() => {
    const onHash = () => setRoute(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (dark) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
  }, [dark]);

  return (
    <ToastProvider>
      {route.page === 'inbox' && <Inbox />}
      {route.page === 'board' && <Board />}
      {route.page === 'settings' && <Settings />}
      {route.page === 'gallery' && <Gallery dark={dark} onDark={setDark} />}
    </ToastProvider>
  );
}
