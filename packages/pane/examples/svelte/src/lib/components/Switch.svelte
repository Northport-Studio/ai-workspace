<script lang="ts">
  interface Props {
    checked: boolean;
    label?: string;
    ariaLabel?: string;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
  }

  let { checked, label, ariaLabel, disabled = false, onchange }: Props = $props();
</script>

<label class={['p-switch', { 'is-disabled': disabled }]}>
  <input
    type="checkbox"
    role="switch"
    {checked}
    {disabled}
    aria-label={ariaLabel}
    onchange={(e) => onchange?.(e.currentTarget.checked)}
  /><span class="p-track"></span>{label}
</label>
