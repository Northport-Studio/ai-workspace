<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import type { AgentMarkData, Rest, Size } from '../types';
  import Icon from './Icon.svelte';

  // Data-driven (AgentMark {label, bg, fg, icon?}): any agent, not a fixed list. `agentMark(key)` in types.ts
  // builds one for the built-in agents from the --provider-* tokens.
  interface Props extends AgentMarkData, Rest<HTMLAttributes<HTMLSpanElement>> {
    size?: Size;
  }

  let { label, bg, fg, icon, size = 'md', class: cls, ...rest }: Props = $props();
</script>

<span {...rest} class={['p-avatar', 'agent', size !== 'md' && size, cls]} style:--ag-bg={bg} style:--ag-fg={fg}
  >{#if icon}<Icon name={icon} />{:else}{label}{/if}</span
>
