import sprite from '../../../../assets/icons/icons.svg?url';
import yardMark from '../../../../assets/logo/yard-mark.svg?url';

export { yardMark };

export function iconHref(name: string): string {
  return `${sprite}#i-${name}`;
}
