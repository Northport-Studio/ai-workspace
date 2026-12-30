<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { BundleType, Rest } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    type: BundleType;
    name: string;
  }

  let { type, name, class: cls, ...rest }: Props = $props();

  const KINDS: Record<BundleType, { icon: string; ext: string }> = {
    doc: { icon: 'file-text', ext: '.ydoc' },
    proto: { icon: 'frame', ext: '.yproto' },
    item: { icon: 'circle-dot', ext: '.item' },
    flow: { icon: 'workflow', ext: '.flow' },
  };
</script>

<span {...rest} class={['p-bundle', cls]} data-type={type}
  ><Icon name={KINDS[type].icon} /><span class="p-bundle-name">{name}</span><span class="p-ext">{KINDS[type].ext}</span
  ></span
>
