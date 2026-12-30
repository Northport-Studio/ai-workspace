<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  // Rest props and `class` go to the `nav` (the label above it is a sibling).
  interface Props extends Rest<HTMLAttributes<HTMLElement>> {
    label?: string;
    children: Snippet;
  }

  let { label, children, class: cls, ...rest }: Props = $props();
</script>

{#if label}<div class="p-side-label">{label}</div>{/if}
<nav aria-label={label} {...rest} class={['p-nav', cls]}>
  {@render children()}
</nav>
