<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { agentMark, type AgentKey, type Rest, type RunStatus, type StepStatus } from '../types';
  import AgentMark from './AgentMark.svelte';
  import Icon from './Icon.svelte';

  interface Step {
    label: string;
    status: StepStatus;
    time?: string;
  }

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>, 'title'> {
    agent: AgentKey;
    title: string;
    status: RunStatus;
    sub?: string;
    steps?: Step[];
    footer?: Snippet;
  }

  let { agent, title, status, sub, steps = [], footer, class: cls, ...rest }: Props = $props();

  const STATUS: Record<RunStatus, string> = {
    running: 'Running',
    done: 'Done',
    failed: 'Failed',
    waiting: 'Waiting for you',
  };
  const STEP_ICON: Record<StepStatus, string> = {
    done: 'circle-check',
    failed: 'circle-x',
    running: 'loader-circle',
    pending: 'circle-dashed',
  };
</script>

<div {...rest} class={['p-run', `is-${status}`, cls]}>
  <div class="p-run-head">
    <AgentMark {...agentMark(agent)} />
    <div style:min-width="0">
      <div class="p-run-title">{title}</div>
      <div class="p-run-sub">{STATUS[status]}{sub ? ` - ${sub}` : ''}</div>
    </div>
    <button type="button" class="p-ib sm" aria-label="Run options"><Icon name="ellipsis" /></button>
  </div>
  {#if steps.length}
    <div class="p-run-section">
      <ol class="p-steps">
        {#each steps as s, i (i)}
          <li class="p-step {s.status}">
            <span class="p-step-ic"><Icon name={STEP_ICON[s.status]} spin={s.status === 'running'} /></span>
            <div class="p-step-text"><div>{s.label}</div></div>
            {#if s.time}<span class="p-step-time">{s.time}</span>{/if}
          </li>
        {/each}
      </ol>
    </div>
  {/if}
  {#if footer}<div class="p-run-foot">{@render footer()}</div>{/if}
</div>
