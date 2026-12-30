<script lang="ts">
  import type { Hue } from '../types';
  import Icon from './Icon.svelte';

  interface Crumb {
    label: string;
    href?: string;
    hue?: Hue;
  }

  interface Props {
    items: Crumb[];
  }

  let { items }: Props = $props();
</script>

<nav class="p-crumbs" aria-label="Location">
  {#each items as c, i (i)}
    {#if i > 0}<Icon name="chevron-right" />{/if}
    {#if c.href && i < items.length - 1}
      <a href={c.href} class={{ 'p-crumb-proj': !!c.hue }}
        >{#if c.hue}<span class="p-pdot p-hue{c.hue}" aria-hidden="true"></span>{/if}{c.label}</a
      >
    {:else}
      <span aria-current={i === items.length - 1 ? 'page' : undefined}>{c.label}</span>
    {/if}
  {/each}
</nav>
