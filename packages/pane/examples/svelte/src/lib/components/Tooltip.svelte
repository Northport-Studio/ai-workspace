<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest } from '../types';

  // Rest props and `class` go to the tooltip bubble (`.p-tooltip`); the anchor wrapper stays plain.
  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'id'> {
    label: string;
    shortcut?: string;
    children: Snippet;
  }

  let { label, shortcut, children, class: cls, ...rest }: Props = $props();

  const id = $props.id();
  // ui-state: the wrapper around the trigger, measured to place the tip.
  let anchor: HTMLSpanElement | undefined = $state();
  // ui-state: the tip element, measured to keep it on screen.
  let tip: HTMLDivElement | undefined = $state();
  // ui-state: whether the tip shows (after a 450 ms hover or on focus).
  let shown = $state(false);
  // ui-state: the tip position in px (fixed), centred under the trigger.
  let left = $state(0);
  // ui-state: see left.
  let top = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function show() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      shown = true;
      await tick();
      if (!anchor || !tip) return;
      const r = anchor.getBoundingClientRect();
      left = Math.max(8, Math.min(r.left + r.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8));
      top = r.bottom + 6;
    }, 450);
  }

  function hide() {
    clearTimeout(timer);
    shown = false;
  }
</script>

<span
  bind:this={anchor}
  style:display="inline-flex"
  aria-describedby={shown ? id : undefined}
  role="presentation"
  onpointerenter={show}
  onpointerleave={hide}
  onfocusin={show}
  onfocusout={hide}
>
  {@render children()}
</span>
{#if shown}
  <div {...rest} bind:this={tip} {id} class={['p-tooltip', cls]} role="tooltip" style:left="{left}px" style:top="{top}px">
    {label}{#if shortcut}<span class="p-shortcut">{shortcut}</span>{/if}
  </div>
{/if}
