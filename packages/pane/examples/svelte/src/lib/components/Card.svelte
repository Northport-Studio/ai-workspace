<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title'> {
    title?: string;
    interactive?: boolean;
    head?: Snippet;
    children: Snippet;
    footer?: Snippet;
  }

  let { title, interactive = false, head, children, footer, class: cls, ...rest }: Props = $props();
</script>

<div {...rest} class={['p-card', { interactive }, cls]}>
  {#if title || head}
    <div class="p-card-head">{title}{@render head?.()}</div>
  {/if}
  <div class="p-card-body">{@render children()}</div>
  {#if footer}<div class="p-card-foot">{@render footer()}</div>{/if}
</div>
