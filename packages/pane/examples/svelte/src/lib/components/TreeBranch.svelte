<script lang="ts">
  // Internal to Tree (renders a list of sibling rows, so there is no single root to forward rest props to).
  import type { TreeNode } from '../types';
  import Icon from './Icon.svelte';
  import TreeBranch from './TreeBranch.svelte';

  interface Props {
    nodes: TreeNode[];
    expanded: string[];
    selected?: string;
    level: number;
    ontoggle?: (id: string) => void;
    onselect?: (id: string) => void;
  }

  let { nodes, expanded, selected, level, ontoggle, onselect }: Props = $props();
</script>

{#each nodes as n (n.id)}
  {const open = $derived(expanded.includes(n.id))}
  <!-- svelte-ignore a11y_click_events_have_key_events (the parent Tree handles keys) -->
  <div
    class={['p-row', { 'is-selected': selected === n.id }]}
    role="treeitem"
    aria-selected={selected === n.id}
    aria-expanded={n.children ? open : undefined}
    tabindex="-1"
    data-id={n.id}
    style:--lvl={level}
    onclick={() => onselect?.(n.id)}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <span
      class="p-tw"
      onclick={(e) => {
        e.stopPropagation();
        ontoggle?.(n.id);
      }}><Icon name="chevron-right" /></span
    >
    <Icon name={n.icon ?? (n.children ? 'folder' : 'file')} class={n.children && !n.icon ? 'folder' : ''} />
    <span class="p-row-title">{n.label}</span>
  </div>
  {#if n.children}
    <div class="p-tree-group" role="group">
      <TreeBranch nodes={n.children} {expanded} {selected} level={level + 1} {ontoggle} {onselect} />
    </div>
  {/if}
{/each}
