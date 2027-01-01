<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Hue, Rest } from '../types';
  import Breadcrumbs from './Breadcrumbs.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title'> {
    title?: string;
    crumbs?: { label: string; href?: string; hue?: Hue }[];
    lead?: Snippet;
    actions?: Snippet;
  }

  let { title, crumbs, lead, actions, class: cls, ...rest }: Props = $props();
</script>

<div {...rest} class={['p-main-head', cls]}>
  {#if crumbs}
    <Breadcrumbs items={crumbs} />
  {:else}
    <div class="p-main-title">{title}</div>
  {/if}
  {@render lead?.()}
  {#if actions}<div class="p-main-actions">{@render actions()}</div>{/if}
</div>
