<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest, Tone } from '../types';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    tone?: Tone | 'idle';
    label?: string;
  }

  let { tone = 'neutral', label, class: cls, ...rest }: Props = $props();
</script>

<span {...rest} class={['p-status', tone !== 'neutral' && tone, cls]} role={label ? 'img' : undefined} aria-label={label}></span>
