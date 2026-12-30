<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title'> {
    icon: string;
    title: string;
    body?: string;
    action?: Snippet;
  }

  let { icon, title, body, action, class: cls, ...rest }: Props = $props();
</script>

<div {...rest} class={['p-empty', cls]}>
  <div class="p-empty-icon"><Icon name={icon} /></div>
  <div class="p-empty-title">{title}</div>
  {#if body}<div class="p-empty-text">{body}</div>{/if}
  {#if action}<div class="p-empty-actions">{@render action()}</div>{/if}
</div>
