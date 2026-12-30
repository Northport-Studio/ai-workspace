<script lang="ts">
  import Icon from './Icon.svelte';

  interface TabItem {
    value: string;
    label: string;
    icon?: string;
    count?: number;
  }

  interface Props {
    items: TabItem[];
    value: string;
    label?: string;
    onchange?: (value: string) => void;
  }

  let { items, value, label, onchange }: Props = $props();

  function onkeydown(e: KeyboardEvent) {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = items.findIndex((t) => t.value === value);
    const next = items[(i + d + items.length) % items.length];
    onchange?.(next.value);
    const tabs = (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.p-tab');
    tabs[items.indexOf(next)]?.focus();
  }
</script>

<div class="p-tabs" role="tablist" aria-label={label} tabindex="-1" {onkeydown}>
  {#each items as t (t.value)}
    <button
      type="button"
      class="p-tab"
      role="tab"
      aria-selected={t.value === value}
      tabindex={t.value === value ? 0 : -1}
      onclick={() => onchange?.(t.value)}
    >
      {#if t.icon}<Icon name={t.icon} />{/if}{t.label}
      {#if t.count !== undefined}<span class="p-count">{t.count}</span>{/if}
    </button>
  {/each}
</div>
