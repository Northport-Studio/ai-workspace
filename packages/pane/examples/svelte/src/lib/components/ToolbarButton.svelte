<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import type { Rest } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLButtonAttributes> {
    icon?: string;
    label?: string;
    iconOnly?: boolean;
    pressed?: boolean;
    expanded?: boolean;
    disabled?: boolean;
    onpress?: (e: MouseEvent) => void;
    children?: Snippet;
  }

  let {
    icon,
    label,
    iconOnly = false,
    pressed,
    expanded,
    disabled = false,
    onpress,
    children,
    class: cls,
    ...rest
  }: Props = $props();
</script>

<button
  type="button"
  {...rest}
  class={[iconOnly ? 'p-ib' : 'p-tbtn', cls]}
  aria-label={iconOnly ? label : undefined}
  aria-pressed={pressed}
  aria-expanded={expanded}
  {disabled}
  onclick={onpress}
>
  {#if icon}<Icon name={icon} />{/if}
  {#if !iconOnly}{#if children}{@render children()}{:else}{label}{/if}{/if}
</button>
