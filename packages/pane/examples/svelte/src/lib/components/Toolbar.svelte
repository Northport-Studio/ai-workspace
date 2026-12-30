<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    size?: 'sm' | 'md';
    plain?: boolean;
    label?: string;
    children: Snippet;
  }

  let { size = 'md', plain = false, label, children }: Props = $props();
</script>

<div class={['p-toolbar', size === 'sm' && 'sm', { plain }]} role="toolbar" aria-label={label}>
  {@render children()}
</div>
