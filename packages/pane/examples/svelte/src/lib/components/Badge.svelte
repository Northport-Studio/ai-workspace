<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { Rest, Tone } from '../types';
  import Icon from './Icon.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLSpanElement>> {
    tone?: Tone | 'outline' | 'primary';
    solid?: boolean;
    icon?: string;
    children: Snippet;
  }

  let { tone = 'neutral', solid = false, icon, children, class: cls, ...rest }: Props = $props();
</script>

<span {...rest} class={['p-badge', tone !== 'neutral' && tone, { solid }, cls]}>{#if icon}<Icon name={icon} />{/if}{@render children()}</span>
