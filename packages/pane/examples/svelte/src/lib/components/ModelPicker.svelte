<script lang="ts">
  import { AGENTS, type Account, type AgentChoice, type MenuItem } from '../types';
  import { accountItems } from '../accounts';
  import AgentMark from './AgentMark.svelte';
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';

  interface Props {
    value: AgentChoice;
    accounts: Account[];
    showAccount?: boolean;
    align?: 'start' | 'end';
    onchange?: (value: AgentChoice) => void;
  }

  let { value, accounts, showAccount = false, align = 'start', onchange }: Props = $props();

  const items: MenuItem[] = $derived(accountItems(accounts, value));
</script>

<Menu {items} {align} class="p-model-menu" label="Choose model and account" onselect={(id) => onchange?.(accounts[Number(id)])}>
  {#snippet trigger({ open, toggle })}
    <button type="button" class="p-model" aria-haspopup="menu" aria-expanded={open} onclick={toggle}>
      <AgentMark agent={value.agent} size="sm" />{AGENTS[value.agent].name}{#if showAccount}<span class="p-acct"
          >- {value.account}</span
        >{/if}<Icon name="chevron-down" />
    </button>
  {/snippet}
</Menu>
