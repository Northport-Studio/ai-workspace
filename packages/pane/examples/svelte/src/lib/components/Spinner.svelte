<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest, Size } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    size?: Size;
    label?: string;
  }

  let { size = 'md', label = 'Loading', class: cls, ...rest }: Props = $props();
</script>

<span {...rest} class={['p-spinner', size !== 'md' && size, cls]} role="status" aria-label={label}></span>
