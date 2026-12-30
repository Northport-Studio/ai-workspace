<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    children: Snippet;
    right?: Snippet;
  }

  let { children, right }: Props = $props();
</script>

<footer class="p-statusbar">
  {@render children()}
  {#if right}<span class="p-right">{@render right()}</span>{/if}
</footer>
