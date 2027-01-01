<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Hue, Rest, Size } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    initials: string;
    hue: Hue;
    size?: Size | 'xl';
  }

  let { initials, hue, size = 'md', class: cls, ...rest }: Props = $props();
</script>

<span {...rest} class={['p-avatar', size !== 'md' && size, `p-hue${hue}`, cls]}>{initials}</span>
