<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Tone } from '../types';
  import Icon from './Icon.svelte';

  interface Props {
    tone?: Tone | 'outline' | 'primary';
    solid?: boolean;
    icon?: string;
    children: Snippet;
  }

  let { tone = 'neutral', solid = false, icon, children }: Props = $props();
</script>

<span class={['p-badge', tone !== 'neutral' && tone, { solid }]}>{#if icon}<Icon name={icon} />{/if}{@render children()}</span>
