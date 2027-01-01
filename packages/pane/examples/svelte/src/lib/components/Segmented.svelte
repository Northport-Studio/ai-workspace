<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Option, Rest } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'onchange'> {
    options: Option[];
    value: string;
    size?: 'sm' | 'md';
    label?: string;
    onchange?: (value: string) => void;
  }

  let { options, value, size = 'md', label, onchange, class: cls, ...rest }: Props = $props();
</script>

<div {...rest} class={['p-seg', size === 'sm' && 'sm', cls]} role="group" aria-label={label}>
  {#each options as o (o.value)}
    <button type="button" class="p-seg-item" aria-pressed={o.value === value} onclick={() => onchange?.(o.value)}>
      {#if o.icon}<Icon name={o.icon} />{/if}{o.label}
    </button>
  {/each}
</div>
