<script lang="ts">
  import { AGENTS, type AgentKey } from '../types';
  import AgentMark from './AgentMark.svelte';

  interface Props {
    agent?: AgentKey;
    label?: string;
    pressed?: boolean;
    onpress?: () => void;
  }

  let { agent = 'claude', label, pressed, onpress }: Props = $props();

  function onkeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      onpress?.();
    }
  }
</script>

<svelte:window {onkeydown} />

<button type="button" class="p-btn ghost p-ask" aria-pressed={pressed} onclick={onpress}>
  <AgentMark {agent} size="sm" />{label ?? `Ask ${AGENTS[agent].name}`}<kbd class="p-kbd">Cmd+J</kbd>
</button>
