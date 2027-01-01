<script lang="ts">
  import type { HTMLAnchorAttributes } from 'svelte/elements';
  import { OBJECT_ICONS, type Hue, type ObjectType, type Rest } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAnchorAttributes, 'type' | 'id' | 'title'> {
    type: ObjectType;
    id?: string;
    title?: string;
    ext?: string;
    project?: { key: string; hue: Hue };
    icon?: string;
    href?: string;
    onremove?: () => void;
  }

  let { type, id, title, ext, project, icon, href, onremove, class: cls, ...rest }: Props = $props();
</script>

<a
  draggable="true"
  {...rest}
  class={['p-chip', cls]}
  data-type={type}
  href={href ?? '#'}
  onclick={(e) => !href && e.preventDefault()}
>
  <Icon name={icon ?? OBJECT_ICONS[type]} />
  {#if id}
    <span class="p-chip-id"
      >{#if project}<span class="p-pdot p-hue{project.hue}" aria-hidden="true"></span>{/if}{id}</span
    >
  {/if}
  {#if title}<span class="p-chip-title">{title}</span>{/if}
  {#if ext}<span class="p-ext">{ext}</span>{/if}
  {#if onremove}
    <button
      type="button"
      class="p-chip-x"
      aria-label="Unlink {title ?? id}"
      onclick={(e) => {
        e.preventDefault();
        onremove?.();
      }}><Icon name="x" /></button
    >
  {/if}
</a>
