<script lang="ts">
  import { AGENTS, type AgentKey, type Size } from '../types';

  interface Props {
    agent: AgentKey;
    size?: Size;
  }

  let { agent, size = 'md' }: Props = $props();
</script>

<span class={['p-avatar', 'agent', `ag-${agent}`, size !== 'md' && size]} title={AGENTS[agent].name}
  >{AGENTS[agent].glyph}</span
>
