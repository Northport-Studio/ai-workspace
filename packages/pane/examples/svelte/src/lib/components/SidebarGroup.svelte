<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    label?: string;
    children: Snippet;
  }

  let { label, children }: Props = $props();
</script>

{#if label}<div class="p-side-label">{label}</div>{/if}
<nav class="p-nav" aria-label={label}>
  {@render children()}
</nav>
