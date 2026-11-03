<script lang="ts">
	import { AgentAccountRow, AgentAddPanel, AgentLoginPanel, Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, TextField, Icon, Menu, MenuItem, Modal, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import AgentLoginTerminal from "#lib/chat/AgentLoginTerminal.svelte";
	import { AgentsTabView } from "./agents-tab.svelte.ts";

	const view = new AgentsTabView();
	const { agents, startRename, confirmRename, signedIn, submitKey, useAccount, confirmRemove, copyUserCode } = view;

	let addAnchor = $state<HTMLElement | null>(null);
	let addOpen = $state(false);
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
			{#each agents.catalog as agent (agent.provider)}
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
		<div class="flex flex-col gap-[9px] rounded-panel border border-line bg-surface px-[15px] py-[15px]" aria-busy="true" aria-label="Loading">
			<Skeleton width={130} />
			<Skeleton width={200} />
		</div>
	{:else if agents.accounts.length === 0}
		<div data-agent-list>
			<EmptyState title="No agents connected">Add Claude Code, Codex or Cursor: sign in once, or paste an API key. Chats and projects then run with your account.</EmptyState>
		</div>
	{:else}
		<ul class="m-0 flex list-none flex-col rounded-panel border border-line bg-surface px-[13px] py-[2px]" data-agent-list>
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

{#if agents.login}
	<Modal label="Sign in to {agents.loginAgentName}" width={agents.terminalOpen ? 720 : 480} onclose={() => agents.cancel()}>
		<DialogHeader title="Sign in to {agents.loginAgentName}" description="The agent's own sign-in runs on one of your runners. Nothing is typed into Yard except the code." />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentLoginPanel
					agentName={agents.loginAgentName}
					state={agents.login}
					code={agents.code}
					stale={agents.stale}
					busy={agents.busy}
					runnersHref={agents.needsRunner ? view.runnersHref : undefined}
					oncodechange={(v) => agents.setCode(v)}
					onsubmit={() => agents.submitCode()}
					onrestart={(runnerId) => agents.login && agents.signIn(agents.login.accountId, runnerId)}
					oncancel={() => agents.cancel()}
					ondone={signedIn}
					oncopy={copyUserCode}
				/>
				<AgentLoginTerminal {agents} />
			</div>
		</DialogBody>
	</Modal>
{/if}

{#if agents.adding}
	{@const adding = agents.adding}
	{@const agentName = agents.agentName(adding.provider)}
	{@const title = adding.replace ? `Replace the key of ${adding.replace.label}` : `Add ${agentName}`}
	<Modal label={title} width={adding.replace ? 440 : 580} onclose={() => agents.cancelAdd()}>
		<DialogHeader {title} description={adding.replace ? "The new key takes the old one's place. The old key is deleted from Yard." : agents.canSignIn(adding.provider) ? "Sign in with your account, or let it run on an API key." : "It runs on an API key."} />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentAddPanel
					{agentName}
					keyHint={agents.keyHint(adding.provider)}
					apiKey={agents.apiKey}
					error={agents.keyError}
					busy={agents.busy}
					oninput={(v) => agents.setApiKey(v)}
					onsubmit={submitKey}
					replace={!!adding.replace}
					onsignin={adding.replace || !agents.canSignIn(adding.provider) ? undefined : () => agents.signInInstead()}
					oncancel={() => agents.cancelAdd()}
				/>
			</div>
		</DialogBody>
	</Modal>
{/if}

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
