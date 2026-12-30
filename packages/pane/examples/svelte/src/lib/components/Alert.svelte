<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';
  import Icon from './Icon.svelte';

  type AlertTone = 'info' | 'success' | 'warning' | 'danger';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title'> {
    tone?: AlertTone;
    title: string;
    children?: Snippet;
    action?: Snippet;
  }

  let { tone = 'info', title, children, action, class: cls, ...rest }: Props = $props();

  const ICONS: Record<AlertTone, string> = {
    info: 'info',
    success: 'circle-check',
    warning: 'triangle-alert',
    danger: 'octagon-alert',
  };
</script>

<div {...rest} class={['p-alert', tone, cls]} role={tone === 'danger' ? 'alert' : 'status'}>
  <Icon name={ICONS[tone]} />
  <div class="p-alert-body">
    <div class="p-alert-title">{title}</div>
    {#if children}<div class="p-alert-text">{@render children()}</div>{/if}
    {#if action}<div class="p-alert-actions">{@render action()}</div>{/if}
  </div>
</div>
