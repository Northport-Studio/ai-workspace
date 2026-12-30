<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    title?: string;
    interactive?: boolean;
    head?: Snippet;
    children: Snippet;
    footer?: Snippet;
  }

  let { title, interactive = false, head, children, footer }: Props = $props();
</script>

<div class={['p-card', { interactive }]}>
  {#if title || head}
    <div class="p-card-head">{title}{@render head?.()}</div>
  {/if}
  <div class="p-card-body">{@render children()}</div>
  {#if footer}<div class="p-card-foot">{@render footer()}</div>{/if}
</div>
