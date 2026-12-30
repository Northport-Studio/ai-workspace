<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    icon?: string;
    label?: string;
    iconOnly?: boolean;
    pressed?: boolean;
    expanded?: boolean;
    disabled?: boolean;
    onpress?: (e: MouseEvent) => void;
    children?: Snippet;
  }

  let { icon, label, iconOnly = false, pressed, expanded, disabled = false, onpress, children }: Props = $props();
</script>

<button
  type="button"
  class={iconOnly ? 'p-ib' : 'p-tbtn'}
  aria-label={iconOnly ? label : undefined}
  aria-pressed={pressed}
  aria-expanded={expanded}
  {disabled}
  onclick={onpress}
>
  {#if icon}<Icon name={icon} />{/if}
  {#if !iconOnly}{#if children}{@render children()}{:else}{label}{/if}{/if}
</button>
