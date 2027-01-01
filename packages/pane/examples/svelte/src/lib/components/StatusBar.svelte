<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLElement>> {
    children: Snippet;
    right?: Snippet;
  }

  let { children, right, class: cls, ...rest }: Props = $props();
</script>

<footer {...rest} class={['p-statusbar', cls]}>
  {@render children()}
  {#if right}<span class="p-right">{@render right()}</span>{/if}
</footer>
