<script lang="ts">
  import type { HTMLImgAttributes } from 'svelte/elements';
  import { yardMark } from '../icons';
  import type { Rest } from '../types';

  interface Props extends Rest<HTMLImgAttributes, 'src' | 'width' | 'height'> {
    size?: number;
  }

  let { size = 28, class: cls, ...rest }: Props = $props();

  const px = $derived(Math.max(16, Math.min(64, size)));
</script>

<img alt="Yard" {...rest} class={cls} src={yardMark} width={px} height={px} style:display="block" />
