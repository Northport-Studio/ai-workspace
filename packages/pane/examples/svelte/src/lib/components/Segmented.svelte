<script lang="ts">
  import type { Option } from '../types';
  import Icon from './Icon.svelte';

  interface Props {
    options: Option[];
    value: string;
    size?: 'sm' | 'md';
    label?: string;
    onchange?: (value: string) => void;
  }

  let { options, value, size = 'md', label, onchange }: Props = $props();
</script>

<div class={['p-seg', size === 'sm' && 'sm']} role="group" aria-label={label}>
  {#each options as o (o.value)}
    <button type="button" class="p-seg-item" aria-pressed={o.value === value} onclick={() => onchange?.(o.value)}>
      {#if o.icon}<Icon name={o.icon} />{/if}{o.label}
    </button>
  {/each}
</div>
