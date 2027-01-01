<script lang="ts">
  import type { SVGAttributes } from 'svelte/elements';
  import { iconHref } from '../icons';
  import type { IconSize, ObjectType, Rest } from '../types';

  interface Props extends Rest<SVGAttributes<SVGSVGElement>, 'name'> {
    name: string;
    size?: IconSize;
    tint?: ObjectType;
    spin?: boolean;
  }

  let { name, size = 'md', tint, spin = false, class: cls, ...rest }: Props = $props();
</script>

<svg
  {...rest}
  class={['p-i', size !== 'md' && size, tint && `o-${tint}`, spin && 'spin', cls]}
  aria-hidden="true"><use href={iconHref(name)} /></svg>
