<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { AGENTS, type Account, type AgentChoice, type AgentKey, type Rest } from '../types';
  import { accountItems } from '../accounts';
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';

  interface Props extends Rest<HTMLAttributes<HTMLDivElement>> {
    agent: AgentKey;
    account: string;
    accounts: Account[];
    primary?: boolean;
    onstart?: () => void;
    onpick?: (choice: AgentChoice) => void;
  }

  let { agent, account, accounts, primary = false, onstart, onpick, class: cls, ...rest }: Props = $props();

  const items = $derived(accountItems(accounts, { agent, account }));
</script>

<div {...rest} class={['p-split sm p-startwork', cls]}>
  <button type="button" class={['p-btn sm', { primary }]} onclick={onstart}>
    <Icon name="play" />Start with {AGENTS[agent].name}<span class="p-acct"> - {account}</span>
  </button>
  <Menu {items} align="end" class="p-model-menu" label="Choose agent and account" onselect={(id) => onpick?.(accounts[Number(id)])}>
    {#snippet trigger({ open, toggle })}
      <button
        type="button"
        class={['p-btn sm caret', { primary }]}
        aria-label="Choose agent and account"
        aria-haspopup="menu"
        aria-expanded={open}
        onclick={toggle}><Icon name="chevron-down" /></button
      >
    {/snippet}
  </Menu>
</div>
