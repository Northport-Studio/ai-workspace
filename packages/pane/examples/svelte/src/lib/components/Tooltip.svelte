<script lang="ts">
  import { tick, type Snippet } from 'svelte';

  interface Props {
    label: string;
    shortcut?: string;
    children: Snippet;
  }

  let { label, shortcut, children }: Props = $props();

  const id = $props.id();
  let anchor: HTMLSpanElement | undefined = $state();
  let tip: HTMLDivElement | undefined = $state();
  let shown = $state(false);
  let left = $state(0);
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
  <div bind:this={tip} {id} class="p-tooltip" role="tooltip" style:left="{left}px" style:top="{top}px">
    {label}{#if shortcut}<span class="p-shortcut">{shortcut}</span>{/if}
  </div>
{/if}
