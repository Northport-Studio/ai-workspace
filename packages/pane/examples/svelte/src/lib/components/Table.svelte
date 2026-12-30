<script lang="ts" generics="Row extends { id: string }">
  import type { Snippet } from 'svelte';
  import type { HTMLTableAttributes } from 'svelte/elements';
  import type { Column, Rest, Sort } from '../types';
  import { moveSelection } from '../list-context';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLTableAttributes, 'onselect'> {
    columns: Column[];
    rows: Row[];
    selected?: string[];
    sort?: Sort;
    label?: string;
    onsort?: (key: string) => void;
    onselect?: (id: string) => void;
    cell?: Snippet<[Row, Column]>;
  }

  let { columns, rows, selected = [], sort, label, onsort, onselect, cell, class: cls, ...rest }: Props = $props();

  const ariaSort = (c: Column) =>
    sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined;
</script>

<table
  {...rest}
  class={['p-table', cls]}
  role="grid"
  tabindex="0"
  aria-label={label}
  onkeydown={(e) => moveSelection(e, e.currentTarget, 'tbody tr')}
>
  <colgroup>
    {#each columns as c (c.key)}<col style:width={c.width} />{/each}
  </colgroup>
  <thead>
    <tr>
      {#each columns as c (c.key)}
        <th
          class={{ r: c.align === 'end' }}
          data-sort={c.sortable ? c.key : undefined}
          aria-sort={ariaSort(c)}
          onclick={c.sortable ? () => onsort?.(c.key) : undefined}
        >
          {c.label}{#if c.sortable}<Icon name="arrow-up" class="p-sort" />{/if}
        </th>
      {/each}
    </tr>
  </thead>
  <tbody>
    {#each rows as row (row.id)}
      <tr class={{ 'is-selected': selected.includes(row.id) }} aria-selected={selected.includes(row.id)} onclick={() => onselect?.(row.id)}>
        {#each columns as c (c.key)}
          <td class={{ r: c.align === 'end' }}>
            {#if cell}{@render cell(row, c)}{:else}{String((row as Record<string, unknown>)[c.key] ?? '')}{/if}
          </td>
        {/each}
      </tr>
    {/each}
  </tbody>
</table>
