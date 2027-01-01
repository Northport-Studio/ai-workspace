<script lang="ts">
  import type { HTMLAnchorAttributes } from 'svelte/elements';
  import type { Hue, Rest } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAnchorAttributes> {
    label: string;
    icon?: string;
    count?: number | string;
    strong?: boolean;
    active?: boolean;
    dot?: Hue;
    href?: string;
    onpress?: () => void;
  }

  let { label, icon, count, strong = false, active = false, dot, href, onpress, class: cls, ...rest }: Props = $props();

  function onclick(e: MouseEvent) {
    if (!href) e.preventDefault();
    onpress?.();
  }
</script>

<a {...rest} class={['p-nav-item', cls]} href={href ?? '#'} aria-current={active ? 'page' : undefined} {onclick}>
  {#if dot}<span class="p-pdot p-hue{dot}" style:margin="0 4px" aria-hidden="true"></span>{:else if icon}<Icon
      name={icon}
    />{/if}
  <span class="p-nav-label">{label}</span>
  {#if count !== undefined}<span class={['p-nav-count', { strong }]}>{count}</span>{/if}
</a>
