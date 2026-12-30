<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    width?: string;
    height?: string;
    shape?: 'text' | 'title' | 'circle';
  }

  let { width = '100%', height, shape, class: cls, ...rest }: Props = $props();
</script>

<span {...rest} class={['p-skel', shape, cls]} style:width style:height aria-hidden="true"></span>
