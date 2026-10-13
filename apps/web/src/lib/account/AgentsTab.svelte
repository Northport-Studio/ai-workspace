<script lang="ts">
	import { onMount } from "svelte";
	import { AgentAccountRow, AgentAddPanel, AgentEndpointFields, AgentLoginPanel, Banner, Button, ConfirmDialog, DialogBody, DialogHeader, DialogFooter, EmptyState, Icon, Menu, MenuItem, Modal, SettingsHeading, Skeleton, TextField } from "@yard/shared/ui";
	import { type AgentAccount, AgentAccountsState, API_KEY_HINT, BASE_URL_HINT, takesEndpoint } from "#lib/state/agent-accounts.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { copyText, LAST_ORG_KEY } from "#lib/state/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const agents = new AgentAccountsState();

	let addAnchor = $state<HTMLElement | null>(null);
	let addOpen = $state(false);
	let removing = $state<AgentAccount | null>(null);
	let removeBusy = $state(false);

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

	async function saveEdit() {
		const account = await agents.saveEdit();
		if (account) toasts.show(`Saved ${account.label}`);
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
			<EmptyState title="No agents connected">Add Claude Code, Codex, Cursor, Qwen Code or opencode: sign in once, or paste an API key. Chats and projects then run with your account.</EmptyState>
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
						baseUrl={account.baseUrl}
						model={account.model}
						onedit={() => agents.startEdit(account)}
						onremove={() => (removing = account)}
					/>
				</li>
			{/each}
		</ul>
	{/if}
</div>

{#if agents.login}
	<Modal label="Sign in to {agents.loginAgentName}" width={480} onclose={() => agents.cancel()}>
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
			</div>
		</DialogBody>
	</Modal>
{/if}

{#if agents.adding}
	{@const adding = agents.adding}
	{@const agentName = agents.agentName(adding.provider)}
	{@const keyOnly = agents.keyOnly(adding.provider)}
	{@const title = adding.replace ? `Replace the key of ${adding.replace.label}` : `Add ${agentName}`}
	<Modal label={title} width={adding.replace || keyOnly ? 440 : 580} onclose={() => agents.cancelAdd()}>
		<DialogHeader {title} description={adding.replace ? "The new key takes the old one's place. The old key is deleted from Yard." : keyOnly ? `${agentName} runs on an API key.` : "Sign in with your account, or let it run on an API key."} />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentAddPanel
					{agentName}
					keyHint={API_KEY_HINT[adding.provider] ?? ""}
					apiKey={agents.apiKey}
					error={agents.keyError}
					busy={agents.busy}
					oninput={(v) => agents.setApiKey(v)}
					onsubmit={submitKey}
					onsignin={adding.replace || keyOnly ? undefined : () => agents.signInInstead()}
					submitLabel={adding.replace ? "Replace key" : "Add key"}
					oncancel={() => agents.cancelAdd()}
					endpoint={takesEndpoint(adding.provider)
						? { baseUrl: agents.baseUrl, model: agents.model, error: agents.baseUrlError, hint: BASE_URL_HINT[adding.provider], onbaseurl: (v) => agents.setBaseUrl(v), onmodel: (v) => agents.setModel(v) }
						: undefined}
				/>
			</div>
		</DialogBody>
	</Modal>
{/if}

{#if agents.editing}
	{@const editing = agents.editing}
	{@const endpoint = editing.account.auth === "api_key" && takesEndpoint(editing.account.provider)}
	<Modal label="Edit {editing.account.label}" width={440} onclose={() => agents.cancelEdit()}>
		<DialogHeader title="Edit {editing.account.label}" description={endpoint ? "The key stays as it is. Leave the base URL empty to use the provider's own API." : "The sign-in stays as it is."} />
		<DialogBody>
			<div class="flex flex-col gap-[10px] pb-[8px] pt-[6px]" data-agent-edit>
				<TextField name="agent-label" label="Name" autocomplete="off" size="sm" inset={false} value={editing.label} error={editing.error} disabled={agents.busy} oninput={(v) => agents.setLabel(v)} onenter={saveEdit} />
				{#if endpoint}
					<AgentEndpointFields baseUrl={agents.baseUrl} model={agents.model} error={agents.baseUrlError} hint={BASE_URL_HINT[editing.account.provider]} disabled={agents.busy} onbaseurl={(v) => agents.setBaseUrl(v)} onmodel={(v) => agents.setModel(v)} onenter={saveEdit} />
				{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" disabled={agents.busy} onclick={() => agents.cancelEdit()}>Cancel</Button>
			<Button variant="primary" loading={agents.busy} disabled={agents.busy} onclick={saveEdit}>Save</Button>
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
