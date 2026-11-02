<script lang="ts">
	import { onMount } from "svelte";
	import { AgentAccountRow, AgentAddPanel, AgentLoginPanel, Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, TextField, Icon, Menu, MenuItem, Modal, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import { type AgentAccount, AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { copyText, LAST_ORG_KEY } from "#lib/state/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import AgentLoginTerminal from "#lib/chat/AgentLoginTerminal.svelte";

	const agents = new AgentAccountsState();

	let addAnchor = $state<HTMLElement | null>(null);
	let addOpen = $state(false);
	let removing = $state<AgentAccount | null>(null);
	let removeBusy = $state(false);
	/** The account being renamed, and the name typed for it. */
	let renaming = $state<AgentAccount | null>(null);
	let newLabel = $state("");

	function startRename(account: AgentAccount) {
		renaming = account;
		newLabel = account.label;
	}

	async function confirmRename() {
		const account = renaming;
		const label = newLabel.trim();
		if (!account || !label) return;
		if (await agents.rename(account.id, label)) {
			renaming = null;
			toasts.show(`Renamed to ${label}`);
		}
	}

	/** The Runners page of the org that was open last: a sign-in needs one of its runners. */
	const runnersHref = $derived.by(() => {
		const last = typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_ORG_KEY);
		const slug = auth.orgs.find((o) => o.slug === last)?.slug ?? auth.orgs[0]?.slug;
		return slug ? `/${slug}/runners` : "/app";
	});

	onMount(() => {
		void agents.load();
		return () => agents.dispose();
	});

	async function signedIn() {
		const name = agents.loginAgentName;
		await agents.cancel();
		toasts.show(`Signed in to ${name}`);
	}

	/** The key is sent and forgotten; what is said afterwards names the agent, never the key. */
	async function submitKey() {
		const replacing = agents.adding?.replace;
		const account = await agents.submitKey();
		if (account) toasts.show(replacing ? `Replaced the key of ${account.label}` : `${agents.agentName(account.provider)} now has an API key`);
	}

	async function useAccount(account: AgentAccount) {
		if (await agents.setActive(account.id)) toasts.show(`${agents.agentName(account.provider)} now runs as ${account.label}`);
		else toasts.show(agents.error ?? "Could not switch accounts", "error");
	}

	async function confirmRemove() {
		const account = removing;
		if (!account || removeBusy) return;
		removeBusy = true;
		const ok = await agents.remove(account.id);
		removeBusy = false;
		if (ok) {
			removing = null;
			toasts.show(`Removed ${account.label}`);
		} else toasts.show(agents.error ?? "Could not remove the account", "error");
	}

	async function copyUserCode(text: string) {
		if (await copyText(text)) toasts.show("Code copied");
		else toasts.show("Copy failed. Select the code and copy it by hand.", "error");
	}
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
						onremove={() => (removing = account)}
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
					runnersHref={agents.needsRunner ? runnersHref : undefined}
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

{#if renaming}
	<Modal label="Rename {renaming.label}" width={400} onclose={() => (renaming = null)}>
		<DialogHeader title="Rename {renaming.label}" description="The name settings, the model picker and the chat's usage show for it." />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]" data-agent-rename>
				<TextField label="Name" value={newLabel} autofocus error={agents.error} oninput={(v) => (newLabel = v.slice(0, 60))} onenter={() => void confirmRename()} />
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (renaming = null)}>Cancel</Button>
			<Button variant="primary" disabled={!newLabel.trim() || agents.busy} loading={agents.busy} onclick={() => void confirmRename()}>Rename</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${removing.label}?`}
		body={`Yard deletes the stored ${removing.auth === "api_key" ? "key" : "sign-in"} for ${agents.agentName(removing.provider)}. Chats and projects can no longer run with this account until you add it again.`}
		confirmLabel="Remove"
		busy={removeBusy}
		onconfirm={confirmRemove}
		oncancel={() => (removing = null)}
	/>
{/if}
