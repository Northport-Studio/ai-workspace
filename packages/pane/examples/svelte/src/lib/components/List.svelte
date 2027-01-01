<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';
  import { moveSelection, setListContext } from '../list-context';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>> {
    selectable?: boolean;
    focused?: boolean;
    lined?: boolean;
    label?: string;
    children: Snippet;
  }

  let { selectable = true, focused = false, lined = false, label, class: cls, children, ...rest }: Props = $props();

  // ui-state: how many rows ask for the focused look (a ListRow with `focused`), so the list shows solid selection.
  const ctx = $state({ forced: 0 });
  setListContext(ctx);
</script>

{#if selectable}
  <div
    {...rest}
    class={['p-list', cls, { lined, 'is-focus': focused || ctx.forced > 0 }]}
    role="listbox"
    aria-label={label}
    tabindex="0"
    onkeydown={(e) => moveSelection(e, e.currentTarget, '.p-row')}
  >
    {@render children()}
  </div>
{:else}
  <div {...rest} class={['p-list', cls, { lined }]} role="list" aria-label={label}>
    {@render children()}
  </div>
{/if}
