<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { AGENTS, agentMark, type AgentKey, type Rest } from '../types';
  import AgentMark from './AgentMark.svelte';

  interface Props extends Rest<HTMLButtonAttributes> {
    agent?: AgentKey;
    label?: string;
    pressed?: boolean;
    onpress?: () => void;
  }

  let { agent = 'claude', label, pressed, onpress, class: cls, ...rest }: Props = $props();

  function onkeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      onpress?.();
    }
  }
</script>

<svelte:window {onkeydown} />

<button {...rest} type="button" class={['p-btn ghost p-ask', cls]} aria-pressed={pressed} onclick={onpress}>
  <AgentMark {...agentMark(agent)} size="sm" />{label ?? `Ask ${AGENTS[agent].name}`}<kbd class="p-kbd">Cmd+J</kbd>
</button>
