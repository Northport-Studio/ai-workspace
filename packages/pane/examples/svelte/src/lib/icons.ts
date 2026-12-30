// Both come from the package exports (`@yard/pane/icons.svg`, `@yard/pane/yard-mark.svg`); vite.config.ts maps
// every export of ../../package.json, so this works without installing the package.
import sprite from '@yard/pane/icons.svg?url';
import yardMark from '@yard/pane/yard-mark.svg?url';

export { yardMark };

export function iconHref(name: string): string {
  return `${sprite}#i-${name}`;
}
