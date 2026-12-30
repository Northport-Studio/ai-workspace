<script lang="ts">
  import type { Snippet } from 'svelte';
  import { moveSelection, setListContext } from '../list-context';

  interface Props {
    selectable?: boolean;
    focused?: boolean;
    lined?: boolean;
    label?: string;
    class?: string;
    children: Snippet;
  }

  let { selectable = true, focused = false, lined = false, label, class: cls = '', children }: Props = $props();

  const ctx = $state({ forced: 0 });
  setListContext(ctx);
</script>

{#if selectable}
  <div
    class={['p-list', cls, { lined, 'is-focus': focused || ctx.forced > 0 }]}
    role="listbox"
    aria-label={label}
    tabindex="0"
    onkeydown={(e) => moveSelection(e, e.currentTarget, '.p-row')}
  >
    {@render children()}
  </div>
{:else}
  <div class={['p-list', cls, { lined }]} role="list" aria-label={label}>
    {@render children()}
  </div>
{/if}
