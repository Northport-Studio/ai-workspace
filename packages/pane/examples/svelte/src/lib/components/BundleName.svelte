<script lang="ts">
  import type { BundleType } from '../types';
  import Icon from './Icon.svelte';

  interface Props {
    type: BundleType;
    name: string;
  }

  let { type, name }: Props = $props();

  const KINDS: Record<BundleType, { icon: string; ext: string }> = {
    doc: { icon: 'file-text', ext: '.ydoc' },
    proto: { icon: 'frame', ext: '.yproto' },
    item: { icon: 'circle-dot', ext: '.item' },
    flow: { icon: 'workflow', ext: '.flow' },
  };
</script>

<span class="p-bundle" data-type={type}
  ><Icon name={KINDS[type].icon} /><span class="p-bundle-name">{name}</span><span class="p-ext">{KINDS[type].ext}</span
  ></span
>
