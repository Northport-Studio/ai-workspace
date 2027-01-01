<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title' | 'onclose' | 'onkeydown' | 'role'> {
    open: boolean;
    title: string;
    icon?: string;
    tone?: 'danger' | 'warning' | 'info' | 'success';
    inline?: boolean;
    onclose?: () => void;
    children: Snippet;
    actions?: Snippet;
  }

  let {
    open,
    title,
    icon,
    tone = 'info',
    inline = false,
    onclose,
    children,
    actions,
    class: cls,
    ...rest
  }: Props = $props();

  const id = $props.id();
  // ui-state: the dialog panel element, used for initial focus and the focus trap
  let dialog: HTMLDivElement | undefined = $state();

  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function focusables(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => !el.hasAttribute('hidden') && el.getClientRects().length > 0
    );
  }

  $effect(() => {
    if (!open || inline || !dialog) return;
    const panel = dialog;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // The close button sits first in the DOM; start on the content instead so Enter does not dismiss.
    const initial =
      panel.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ??
      focusables(panel).find((el) => !el.closest('.p-dialog-head')) ??
      panel;
    initial.focus();

    function guard(e: FocusEvent) {
      if (e.target instanceof Node && !panel.contains(e.target)) panel.focus();
    }
    document.addEventListener('focusin', guard);

    return () => {
      document.removeEventListener('focusin', guard);
      if (back?.isConnected) back.focus();
    };
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onclose?.();
      return;
    }
    if (e.key !== 'Tab' || inline || !dialog) return;
    const items = focusables(dialog);
    if (items.length === 0) {
      e.preventDefault();
      dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialog)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

{#snippet body()}
  <div
    {...rest}
    bind:this={dialog}
    class={['p-dialog', { static: inline }, cls]}
    role="dialog"
    aria-modal={!inline}
    aria-labelledby={id}
    tabindex="-1"
    {onkeydown}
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
