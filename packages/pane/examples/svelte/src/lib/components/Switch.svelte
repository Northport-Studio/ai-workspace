<script lang="ts">
  import type { HTMLLabelAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLLabelAttributes, 'onchange'> {
    checked: boolean;
    label?: string;
    ariaLabel?: string;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
  }

  let { checked, label, ariaLabel, disabled = false, onchange, class: cls, ...rest }: Props = $props();
</script>

<label {...rest} class={['p-switch', { 'is-disabled': disabled }, cls]}>
  <input
    type="checkbox"
    role="switch"
    {checked}
    {disabled}
    aria-label={ariaLabel}
    onchange={(e) => onchange?.(e.currentTarget.checked)}
  /><span class="p-track"></span>{label}
</label>
