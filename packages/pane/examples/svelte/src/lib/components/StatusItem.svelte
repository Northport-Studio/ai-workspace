<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';
  import Icon from './Icon.svelte';

  // The root is a button when `onpress` is set, else a span; rest props go to either.
  interface Props extends Rest<HTMLAttributes<HTMLElement>> {
    icon: string;
    label: string;
    tone?: 'ok' | 'warn' | 'err';
    onpress?: () => void;
  }

  let { icon, label, tone, onpress, class: cls, ...rest }: Props = $props();
</script>

{#if onpress}
  <button {...rest} type="button" class={['p-status-item', tone, cls]} onclick={onpress}><Icon name={icon} />{label}</button>
{:else}
  <span {...rest} class={['p-status-item', tone, cls]}><Icon name={icon} />{label}</span>
{/if}
