<script lang="ts">
  import Icon from './Icon.svelte';

  interface Props {
    label?: string;
    value: string;
    placeholder?: string;
    hint?: string;
    error?: string;
    icon?: string;
    disabled?: boolean;
    multiline?: boolean;
    onchange?: (value: string) => void;
  }

  let { label, value, placeholder, hint, error, icon, disabled = false, multiline = false, onchange }: Props =
    $props();

  const id = $props.id();
  const emit = (e: Event) => onchange?.((e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value);
</script>

<div class="p-field">
  {#if label}<label class="p-field-label" for={id}>{label}</label>{/if}
  <div class={['p-input', { area: multiline, 'is-error': !!error, 'is-disabled': disabled }]}>
    {#if icon}<Icon name={icon} />{/if}
    {#if multiline}
      <textarea {id} {value} {placeholder} {disabled} aria-invalid={!!error} oninput={emit}></textarea>
    {:else}
      <input {id} {value} {placeholder} {disabled} aria-invalid={!!error} oninput={emit} />
    {/if}
  </div>
  {#if error}
    <div class="p-field-error"><Icon name="circle-alert" />{error}</div>
  {:else if hint}
    <div class="p-field-hint">{hint}</div>
  {/if}
</div>
