<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>> {
    value: number;
    tone?: 'accent' | 'success' | 'warning' | 'danger';
    label?: string;
  }

  let { value, tone = 'accent', label, class: cls, ...rest }: Props = $props();

  const v = $derived(Math.max(0, Math.min(100, value)));
</script>

<div
  {...rest}
  class={['p-progress', tone !== 'accent' && tone, cls]}
  style:--v="{v}%"
  role="progressbar"
  aria-valuemin={0}
  aria-valuemax={100}
  aria-valuenow={v}
  aria-label={label}
>
  <span></span>
</div>
