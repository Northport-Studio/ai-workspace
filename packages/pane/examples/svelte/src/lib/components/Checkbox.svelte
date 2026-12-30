<script lang="ts">
  import type { HTMLLabelAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLLabelAttributes, 'onchange'> {
    checked: boolean;
    label?: string;
    ariaLabel?: string;
    indeterminate?: boolean;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
  }

  let { checked, label, ariaLabel, indeterminate = false, disabled = false, onchange, class: cls, ...rest }: Props =
    $props();
</script>

<label {...rest} class={['p-check', { 'is-disabled': disabled }, cls]}>
  <input
    type="checkbox"
    {checked}
    {indeterminate}
    {disabled}
    aria-label={ariaLabel}
    onchange={(e) => onchange?.(e.currentTarget.checked)}
  /><span class="p-box"></span>{label}
</label>
