<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>> {
    size?: 'sm' | 'md';
    plain?: boolean;
    label?: string;
    children: Snippet;
  }

  let { size = 'md', plain = false, label, children, class: cls, ...rest }: Props = $props();
</script>

<div {...rest} class={['p-toolbar', size === 'sm' && 'sm', { plain }, cls]} role="toolbar" aria-label={label}>
  {@render children()}
</div>
