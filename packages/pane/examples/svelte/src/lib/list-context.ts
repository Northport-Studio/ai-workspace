import { getContext, setContext } from 'svelte';

const KEY = Symbol('pane-list');

export interface ListContext {
  forced: number;
}

export const setListContext = (ctx: ListContext) => setContext(KEY, ctx);
export const getListContext = () => getContext<ListContext | undefined>(KEY);

// Arrow keys move the selection by clicking the neighbouring row, so each row keeps its own onpress.
export function moveSelection(e: KeyboardEvent, container: HTMLElement, rowSelector: string): void {
  const step: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity };
  if (!(e.key in step)) return;
  const rows = [...container.querySelectorAll<HTMLElement>(rowSelector)].filter((r) => r.offsetParent !== null);
  if (!rows.length) return;
  e.preventDefault();
  const cur = rows.findIndex((r) => r.classList.contains('is-selected'));
  const d = step[e.key];
  const next = d === -Infinity ? 0 : d === Infinity ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, cur + d));
  rows[next].click();
  rows[next].scrollIntoView({ block: 'nearest' });
}
