<script lang="ts">
  interface Props {
    checked: boolean;
    label?: string;
    ariaLabel?: string;
    indeterminate?: boolean;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
  }

  let { checked, label, ariaLabel, indeterminate = false, disabled = false, onchange }: Props = $props();
</script>

<label class={['p-check', { 'is-disabled': disabled }]}>
  <input
    type="checkbox"
    {checked}
    {indeterminate}
    {disabled}
    aria-label={ariaLabel}
    onchange={(e) => onchange?.(e.currentTarget.checked)}
  /><span class="p-box"></span>{label}
</label>
