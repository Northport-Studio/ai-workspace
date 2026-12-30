<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest, TreeNode } from '../types';
  import { moveSelection } from '../list-context';
  import TreeBranch from './TreeBranch.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'onselect' | 'ontoggle' | 'onkeydown'> {
    nodes: TreeNode[];
    expanded: string[];
    selected?: string;
    focused?: boolean;
    label?: string;
    ontoggle?: (id: string) => void;
    onselect?: (id: string) => void;
  }

  let { nodes, expanded, selected, focused = false, label, ontoggle, onselect, class: cls, ...rest }: Props = $props();

  function onkeydown(e: KeyboardEvent) {
    const row = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('.p-row.is-selected');
    const id = row?.dataset.id;
    if (id && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      const open = row.getAttribute('aria-expanded');
      if ((e.key === 'ArrowRight' && open === 'false') || (e.key === 'ArrowLeft' && open === 'true')) ontoggle?.(id);
      e.preventDefault();
      return;
    }
    moveSelection(e, e.currentTarget as HTMLElement, '.p-row');
  }
</script>

<div {...rest} class={['p-tree', { 'is-focus': focused }, cls]} role="tree" aria-label={label} tabindex="0" {onkeydown}>
  <TreeBranch {nodes} {expanded} {selected} level={0} {ontoggle} {onselect} />
</div>
