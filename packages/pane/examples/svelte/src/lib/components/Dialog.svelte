<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    open: boolean;
    title: string;
    icon?: string;
    tone?: 'danger' | 'warning' | 'info' | 'success';
    inline?: boolean;
    onclose?: () => void;
    children: Snippet;
    actions?: Snippet;
  }

  let { open, title, icon, tone = 'info', inline = false, onclose, children, actions }: Props = $props();

  const id = $props.id();
  let dialog: HTMLDivElement | undefined = $state();

  $effect(() => {
    if (!open || inline || !dialog) return;
    const back = document.activeElement as HTMLElement | null;
    dialog.focus();
    return () => back?.focus();
  });
</script>

{#snippet body()}
  <div
    bind:this={dialog}
    class={['p-dialog', { static: inline }]}
    role="dialog"
    aria-modal={!inline}
    aria-labelledby={id}
    tabindex="-1"
    onkeydown={(e) => e.key === 'Escape' && onclose?.()}
  >
    <div class="p-dialog-head">
      {#if icon}<span class="p-dialog-icon {tone}"><Icon name={icon} /></span>{/if}
      <h2 class="p-dialog-title" {id}>{title}</h2>
      <button type="button" class="p-ib sm" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
    </div>
    <div class={['p-dialog-body', { indent: !!icon }]}>{@render children()}</div>
    {#if actions}<div class="p-dialog-foot">{@render actions()}</div>{/if}
  </div>
{/snippet}

{#if inline}
  {@render body()}
{:else if open}
  <div class="p-scrim is-open" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && onclose?.()}>
    {@render body()}
  </div>
{/if}
