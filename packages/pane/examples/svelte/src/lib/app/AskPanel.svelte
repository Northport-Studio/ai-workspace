<script lang="ts">
  import { AgentMark, Avatar, Button, ObjectChip } from '../components';
  import { accounts, me } from '../data';
  import { AGENTS, agentMark, type AgentChoice, type ObjectType } from '../types';
  import Composer from './Composer.svelte';

  interface Props {
    context: { type: ObjectType; id?: string; title: string };
    onclose?: () => void;
  }

  let { context, onclose }: Props = $props();

  // ui-state: model and account the question goes to
  let model = $state<AgentChoice>(accounts[0]);
  // ui-state: messages exchanged in this panel, oldest first
  let thread = $state<{ mine: boolean; text: string }[]>([]);

  function send(text: string) {
    thread.push({ mine: true, text });
    thread.push({ mine: false, text: `Looking at ${context.title} now. I will answer here and attach what I change.` });
  }
</script>

<aside class="p-agentpanel p-askpanel" aria-label="Ask {AGENTS[model.agent].name}">
  <div class="p-askpanel-head">
    <span class="p-askpanel-who"
      ><AgentMark {...agentMark(model.agent)} size="sm" />{AGENTS[model.agent].name}<small>{model.account}</small></span
    >
    <Button variant="ghost" size="sm" iconOnly icon="square-pen" label="New chat" onpress={() => (thread = [])} />
    <Button variant="ghost" size="sm" iconOnly icon="x" label="Close" onpress={onclose} />
  </div>
  <div class="p-askpanel-ctx">Looking at <ObjectChip type={context.type} id={context.id} title={context.title} /></div>
  <div class="p-askpanel-body">
    <div class="p-msg">
      <AgentMark {...agentMark(model.agent)} size="sm" />
      <div class="p-msg-body">
        <div class="p-msg-meta"><b>{AGENTS[model.agent].name}</b><span class="p-c3">now</span></div>
        <p>I can see what is on this page. Ask about it, or tell me what to change.</p>
      </div>
    </div>
    {#each thread as m, i (i)}
      <div class={['p-msg', { mine: m.mine }]}>
        {#if m.mine}<Avatar initials={me.initials} hue={me.hue} size="sm" />{:else}<AgentMark {...agentMark(model.agent)} size="sm" />{/if}
        <div class="p-msg-body">
          <div class="p-msg-meta"><b>{m.mine ? 'You' : AGENTS[model.agent].name}</b><span class="p-c3">now</span></div>
          <p>{m.text}</p>
        </div>
      </div>
    {/each}
  </div>
  <Composer placeholder="Ask {AGENTS[model.agent].name} about this page" {model} onmodel={(v) => (model = v)} onsend={send} />
</aside>
