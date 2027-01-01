<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Option, Rest } from '../types';
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'onchange'> {
    label?: string;
    ariaLabel?: string;
    options: Option[];
    value: string;
    ghost?: boolean;
    onchange?: (value: string) => void;
  }

  let { label, ariaLabel, options, value, ghost = false, onchange, class: cls, ...rest }: Props = $props();

  const id = $props.id();
  const current = $derived(options.find((o) => o.value === value));
  const items = $derived(options.map((o) => ({ id: o.value, label: o.label, icon: o.icon, radio: true, checked: o.value === value })));
</script>

<div {...rest} class={['p-field', cls]}>
  {#if label}<span class="p-field-label" id={id}>{label}</span>{/if}
  <Menu {items} onselect={(v) => onchange?.(v)} label={label ?? ariaLabel}>
    {#snippet trigger({ open, toggle })}
      <button type="button" class={['p-select', { ghost }]} aria-haspopup="menu" aria-expanded={open} aria-labelledby={label ? id : undefined} aria-label={label ? undefined : ariaLabel} onclick={toggle}>
        {#if current?.icon}<Icon name={current.icon} />{/if}
        <span class="p-select-value">{current?.label ?? 'Choose...'}</span>
        <Icon name="chevrons-up-down" />
      </button>
    {/snippet}
  </Menu>
</div>
