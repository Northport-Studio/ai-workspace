<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>> {
    contained?: boolean;
    rail: Snippet;
    sidebar?: Snippet;
    main: Snippet;
    agentPanel?: Snippet;
    statusbar?: Snippet;
  }

  let { contained = false, rail, sidebar, main, agentPanel, statusbar, class: cls, ...rest }: Props = $props();
</script>

<div {...rest} class={['p-shell', { 'no-side': !sidebar, 'has-agent': !!agentPanel, contained }, cls]}>
  {@render rail()}
  {#if sidebar}<aside class="p-sidebar">{@render sidebar()}</aside>{/if}
  <section class="p-main">{@render main()}</section>
  {#if agentPanel}{@render agentPanel()}{/if}
  {#if statusbar}{@render statusbar()}{/if}
</div>
