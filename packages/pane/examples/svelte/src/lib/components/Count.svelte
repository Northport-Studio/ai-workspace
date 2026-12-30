<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    value: number | string;
    tone?: 'accent' | 'muted' | 'danger';
  }

  let { value, tone = 'accent', class: cls, ...rest }: Props = $props();
</script>

<span {...rest} class={['p-count', tone !== 'accent' && tone, cls]}>{value}</span>
