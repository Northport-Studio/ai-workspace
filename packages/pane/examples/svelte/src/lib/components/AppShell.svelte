<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    contained?: boolean;
    rail: Snippet;
    sidebar?: Snippet;
    main: Snippet;
    agentPanel?: Snippet;
    statusbar?: Snippet;
  }

  let { contained = false, rail, sidebar, main, agentPanel, statusbar }: Props = $props();
</script>

<div class={['p-shell', { 'no-side': !sidebar, 'has-agent': !!agentPanel, contained }]}>
  {@render rail()}
  {#if sidebar}<aside class="p-sidebar">{@render sidebar()}</aside>{/if}
  <section class="p-main">{@render main()}</section>
  {#if agentPanel}{@render agentPanel()}{/if}
  {#if statusbar}{@render statusbar()}{/if}
</div>
