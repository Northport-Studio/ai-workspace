<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';
  import Icon from './Icon.svelte';

  interface PhoneTab {
    value: string;
    label: string;
    icon: string;
  }

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title'> {
    title: string;
    sub?: string;
    tabs?: PhoneTab[];
    tab?: string;
    ontab?: (value: string) => void;
    children: Snippet;
  }

  let { title, sub, tabs, tab, ontab, children, class: cls, ...rest }: Props = $props();
</script>

<div {...rest} class={['p-phone', cls]} style:height="100%">
  <div class="p-topbar">
    <button type="button" class="p-ib" aria-label="Menu"><Icon name="menu" /></button>
    <div class="p-topbar-title">{title}{#if sub}<small>{sub}</small>{/if}</div>
    <button type="button" class="p-ib" aria-label="Search"><Icon name="search" /></button>
  </div>
  <div class="p-phone-body">{@render children()}</div>
  {#if tabs}
    <nav class="p-tabbar">
      {#each tabs as t (t.value)}
        <button
          type="button"
          class="p-tabbar-item"
          aria-current={t.value === tab ? 'page' : undefined}
          onclick={() => ontab?.(t.value)}><Icon name={t.icon} /><span>{t.label}</span></button
        >
      {/each}
    </nav>
  {/if}
</div>
