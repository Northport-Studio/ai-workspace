<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    icon: string;
    title: string;
    body?: string;
    action?: Snippet;
  }

  let { icon, title, body, action }: Props = $props();
</script>

<div class="p-empty">
  <div class="p-empty-icon"><Icon name={icon} /></div>
  <div class="p-empty-title">{title}</div>
  {#if body}<div class="p-empty-text">{body}</div>{/if}
  {#if action}<div class="p-empty-actions">{@render action()}</div>{/if}
</div>
