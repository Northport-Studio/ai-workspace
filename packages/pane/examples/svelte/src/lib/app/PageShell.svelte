<script lang="ts">
  import type { Snippet } from 'svelte';
  import { AppShell, StatusBar, StatusItem } from '../components';
  import type { ObjectType } from '../types';
  import AppRail from './AppRail.svelte';
  import AskPanel from './AskPanel.svelte';

  interface Props {
    context: { type: ObjectType; id?: string; title: string };
    sidebar?: Snippet;
    content: Snippet<[{ askOpen: boolean; toggleAsk: () => void }]>;
  }

  let { context, sidebar, content }: Props = $props();

  // ui-state: whether the Ask side panel is open
  let askOpen = $state(false);
  const toggleAsk = () => (askOpen = !askOpen);
</script>

{#snippet rail()}<AppRail />{/snippet}
{#snippet main()}{@render content({ askOpen, toggleAsk })}{/snippet}
{#snippet ask()}<AskPanel {context} onclose={() => (askOpen = false)} />{/snippet}
{#snippet statusbar()}
  <StatusBar>
    <StatusItem icon="circle-check" label="Synced" tone="ok" />
    <StatusItem icon="git-branch" label="main" />
    {#snippet right()}
      <StatusItem icon="sparkles" label="3 agent runs" />
      <StatusItem icon="server" label="Local - Studio Mac" />
    {/snippet}
  </StatusBar>
{/snippet}

<AppShell {rail} {sidebar} {main} agentPanel={askOpen ? ask : undefined} {statusbar} />
