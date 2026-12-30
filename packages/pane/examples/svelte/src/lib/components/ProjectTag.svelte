<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Hue, Rest } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    key: string;
    hue: Hue;
    name?: string;
  }

  let { key, hue, name, class: cls, ...rest }: Props = $props();
</script>

<span title={name} {...rest} class={['p-proj', cls]}><span class="p-pdot p-hue{hue}" aria-hidden="true"></span>{key}</span>
