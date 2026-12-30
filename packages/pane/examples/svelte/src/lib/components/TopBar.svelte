<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Hue } from '../types';
  import Breadcrumbs from './Breadcrumbs.svelte';

  interface Props {
    title?: string;
    crumbs?: { label: string; href?: string; hue?: Hue }[];
    lead?: Snippet;
    actions?: Snippet;
  }

  let { title, crumbs, lead, actions }: Props = $props();
</script>

<div class="p-main-head">
  {#if crumbs}
    <Breadcrumbs items={crumbs} />
  {:else}
    <div class="p-main-title">{title}</div>
  {/if}
  {@render lead?.()}
  {#if actions}<div class="p-main-actions">{@render actions()}</div>{/if}
</div>
