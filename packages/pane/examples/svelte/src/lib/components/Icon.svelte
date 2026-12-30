<script lang="ts">
  import { iconHref } from '../icons';
  import type { IconSize, ObjectType } from '../types';

  interface Props {
    name: string;
    size?: IconSize;
    tint?: ObjectType;
    spin?: boolean;
    class?: string;
  }

  let { name, size = 'md', tint, spin = false, class: cls = '' }: Props = $props();
</script>

<svg
  class={['p-i', size !== 'md' && size, tint && `o-${tint}`, spin && 'spin', cls]}
  aria-hidden="true"><use href={iconHref(name)} /></svg>
