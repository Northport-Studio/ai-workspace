<script lang="ts">
  import type { Hue } from '../types';

  interface Props {
    key: string;
    hue: Hue;
    name?: string;
  }

  let { key, hue, name }: Props = $props();
</script>

<span class="p-proj" title={name}><span class="p-pdot p-hue{hue}" aria-hidden="true"></span>{key}</span>
