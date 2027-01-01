<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest, Tone } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title'> {
    tone?: Tone;
    title: string;
    action?: { label: string; onpress: () => void };
    ondismiss?: () => void;
  }

  let { tone = 'neutral', title, action, ondismiss, class: cls, ...rest }: Props = $props();

  const ICONS: Record<Tone, string> = {
    neutral: 'info',
    accent: 'info',
    info: 'info',
    success: 'circle-check',
    warning: 'triangle-alert',
    danger: 'octagon-alert',
  };
</script>

<div {...rest} class={['p-toast', tone !== 'neutral' && tone !== 'accent' && tone, cls]} role="status">
  <Icon name={ICONS[tone]} />
  <span class="p-toast-text">{title}</span>
  {#if action}<button type="button" class="p-toast-action" onclick={action.onpress}>{action.label}</button>{/if}
  <button type="button" class="p-toast-close" aria-label="Dismiss" onclick={ondismiss}><Icon name="x" /></button>
</div>
