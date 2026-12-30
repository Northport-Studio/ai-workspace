<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { ButtonVariant, Size } from '../types';
  import Icon from './Icon.svelte';

  interface Props {
    variant?: ButtonVariant;
    size?: Size;
    icon?: string;
    iconOnly?: boolean;
    label?: string;
    loading?: boolean;
    disabled?: boolean;
    pressed?: boolean;
    caret?: boolean;
    expanded?: boolean;
    class?: string;
    title?: string;
    onpress?: (e: MouseEvent) => void;
    children?: Snippet;
  }

  let {
    variant = 'default',
    size = 'md',
    icon,
    iconOnly = false,
    label,
    loading = false,
    disabled = false,
    pressed,
    caret = false,
    expanded,
    class: cls = '',
    title,
    onpress,
    children,
  }: Props = $props();

  const variantClass = $derived(variant === 'default' ? '' : variant === 'dangerGhost' ? 'danger-ghost' : variant);
  // Ghost icon-only buttons are the flat .p-ib used in toolbars and heads.
  const flat = $derived(iconOnly && variant === 'ghost');
</script>

<button
  type="button"
  class={flat
    ? ['p-ib', size === 'sm' && 'sm', loading && 'is-loading', cls]
    : ['p-btn', variantClass, size !== 'md' && size, iconOnly && 'icon', caret && 'caret', loading && 'is-loading', cls]}
  aria-pressed={pressed}
  aria-expanded={expanded}
  aria-label={iconOnly ? label : undefined}
  aria-busy={loading || undefined}
  {title}
  {disabled}
  onclick={onpress}
>
  {#if icon}<Icon name={icon} />{/if}
  {#if !iconOnly}
    {#if children}{@render children()}{:else}{label}{/if}
  {/if}
</button>
