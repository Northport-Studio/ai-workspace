<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { ButtonVariant, MenuItem, Rest, Size } from '../types';
  import Button from './Button.svelte';
  import Menu from './Menu.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'onselect'> {
    label: string;
    icon?: string;
    variant?: ButtonVariant;
    size?: Size;
    items: MenuItem[];
    menuLabel?: string;
    onpress?: () => void;
    onselect?: (id: string) => void;
  }

  let {
    label,
    icon,
    variant = 'default',
    size = 'md',
    items,
    menuLabel = 'More options',
    onpress,
    onselect,
    class: cls,
    ...rest
  }: Props = $props();
</script>

<div {...rest} class={['p-split', size !== 'md' && size, cls]}>
  <Button {variant} {size} {icon} {label} {onpress} />
  <Menu {items} {onselect} align="end" label={menuLabel}>
    {#snippet trigger({ open, toggle })}
      <Button {variant} {size} caret icon="chevron-down" iconOnly label={menuLabel} expanded={open} onpress={toggle} />
    {/snippet}
  </Menu>
</div>
