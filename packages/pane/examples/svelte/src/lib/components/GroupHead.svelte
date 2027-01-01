<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>> {
    label: string;
    count?: number;
  }

  let { label, count, class: cls, ...rest }: Props = $props();
</script>

<div role="presentation" {...rest} class={['p-group-head', cls]}>{label}{#if count !== undefined}<span class="p-c3">{count}</span>{/if}</div>
