<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { AGENTS, agentMark, type Account, type AgentChoice, type MenuItem, type Rest } from '../types';
  import { accountItems } from '../accounts';
  import AgentMark from './AgentMark.svelte';
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';

  // Rest props and `class` go to the trigger button.
  interface Props extends Rest<HTMLButtonAttributes, 'value' | 'onchange'> {
    value: AgentChoice;
    accounts: Account[];
    showAccount?: boolean;
    align?: 'start' | 'end';
    onchange?: (value: AgentChoice) => void;
  }

  let { value, accounts, showAccount = false, align = 'start', onchange, class: cls, ...rest }: Props = $props();

  const items: MenuItem[] = $derived(accountItems(accounts, value));
</script>

<Menu {items} {align} class="p-model-menu" label="Choose model and account" onselect={(id) => onchange?.(accounts[Number(id)])}>
  {#snippet trigger({ open, toggle })}
    <button {...rest} type="button" class={['p-model', cls]} aria-haspopup="menu" aria-expanded={open} onclick={toggle}>
      <AgentMark {...agentMark(value.agent)} size="sm" />{AGENTS[value.agent].name}{#if showAccount}<span class="p-acct"
          >- {value.account}</span
        >{/if}<Icon name="chevron-down" />
    </button>
  {/snippet}
</Menu>
