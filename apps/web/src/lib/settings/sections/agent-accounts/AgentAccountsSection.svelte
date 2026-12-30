<script lang="ts">
	/* You → Agent accounts (O14). Stateless: the system is `./agent-accounts.svelte.ts`; sign-in dialogs are AgentDialogs'. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Icon, IconButton, Menu, MenuItem, Meter, Modal, RadioGroup, Select, Skeleton, TextField } from "@yard/shared/ui";
	import AgentDialogs from "#lib/chat/AgentDialogs.svelte";
	import type { AgentAccount } from "#lib/state/agent-accounts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { spend, type AgentAccountsSystem, type CapAction } from "./agent-accounts.svelte.ts";

	interface Props {
		system: AgentAccountsSystem;
	}

	let { system }: Props = $props();
	const agents = $derived(system.agents);
	// ui-state: which row's menu is open, and the button it hangs off
	let menu = $state<{ account: AgentAccount; anchor: HTMLElement } | null>(null);

	const CAP_ACTIONS: { value: CapAction; label: string; sub: string }[] = [
		{ value: "pause", label: "Pause its runs", sub: "Turns wait until the month turns or the cap goes up" },
		{ value: "fallback", label: "Use the next account", sub: "Your other account for this agent takes over" },
	];

	const statusText = (a: AgentAccount) => (a.status === "pending" ? "Not signed in" : a.status === "expired" ? "Signed out" : a.auth === "api_key" ? "API key" : (a.email ?? "Signed in"));

	onMount(system.mount);
</script>

<div class="p-settings" data-you-section="agent-accounts">
	{#if agents.error && !agents.login && !agents.adding}
		<Alert tone="danger" title="Agent accounts">{agents.error}</Alert>
	{/if}
	{#if !agents.loaded}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={240} /></div></div></section>
	{:else}
		{#each system.groups as { agent, accounts } (agent.provider)}
			<section class="p-setgroup" aria-labelledby="agent-{agent.provider}" data-agent-group={agent.provider}>
				<div class="p-setgroup-head">
					<h2 id="agent-{agent.provider}">{agent.name}</h2>
					<span class="p-c3">{accounts.length === 0 ? "No account" : `${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`}</span>
					<Button class="p-ml-auto" size="sm" icon="plus" disabled={agents.busy} onclick={() => agents.startAdd(agent.provider)}>Add account</Button>
				</div>
				<div class="p-setgroup-body">
					{#if accounts.length === 0}
						<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">Not connected</span><div class="p-setting-desc">Sign in once, or paste an API key; chats and projects then run as you</div></div></div>
					{/if}
					{#each accounts as account (account.id)}
						{@const s = spend(account)}
						<div class="p-setting" data-agent-account={account.label} data-default={account.isActive || undefined}>
							<div class="p-setting-text">
								<span class="p-setting-label aa-name">
									<span class="p-avatar agent sm" aria-hidden="true"><Icon name="bot" class="p-i" /></span>
									{account.label}
									{#if account.isActive}<Badge tone="accent">Default</Badge>{/if}
									{#if account.overCap}<Badge tone="danger">Over cap</Badge>{/if}
									{#if account.status !== "active"}<Badge tone="warning">{statusText(account)}</Badge>{/if}
								</span>
								<div class="p-setting-desc">
									{account.status === "active" ? statusText(account) : ""}{account.lastUsedAt ? ` · used ${relativeTime(account.lastUsedAt)}` : ""}
									{#if account.workspaces.length}
										<span class="aa-pins">
											Pinned to
											{#each account.workspaces as w (w.id)}
												<span class="p-badge outline">{w.name}<button type="button" class="aa-unpin" aria-label={`Unpin from ${w.name}`} onclick={() => system.unpin(account, w)}><Icon name="x" class="p-i" /></button></span>
											{/each}
										</span>
									{/if}
								</div>
								<div class="aa-meter"><Meter label={`${account.label} spend this month`} value={s.value} text={s.text} /></div>
							</div>
							<div class="p-setting-ctl">
								{#if account.status !== "active" && account.auth === "login"}<Button size="sm" disabled={agents.busy} onclick={() => agents.signIn(account.id)}>Sign in</Button>{/if}
								<IconButton label={`Actions for ${account.label}`} haspopup="menu" expanded={menu?.account.id === account.id} onclick={(e) => (menu = { account, anchor: e.currentTarget as HTMLElement })}>
									<Icon name="ellipsis" class="p-i" />
								</IconButton>
							</div>
						</div>
					{/each}
				</div>
			</section>
		{/each}
	{/if}
</div>

{#if menu}
	{@const a = menu.account}
	<Menu anchor={menu.anchor} placement="bottom-end" label={`Actions for ${a.label}`} onclose={() => (menu = null)}>
		<MenuItem icon="star" disabled={a.isActive || a.workspaces.length > 0} hint={a.workspaces.length ? "Pinned" : undefined} onselect={() => system.useAccount(a)}>Make default</MenuItem>
		<MenuItem icon="gauge" onselect={() => system.startCap(a)}>Spend cap…</MenuItem>
		<MenuItem icon="link" onselect={() => system.startPin(a)}>Pin to a project…</MenuItem>
		<MenuItem icon="pencil" onselect={() => system.startRename(a)}>Rename</MenuItem>
		{#if a.auth === "api_key"}<MenuItem icon="key" onselect={() => agents.startReplace(a)}>Replace key</MenuItem>{:else}<MenuItem icon="log-in" onselect={() => agents.signIn(a.id)}>Sign in again</MenuItem>{/if}
		<MenuItem icon="trash" tone="danger" onselect={() => (system.removing = a)}>Remove</MenuItem>
	</Menu>
{/if}

<AgentDialogs {agents} runnersHref={system.runnersHref} onsignedin={system.signedIn} onsubmitkey={system.submitKey} oncopy={system.copyUserCode} />

{#if system.capping}
	{@const draft = system.capping}
	<Modal width={440} label={`Spend cap for ${draft.account.label}`} onclose={() => (system.capping = null)}>
		<form
			class="contents"
			onsubmit={(event) => {
				event.preventDefault();
				void system.saveCap();
			}}
		>
			<DialogHeader title={`Spend cap for ${draft.account.label}`} description="Counted per calendar month (UTC). Empty: no cap." />
			<DialogBody>
				<div class="aa-form">
					<TextField label="Monthly cap" prefix="$" autofocus value={draft.dollars} error={system.capError} oninput={(v) => (draft.dollars = v)} />
					<RadioGroup label="At the cap" name="cap-action" options={CAP_ACTIONS} value={draft.action} onchange={(v) => (draft.action = v as CapAction)} />
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (system.capping = null)}>Cancel</Button>
				<Button variant="primary" type="submit" size="sm" loading={system.capBusy} disabled={!!system.capError}>Save</Button>
			</DialogFooter>
		</form>
	</Modal>
{/if}

{#if system.pinning}
	{@const draft = system.pinning}
	<Modal width={440} label={`Pin ${draft.account.label}`} onclose={() => (system.pinning = null)}>
		<DialogHeader title={`Pin ${draft.account.label} to a project`} description="A pinned account runs only in its projects, in place of your default there." />
		<DialogBody>
			{#if draft.options.length === 0}
				<p class="p-c2 aa-none">It is pinned to every project you can open here.</p>
			{:else}
				<Select label="Project" full value={draft.choice} options={draft.options} onchange={(v) => (draft.choice = v)} />
			{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={() => (system.pinning = null)}>Cancel</Button>
			<Button variant="primary" size="sm" loading={system.pinBusy} disabled={!draft.choice} onclick={system.savePin}>Pin</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if system.renaming}
	<Modal label="Rename {system.renaming.label}" width={400} onclose={() => (system.renaming = null)}>
		<DialogHeader title="Rename {system.renaming.label}" description="The name settings, the model picker and the chat's usage show for it." />
		<DialogBody>
			<TextField label="Name" value={system.newLabel} autofocus error={agents.error} oninput={(v) => (system.newLabel = v.slice(0, 60))} onenter={() => void system.confirmRename()} />
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={() => (system.renaming = null)}>Cancel</Button>
			<Button variant="primary" size="sm" disabled={!system.newLabel.trim() || agents.busy} loading={agents.busy} onclick={() => void system.confirmRename()}>Rename</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if system.removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${system.removing.label}?`}
		body={`Yard deletes the stored ${system.removing.auth === "api_key" ? "key" : "sign-in"} for ${agents.agentName(system.removing.provider)}. Chats and projects can no longer run with this account until you add it again.`}
		confirmLabel="Remove"
		busy={system.removeBusy}
		onconfirm={system.confirmRemove}
		oncancel={() => (system.removing = null)}
	/>
{/if}

<style>
	.aa-name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.aa-pins {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		margin-left: 6px;
	}
	.aa-unpin {
		all: unset;
		cursor: pointer;
		display: inline-flex;
		margin-left: 2px;
	}
	.aa-meter {
		margin-top: 6px;
		max-width: 320px;
	}
	.aa-form {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.aa-none {
		margin: 0;
	}
</style>
