<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { AGENTS, agentMark, type MenuItem, type Rest } from '../types';
  import Icon from './Icon.svelte';
  import AgentMark from './AgentMark.svelte';

  interface TriggerArgs {
    open: boolean;
    toggle: (e: MouseEvent) => void;
  }

  // Rest props and `class` go to the `.p-menu` element (the trigger is the caller's snippet).
  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'onselect'> {
    trigger?: Snippet<[TriggerArgs]>;
    items: MenuItem[];
    onselect?: (id: string) => void;
    align?: 'start' | 'end';
    wide?: boolean;
    inline?: boolean;
    label?: string;
  }

  let { trigger, items, onselect, align = 'start', wide = false, inline = false, label, class: cls, ...rest }: Props =
    $props();

  // ui-state: whether the menu is open.
  let open = $state(false);
  // ui-state: the menu element, measured to place it.
  let menu: HTMLDivElement | undefined = $state();
  let anchor: HTMLElement | null = null;
  // ui-state: the menu position in px (fixed), next to the trigger and kept on screen.
  let left = $state(0);
  // ui-state: see left.
  let top = $state(0);

  async function toggle(e: MouseEvent) {
    if (open) return close();
    anchor = e.currentTarget as HTMLElement;
    open = true;
    await tick();
    place();
    const first = enabled().find((el) => el.getAttribute('aria-checked') === 'true') ?? enabled()[0];
    first?.focus();
  }

  function place() {
    if (!anchor || !menu) return;
    const r = anchor.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const x = align === 'end' ? r.right - w : r.left;
    left = Math.max(8, Math.min(x, innerWidth - w - 8));
    top = r.bottom + 4 + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4;
  }

  function close(refocus = false) {
    open = false;
    if (refocus) anchor?.focus();
  }

  function enabled(): HTMLElement[] {
    return menu ? [...menu.querySelectorAll<HTMLElement>('.p-mi:not([aria-disabled="true"])')] : [];
  }

  function move(delta: number | 'first' | 'last') {
    const list = enabled();
    if (!list.length) return;
    const cur = list.indexOf(document.activeElement as HTMLElement);
    let i = delta === 'first' ? 0 : delta === 'last' ? list.length - 1 : cur + delta;
    if (cur < 0 && delta === -1) i = list.length - 1;
    list[(i + list.length) % list.length].focus();
  }

  function onkeydown(e: KeyboardEvent) {
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Home: () => move('first'),
      End: () => move('last'),
      Escape: () => close(true),
      Enter: () => (document.activeElement as HTMLElement | null)?.click(),
      ' ': () => (document.activeElement as HTMLElement | null)?.click(),
    };
    if (e.key === 'Tab' && !inline) return close();
    const run = keys[e.key];
    if (!run || (inline && e.key === 'Escape')) return;
    e.preventDefault();
    run();
  }

  function pick(item: MenuItem) {
    if (item.disabled) return;
    if (!inline) close(true);
    onselect?.(item.id);
  }

  function role(item: MenuItem) {
    if (item.radio) return 'menuitemradio';
    return item.checked === undefined ? 'menuitem' : 'menuitemcheckbox';
  }

  $effect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu?.contains(t) && !anchor?.contains(t)) close();
    };
    const away = () => close();
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('resize', away);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('resize', away);
    };
  });
</script>

{@render trigger?.({ open, toggle })}
<div
  {...rest}
  bind:this={menu}
  class={['p-menu', cls, { wide, static: inline, 'is-open': open }]}
  role="menu"
  aria-label={label}
  tabindex="-1"
  style:left={inline ? undefined : `${left}px`}
  style:top={inline ? undefined : `${top}px`}
  {onkeydown}
>
  {#each items as item (item.id)}
    {#if item.separator}
      <div class="p-msep" role="separator"></div>
    {:else if item.heading}
      <div class="p-mhead" role="presentation">{item.label}</div>
    {:else}
      <div
        class={['p-mi', { danger: item.danger }]}
        role={role(item)}
        aria-checked={item.checked === undefined ? undefined : item.checked}
        aria-disabled={item.disabled ? 'true' : undefined}
        tabindex="-1"
        onclick={() => pick(item)}
        onpointerenter={(e) => (e.currentTarget as HTMLElement).focus()}
      >
        {#if item.checked !== undefined}<span class="p-mcheck">{#if !item.radio}<Icon name="check" />{/if}</span>{/if}
        {#if item.agent}
          <AgentMark {...agentMark(item.agent)} size="sm" />{AGENTS[item.agent].name}
          {#if item.acct}<span class="p-acct">- {item.acct}</span>{/if}
        {:else}
          {#if item.icon}<Icon name={item.icon} />{/if}{item.label}
        {/if}
        {#if item.shortcut}<span class="p-shortcut">{item.shortcut}</span>{:else if item.meta}<span class="p-mi-meta"
            >{item.meta}</span
          >{/if}
      </div>
    {/if}
  {/each}
</div>
