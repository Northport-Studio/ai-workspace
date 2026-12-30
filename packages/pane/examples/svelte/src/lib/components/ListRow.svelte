<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { ObjectType, Rest } from '../types';
  import { getListContext } from '../list-context';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title' | 'draggable'> {
    title?: string;
    sub?: string;
    icon?: string;
    tint?: ObjectType;
    meta?: string;
    selected?: boolean;
    focused?: boolean;
    checked?: boolean;
    multi?: boolean;
    unread?: boolean;
    draggable?: boolean;
    onpress?: () => void;
    oncheck?: (checked: boolean) => void;
    lead?: Snippet;
    trailing?: Snippet;
    children?: Snippet;
  }

  let {
    title,
    sub,
    icon,
    tint,
    meta,
    selected = false,
    focused = false,
    checked,
    multi = false,
    unread = false,
    draggable = false,
    onpress,
    oncheck,
    lead,
    trailing,
    children,
    class: cls,
    ...rest
  }: Props = $props();

  // A focused row makes its list render the solid selection.
  const list = getListContext();
  $effect(() => {
    if (!focused || !list) return;
    list.forced++;
    return () => {
      list.forced--;
    };
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events (the parent List handles arrow keys) -->
<div
  {...rest}
  class={['p-row', { multi, tall: !!sub && !children && !multi, unread, 'is-selected': selected, 'is-checked': checked }, cls]}
  role="option"
  aria-selected={selected}
  tabindex="-1"
  draggable={draggable || undefined}
  onclick={onpress}
>
  {#if multi}<span class="p-unread"></span>{/if}
  {#if checked !== undefined}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <label class="p-check" onclick={(e) => e.stopPropagation()}>
      <input type="checkbox" {checked} aria-label="Select {title}" onchange={(e) => oncheck?.(e.currentTarget.checked)} /><span
        class="p-box"
      ></span>
    </label>
  {/if}
  {@render lead?.()}
  {#if icon}<Icon name={icon} {tint} />{/if}
  {#if children}
    {@render children()}
  {:else if sub}
    <div class="p-row-main"><span class="p-row-title">{title}</span><span class="p-row-sub">{sub}</span></div>
  {:else}
    <span class="p-row-title">{title}</span>
  {/if}
  {#if meta}<span class="p-row-meta">{meta}</span>{/if}
  {@render trailing?.()}
</div>
