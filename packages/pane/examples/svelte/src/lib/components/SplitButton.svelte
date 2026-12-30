<script lang="ts">
  import type { ButtonVariant, MenuItem, Size } from '../types';
  import Button from './Button.svelte';
  import Menu from './Menu.svelte';

  interface Props {
    label: string;
    icon?: string;
    variant?: ButtonVariant;
    size?: Size;
    items: MenuItem[];
    menuLabel?: string;
    onpress?: () => void;
    onselect?: (id: string) => void;
  }

  let { label, icon, variant = 'default', size = 'md', items, menuLabel = 'More options', onpress, onselect }: Props =
    $props();
</script>

<div class={['p-split', size !== 'md' && size]}>
  <Button {variant} {size} {icon} {label} {onpress} />
  <Menu {items} {onselect} align="end" label={menuLabel}>
    {#snippet trigger({ open, toggle })}
      <Button {variant} {size} caret icon="chevron-down" iconOnly label={menuLabel} expanded={open} onpress={toggle} />
    {/snippet}
  </Menu>
</div>
