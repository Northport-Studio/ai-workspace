import type { Account, AgentChoice, MenuItem } from './types';

// Menu ids are account indexes, so pickers can hand back the account object.
export function accountItems(accounts: Account[], value: AgentChoice): MenuItem[] {
  return accounts.map((a, i) => ({
    id: String(i),
    agent: a.agent,
    acct: a.account,
    meta: a.owner,
    radio: true,
    checked: a.agent === value.agent && a.account === value.account,
  }));
}
