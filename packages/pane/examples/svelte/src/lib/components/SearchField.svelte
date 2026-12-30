<script lang="ts">
  import Icon from './Icon.svelte';

  interface Token {
    key: string;
    value: string;
  }

  interface Props {
    value: string;
    tokens?: Token[];
    placeholder?: string;
    size?: 'sm' | 'md';
    shortcut?: string;
    onchange?: (value: string) => void;
    onremovetoken?: (key: string) => void;
  }

  let { value, tokens = [], placeholder = 'Search', size = 'md', shortcut = 'Cmd+K', onchange, onremovetoken }: Props =
    $props();
</script>

<div class={['p-search', size === 'sm' && 'sm']}>
  <Icon name="search" />
  {#each tokens as t (t.key)}
    <span class="p-token"
      ><span class="p-tk-op">{t.key}:</span><b>{t.value}</b><button
        type="button"
        aria-label="Remove {t.key} filter"
        onclick={() => onremovetoken?.(t.key)}><Icon name="x" /></button
      ></span
    >
  {/each}
  <input {value} {placeholder} aria-label={placeholder} oninput={(e) => onchange?.(e.currentTarget.value)} />
  {#if shortcut && !value}<span class="p-kbd">{shortcut}</span>{/if}
</div>
