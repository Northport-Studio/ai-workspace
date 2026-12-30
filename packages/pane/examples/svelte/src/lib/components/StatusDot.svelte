<script lang="ts">
  import type { Tone } from '../types';

  interface Props {
    tone?: Tone | 'idle';
    label?: string;
  }

  let { tone = 'neutral', label }: Props = $props();
</script>

<span class={['p-status', tone !== 'neutral' && tone]} role={label ? 'img' : undefined} aria-label={label}></span>
