<script lang="ts">
	import { onMount } from "svelte";
	import { AgentAccountRow, Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, TextField, Icon, Menu, MenuItem, Modal, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import AgentDialogs from "#lib/chat/AgentDialogs.svelte";
	import { AgentsTabView } from "./agents-tab.svelte.ts";

	const view = new AgentsTabView();
	onMount(view.mount);
	const { agents, startRename, confirmRename, signedIn, submitKey, useAccount, confirmRemove, copyUserCode } = view;

	let addAnchor = $state<HTMLElement | null>(null); // ui-state: the add menu is open, hanging from this element
	let addOpen = $state(false); // ui-state: the add menu is open
</script>

<div class="contents" data-account-section="agents">
	<SettingsHeading first id="agents" title="Agents" description="The coding agents that work for you. Each runs with your own account, inside containers.">
		{#snippet aside()}
			{#if agents.loaded && agents.catalog.length > 0}
				<div bind:this={addAnchor} class="flex-none">
					<Button variant="secondary" size="sm" disabled={agents.busy} onclick={() => (addOpen = !addOpen)}>Add agent<Icon name="chevron-down" size={16} /></Button>
				</div>
			{/if}
		{/snippet}
	</SettingsHeading>
	{#if addOpen}
		<Menu anchor={addAnchor} placement="bottom-end" width={220} label="Add agent" onclose={() => (addOpen = false)}>
			{#each agents.accountAgents as agent (agent.provider)}
				<MenuItem onselect={() => agents.startAdd(agent.provider)}>{agent.name}</MenuItem>
			{/each}
		</Menu>
	{/if}
	{#if agents.error && !agents.login && !agents.adding}
		<Banner tone="red">
			{agents.error}
			{#snippet action()}{#if !agents.loaded || agents.catalog.length === 0}<Button variant="secondary" size="sm" onclick={() => agents.load()}>Try again</Button>{/if}{/snippet}
		</Banner>
	{/if}
	{#if !agents.loaded}
		<div class="flex flex-col gap-[9px] rounded-(--r-3) border border-line bg-(--panel) px-[15px] py-[15px]" aria-busy="true" aria-label="Loading">
			<Skeleton width={130} />
			<Skeleton width={200} />
		</div>
	{:else if agents.accounts.length === 0}
		<div data-agent-list>
			<EmptyState title="No agents connected">Add Claude Code, Codex or Cursor: sign in once, or paste an API key. Chats and projects then run with your account.</EmptyState>
		</div>
	{:else}
		<ul class="m-0 flex list-none flex-col rounded-(--r-3) border border-line bg-(--panel) px-[13px] py-[2px]" data-agent-list>
			{#each agents.accounts as account, i (account.id)}
				<li class={i > 0 ? "border-t border-line" : ""}>
					<AgentAccountRow
						agentName={agents.agentName(account.provider)}
						label={account.label}
						status={account.status}
						auth={account.auth}
						active={account.isActive}
						pinnedTo={account.workspaces.map((w) => `${w.name} in ${w.orgName}`)}
						busy={agents.busy}
						onsignin={() => agents.signIn(account.id)}
						onreplace={() => agents.startReplace(account)}
						onuse={account.workspaces.length ? undefined : () => useAccount(account)}
						onremove={() => (view.removing = account)}
						onrename={() => startRename(account)}
						email={account.email}
					/>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<AgentDialogs {agents} runnersHref={view.runnersHref} onsignedin={signedIn} onsubmitkey={submitKey} oncopy={copyUserCode} />

{#if view.renaming}
	<Modal label="Rename {view.renaming.label}" width={400} onclose={() => (view.renaming = null)}>
		<DialogHeader title="Rename {view.renaming.label}" description="The name settings, the model picker and the chat's usage show for it." />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]" data-agent-rename>
				<TextField label="Name" value={view.newLabel} autofocus error={agents.error} oninput={(v) => (view.newLabel = v.slice(0, 60))} onenter={() => void confirmRename()} />
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (view.renaming = null)}>Cancel</Button>
			<Button variant="primary" disabled={!view.newLabel.trim() || agents.busy} loading={agents.busy} onclick={() => void confirmRename()}>Rename</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if view.removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${view.removing.label}?`}
		body={`Yard deletes the stored ${view.removing.auth === "api_key" ? "key" : "sign-in"} for ${agents.agentName(view.removing.provider)}. Chats and projects can no longer run with this account until you add it again.`}
		confirmLabel="Remove"
		busy={view.removeBusy}
		onconfirm={confirmRemove}
		oncancel={() => (view.removing = null)}
	/>
{/if}
