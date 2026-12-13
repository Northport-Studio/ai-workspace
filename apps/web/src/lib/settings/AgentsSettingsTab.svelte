<script lang="ts">
	/*
	 * Agents: the workspace's agents with their model, effort, instructions and order, and under each your own accounts
	 * bound to it, in order, with the rules each may serve; the delegation limits and the turn limit; what happens when a
	 * list has no one left; the defaults new agents are seeded from. First, as round 38 lays it out: Who builds, Who
	 * reviews (the agent that reads each changed diff and comments on its lines), Accounts, and Ask before (what agents
	 * stop and ask about on every project). Changes save as they are made.
	 */
	import { AGENT_CATALOG, capabilitiesOf } from "@yard/shared/contract";
	import { AgentLogo, Button, AskBeforeField, Icon, IconButton, Select, SettingsSection, TextArea, TextField, SettingRow, Toggle, ViewState } from "@yard/shared/ui";
	import { reviewerChoices, ASK_BEFORE_OFFER } from "#lib/crew/reviewer.ts";
	import type { CrewState, WorkspaceAgent } from "#lib/crew/crew.svelte.ts";
	import type { WorkspaceSession } from "#lib/chat/panel-env.ts";
	import type { SettingsForm } from "./form.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		form: SettingsForm;
		/** The workspace's agents, made by the workspace layout while this tab is open. */
		crew: CrewState;
	}

	let { session, form, crew }: Props = $props();

	$effect(() => void crew.load());

	const canEdit = $derived(session.isOwner || session.canEdit);
	/** What is being typed, by field: it is saved when the field is left. */
	let edits = $state<Record<string, string>>({});
	function commit(key: string, save: (value: string) => void) {
		const value = edits[key];
		if (value === undefined) return;
		delete edits[key];
		save(value);
	}
	const NO_ONE = [
		{ value: "ask", label: "Ask me" },
		{ value: "wait", label: "Wait for the reset" },
	];
	const modelsOf = (provider: string) => [{ value: "", label: "The provider's default" }, ...(AGENT_CATALOG.find((one) => one.provider === provider)?.models ?? []).map((model) => ({ value: model.id, label: model.name }))];
	const effortsOf = (provider: string) => [{ value: "", label: "Default effort" }, ...(AGENT_CATALOG.find((one) => one.provider === provider)?.efforts ?? []).map((effort) => ({ value: effort, label: effort }))];

	/** First tasks, one per line. */
	const lines = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 20);
	/** Tags as `yard agent list` shows them: lowercase words, no repeats. */
	const tagList = (value: string) => [...new Set(value.split(",").map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 20);

	const providers = $derived(form.accounts.catalog.map((agent) => ({ value: agent.provider, label: agent.name })));
	let adding = $state(""); // ui-state: the agent picked, before Add

	/** Your accounts that can run here, as plain text with a tick (a warning when signed out). */
	const signedIn = $derived(form.accounts.accounts.filter((account) => account.status !== "pending"));
	/** The workspace's agents that need an account and have none of yours: each gets a Connect button. */
	const unconnected = $derived(
		[...new Set(crew.agents.map((agent) => agent.provider))]
			.filter((provider) => !capabilitiesOf(provider).noAccount && !signedIn.some((account) => account.provider === provider))
			.map((provider) => ({ provider, name: form.accounts.agentName(provider) })),
	);

	const accountsOf = (provider: string) => crew.accounts.filter((account) => account.provider === provider);
	/** Your accounts of this provider that are not bound here yet. */
	const unbound = (provider: string) => form.accounts.accounts.filter((account) => account.provider === provider && account.status !== "pending" && !crew.accounts.some((one) => one.accountId === account.id)).map((account) => ({ value: account.id, label: account.label }));

	function move(agent: WorkspaceAgent, by: -1 | 1) {
		const ids = crew.agents.map((one) => one.id);
		const at = ids.indexOf(agent.id);
		if (at + by < 0 || at + by >= ids.length) return;
		[ids[at], ids[at + by]] = [ids[at + by]!, ids[at]!];
		void crew.orderAgents(ids);
	}

	/** A kind's key from its name: "3D models" → "3d_models". */
	const kindKey = (label: string) => label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
	let newKind = $state(""); // ui-state: the name typed, before Add a kind
	function addKind() {
		const label = newKind.trim();
		if (!kindKey(label)) return;
		void crew.putKind(kindKey(label), { label, hint: null, agents: [] }, `Added ${label}`).then((ok) => ok && (newKind = ""));
	}
	/** A kind's list with entry `i` moved one place. */
	function swap<T>(list: T[], i: number, by: -1 | 1): T[] {
		const next = [...list];
		[next[i], next[i + by]] = [next[i + by]!, next[i]!];
		return next;
	}

	function toggleRule(account: { accountId: string; allowedRules: string[] | null }, rule: string, on: boolean) {
		const all = crew.rules.map((one) => one.id);
		const now = account.allowedRules ?? all;
		const next = on ? [...now, rule] : now.filter((id) => id !== rule);
		void crew.setAccountRules(account.accountId, next.length === all.length ? null : next);
	}
</script>

<SettingsSection layout="field" title="Who builds" description="Used when nobody picks an agent in the composer.">
	<div class="flex max-w-[320px] flex-col gap-[8px]" role="group" aria-label="Default model for agents" data-default-agent>
		<Select label="Default model" hideLabel full size="sm" value={form.modelValue} options={form.modelChoices} placeholder="No default, each person picks" disabled={!canEdit} onchange={(value) => form.pickModel(value)} />
		{#if form.effortChoices.length > 0}
			<Select label="Default effort" hideLabel full size="sm" value={form.agentDefaults.defaultEffort ?? ""} options={form.effortChoices} disabled={!canEdit} onchange={(value) => form.pickEffort(value)} />
		{/if}
	</div>
</SettingsSection>

<SettingsSection layout="field" title="Who reviews" description="Reads every diff before you do and comments on it.">
	<div class="flex max-w-[320px] flex-col gap-[8px]" data-reviewer-agent>
		<Select label="Who reviews" hideLabel full size="sm" value={crew.settings?.reviewerAgentId ?? ""} options={reviewerChoices(crew.agents)} disabled={!canEdit || !crew.settings || crew.busy} onchange={(value) => void crew.updateSettings({ reviewerAgentId: value || null })} />
	</div>
</SettingsSection>

<SettingsSection title="Kinds of work" description="Who does each kind of work, in order: the first one free does it, on the model set here. Agents pick the kind from the task and hand it on with yard crew run --skill. A model picked for a ticket, a project or a rule wins; a kind with nobody on it changes nothing.">
	<ul class="m-0 flex list-none flex-col gap-3 p-0" data-kinds-of-work>
		{#each crew.kindRows as kind, at (kind.key)}
			<li class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-3" data-kind={kind.key}>
				<div class="flex items-center gap-2">
					<span class="min-w-0 flex-1"><TextField size="sm" ariaLabel="Name of {kind.label}" value={edits[`kind:${kind.key}`] ?? kind.label} disabled={!session.isOwner} oninput={(value) => (edits[`kind:${kind.key}`] = value)} onblur={() => commit(`kind:${kind.key}`, (value) => value.trim() && value.trim() !== kind.label && void crew.putKind(kind.key, { label: value.trim(), hint: kind.hint, agents: kind.agents }))} /></span>
					<span class="flex-none font-mono text-small text-fg-muted max-sm:hidden">--skill {kind.key}</span>
					{#if session.isOwner}
						<IconButton label="Move {kind.label} up" size={28} disabled={at === 0 || crew.busy} onclick={() => void crew.moveKind(kind, -1)}><Icon name="chevron-up" size={14} /></IconButton>
						<IconButton label="Move {kind.label} down" size={28} disabled={at === crew.kindRows.length - 1 || crew.busy} onclick={() => void crew.moveKind(kind, 1)}><Icon name="chevron-down" size={14} /></IconButton>
						<IconButton label={kind.builtin ? `Reset ${kind.label}` : `Delete ${kind.label}`} size={28} disabled={crew.busy} onclick={() => void crew.deleteKind(kind)}><Icon name={kind.builtin ? "refresh" : "trash"} size={14} /></IconButton>
					{/if}
				</div>
				<span data-kind-hint><TextField size="sm" ariaLabel="What {kind.label} is" placeholder="What it is, so agents know when to use it: meshes, textures, Blender scenes" value={edits[`hint:${kind.key}`] ?? kind.hint ?? ""} disabled={!session.isOwner} oninput={(value) => (edits[`hint:${kind.key}`] = value)} onblur={() => commit(`hint:${kind.key}`, (value) => value.trim() !== (kind.hint ?? "") && void crew.putKind(kind.key, { label: kind.label, hint: value.trim() || null, agents: kind.agents }))} /></span>
				<ol class="m-0 flex list-none flex-col gap-1.5 p-0" data-kind-agents>
					{#each kind.rows as row, i (row.agentId)}
						<li class="flex items-center gap-2" data-kind-agent={row.name}>
							<span class="w-4 flex-none text-small text-fg-muted">{i + 1}</span>
							<span class="min-w-[64px] flex-1 truncate text-small text-fg">{row.name}</span>
							<span class="w-[220px] flex-none max-sm:w-[112px]"><Select label="Model of {row.name} for {kind.label}" hideLabel full size="sm" value={row.model ?? ""} options={row.options} disabled={!session.isOwner || crew.busy} onchange={(value) => void crew.setKindAgents(kind, kind.agents.map((one) => (one.agentId === row.agentId ? { ...one, model: value || null } : one)))} /></span>
							{#if session.isOwner}
								<IconButton label="Try {row.name} sooner" size={24} disabled={i === 0 || crew.busy} onclick={() => void crew.setKindAgents(kind, swap(kind.agents, i, -1))}><Icon name="chevron-up" size={12} /></IconButton>
								<IconButton label="Try {row.name} later" size={24} disabled={i === kind.rows.length - 1 || crew.busy} onclick={() => void crew.setKindAgents(kind, swap(kind.agents, i, 1))}><Icon name="chevron-down" size={12} /></IconButton>
								<IconButton label="Take {row.name} off {kind.label}" size={24} disabled={crew.busy} onclick={() => void crew.setKindAgents(kind, kind.agents.filter((one) => one.agentId !== row.agentId))}><Icon name="close" size={12} /></IconButton>
							{/if}
						</li>
					{:else}
						<li class="text-small text-fg-muted">Nobody: whoever the rule picks does it, on their own model.</li>
					{/each}
				</ol>
				{#if session.isOwner && crew.agents.some((agent) => !kind.agents.some((one) => one.agentId === agent.id))}
					<span class="max-w-[320px]" data-kind-add-agent><Select label="Add an agent to {kind.label}" hideLabel full size="sm" value="" placeholder="Add an agent" options={crew.agents.filter((agent) => !kind.agents.some((one) => one.agentId === agent.id)).map((agent) => ({ value: agent.id, label: agent.name }))} disabled={crew.busy} onchange={(value) => value && void crew.setKindAgents(kind, [...kind.agents, { agentId: value, model: null, effort: null }])} /></span>
				{/if}
			</li>
		{/each}
	</ul>
	{#if session.isOwner}
		<div class="mt-3 flex max-w-[480px] items-center gap-2" data-add-kind>
			<span class="min-w-0 flex-1"><TextField size="sm" ariaLabel="Name of the new kind of work" placeholder="A new kind, such as 3D models" value={newKind} oninput={(value) => (newKind = value)} /></span>
			<Button variant="secondary" size="sm" disabled={!kindKey(newKind) || crew.busy || crew.kinds.some((one) => one.key === kindKey(newKind))} onclick={addKind}>Add a kind</Button>
		</div>
	{/if}
</SettingsSection>

<SettingsSection layout="field" title="Accounts" description="Agents run on these accounts in this workspace.">
	<div class="flex flex-col items-start gap-2" data-agent-accounts-summary>
		{#each signedIn as account (account.id)}
			<span class="inline-flex min-w-0 max-w-full items-center gap-2 text-small font-medium text-fg" data-signed-in={account.provider}>
				<Icon name={account.status === "expired" ? "alert" : "check-circle"} size={16} class={account.status === "expired" ? "flex-none text-warn-text" : "flex-none text-ok-text"} />
				<span class="min-w-0 truncate">{form.accounts.agentName(account.provider)}, {account.label}{account.status === "expired" ? " (signed out)" : ""}</span>
			</span>
		{:else}
			<span class="text-small text-fg-muted">None</span>
		{/each}
		{#if unconnected.length}
			<div class="flex flex-wrap gap-2">
				{#each unconnected as agent (agent.provider)}
					<Button variant="secondary" size="sm" href="/account#agents">Connect {agent.name}</Button>
				{/each}
			</div>
		{/if}
	</div>
</SettingsSection>

<SettingsSection layout="field" title="Ask before" description="Agents stop and ask before these, on every project.">
	<div data-ask-before>
		{#if crew.settings}
			<AskBeforeField plain title={null} label="Ask before" placeholder="Ask before…" offer={ASK_BEFORE_OFFER} items={crew.settings.askBefore} disabled={!canEdit || crew.busy} onchange={(items) => void crew.updateSettings({ askBefore: items })} />
		{:else}
			<span class="text-small text-fg-muted">Loading…</span>
		{/if}
	</div>
</SettingsSection>

<SettingsSection layout="field" title="Agents" description="Everyone here sees these, so specs must not hold secrets. The lead calls the others by name for what they get first; the list is not exclusive. The accounts under each are yours alone.">
	<ViewState viewState={crew.error ? "error" : !crew.loaded ? "loading" : crew.agents.length ? "ready" : "empty"} errorText={crew.error ?? undefined} onretry={() => void crew.load()} emptyText="No agents yet. Add one below." size="sm">
		{#snippet children()}
	<ul class="m-0 flex list-none flex-col gap-3 p-0" data-workspace-agents>
		{#each crew.agents as agent, at (agent.id)}
			{@const capable = capabilitiesOf(agent.provider)}
			<li class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-3" data-workspace-agent={agent.name}>
				<div class="flex items-center gap-2">
					<AgentLogo provider={agent.provider} size={20} />
					<span class="min-w-0 flex-1"><TextField size="sm" ariaLabel="Name of {agent.name}" value={edits[`name:${agent.id}`] ?? agent.name} disabled={!canEdit} oninput={(value) => (edits[`name:${agent.id}`] = value)} onblur={() => commit(`name:${agent.id}`, (value) => value.trim() && value !== agent.name && void crew.updateAgent(agent.id, { name: value.trim() }))} /></span>
					<Toggle label="{agent.name} is on" checked={agent.enabled} disabled={!canEdit || crew.busy} onchange={(on) => void crew.updateAgent(agent.id, { enabled: on })} />
					{#if canEdit}
						<IconButton label="Move {agent.name} up" size={28} disabled={at === 0 || crew.busy} onclick={() => move(agent, -1)}><Icon name="chevron-up" size={14} /></IconButton>
						<IconButton label="Move {agent.name} down" size={28} disabled={at === crew.agents.length - 1 || crew.busy} onclick={() => move(agent, 1)}><Icon name="chevron-down" size={14} /></IconButton>
						<IconButton label="Remove {agent.name}" size={28} disabled={crew.busy} onclick={() => void crew.removeAgent(agent.id)}><Icon name="close" size={14} /></IconButton>
					{/if}
				</div>
				<div class="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
					<span data-agent-model><Select label="Model of {agent.name}" hideLabel full value={agent.model ?? ""} options={modelsOf(agent.provider)} disabled={!canEdit || crew.busy} onchange={(value) => void crew.updateAgent(agent.id, { model: value || null })} /></span>
					{#if capable.effort}<span data-agent-effort><Select label="Effort of {agent.name}" hideLabel full value={agent.effort ?? ""} options={effortsOf(agent.provider)} disabled={!canEdit || crew.busy} onchange={(value) => void crew.updateAgent(agent.id, { effort: value || null })} /></span>{/if}
				</div>
				<span data-agent-instructions><TextArea label="Spec of {agent.name}" rows={2} placeholder="How it works and what it is good at. Added to the prompt of every turn of this agent" value={edits[`instructions:${agent.id}`] ?? agent.instructions ?? ""} disabled={!canEdit} oninput={(value) => (edits[`instructions:${agent.id}`] = value)} onblur={() => commit(`instructions:${agent.id}`, (value) => value !== (agent.instructions ?? "") && void crew.updateAgent(agent.id, { instructions: value || null }))} /></span>
				<span data-agent-first-for><TextArea label="Give {agent.name} first" rows={2} placeholder="One task per line: 3D models, Windows builds. Not only these: the lead still picks by the task" value={edits[`firstFor:${agent.id}`] ?? agent.firstFor.join("\n")} disabled={!canEdit} oninput={(value) => (edits[`firstFor:${agent.id}`] = value)} onblur={() => commit(`firstFor:${agent.id}`, (value) => { const next = lines(value); if (next.join("\n") !== agent.firstFor.join("\n")) void crew.updateAgent(agent.id, { firstFor: next }); })} /></span>
				<div class="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
					<span data-agent-tags><TextField size="sm" label="Tags" placeholder="3d, windows, review" value={edits[`tags:${agent.id}`] ?? agent.tags.join(", ")} disabled={!canEdit} oninput={(value) => (edits[`tags:${agent.id}`] = value)} onblur={() => commit(`tags:${agent.id}`, (value) => { const next = tagList(value); if (next.join(",") !== agent.tags.join(",")) void crew.updateAgent(agent.id, { tags: next }); })} /></span>
					<span data-agent-computer><TextField size="sm" label="Runs on" placeholder="This workspace's computer" value={edits[`computer:${agent.id}`] ?? agent.computer ?? ""} disabled={!canEdit} oninput={(value) => (edits[`computer:${agent.id}`] = value)} onblur={() => commit(`computer:${agent.id}`, (value) => value.trim() !== (agent.computer ?? "") && void crew.updateAgent(agent.id, { computer: value.trim() || null }))} /></span>
				</div>
				<span data-agent-notes><TextArea label="Notes on {agent.name}" rows={1} placeholder="For people only, never sent to an agent" value={edits[`notes:${agent.id}`] ?? agent.notes ?? ""} disabled={!canEdit} oninput={(value) => (edits[`notes:${agent.id}`] = value)} onblur={() => commit(`notes:${agent.id}`, (value) => value !== (agent.notes ?? "") && void crew.updateAgent(agent.id, { notes: value || null }))} /></span>
				<SettingRow label="The lead" description="Hands work on to the others in a project. One per workspace."><span data-agent-lead><Toggle label="{agent.name} is the lead" checked={agent.lead} disabled={!canEdit || crew.busy} onchange={(on) => void crew.updateAgent(agent.id, { lead: on })} /></span></SettingRow>
				{#if !capable.noAccount}
					<div class="flex flex-col gap-1.5" data-agent-accounts={agent.provider}>
						<span class="text-small font-medium text-fg">Your accounts, tried in order</span>
						{#each accountsOf(agent.provider) as account (account.accountId)}
							<div class="flex flex-col gap-1 rounded-control bg-bg p-2" data-bound-account={account.label}>
								<div class="flex items-center gap-2">
									<span class="min-w-0 flex-1 truncate text-small text-fg">{account.label}{account.status === "expired" ? " (signed out)" : ""}</span>
									<IconButton label="Try {account.label} sooner" size={24} disabled={crew.busy} onclick={() => void crew.moveAccount(account.accountId, -1)}><Icon name="chevron-up" size={12} /></IconButton>
									<IconButton label="Try {account.label} later" size={24} disabled={crew.busy} onclick={() => void crew.moveAccount(account.accountId, 1)}><Icon name="chevron-down" size={12} /></IconButton>
									<IconButton label="Unbind {account.label}" size={24} disabled={crew.busy} onclick={() => void crew.unbind(account.accountId)}><Icon name="close" size={12} /></IconButton>
								</div>
								<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
									<span class="text-small text-fg-muted">Serves</span>
									{#each crew.rules as rule (rule.id)}
										<label class="inline-flex items-center gap-1.5 text-small text-fg" data-account-rule={rule.name}>
											<input type="checkbox" checked={account.allowedRules === null || account.allowedRules.includes(rule.id)} disabled={crew.busy} onchange={(event) => toggleRule(account, rule.id, event.currentTarget.checked)} />{rule.name}
										</label>
									{/each}
								</div>
							</div>
						{/each}
						{#if unbound(agent.provider).length}
							<span data-bind-account={agent.provider}><Select label="Bind one of your {agent.name} accounts" hideLabel full value="" placeholder="Bind one of your accounts" options={unbound(agent.provider)} disabled={crew.busy} onchange={(value) => value && void crew.bindOne(value)} /></span>
						{:else if accountsOf(agent.provider).length === 0}
							<a class="text-small text-fg-muted underline" href="/account#agents">Sign an account in under Account</a>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ul>
		{/snippet}
	</ViewState>
	{#if canEdit && providers.length}
		<div class="flex items-center gap-2" data-add-agent>
			<span class="min-w-0 flex-1"><Select label="Add an agent" hideLabel full value={adding} placeholder="Add an agent" options={providers} disabled={crew.busy} onchange={(value) => (adding = value)} /></span>
			<Button size="sm" disabled={!adding || crew.busy} onclick={() => { const name = providers.find((one) => one.value === adding)?.label ?? adding; void crew.addAgent(adding as WorkspaceAgent["provider"], name); adding = ""; }}>Add</Button>
		</div>
	{/if}
</SettingsSection>

{#if crew.settings}
	{@const settings = crew.settings}
	<SettingsSection layout="field" title="Working together" description="Delegation runs on a person's subscription, so it stops at these limits.">
		<div class="flex flex-col gap-3" data-crew-limits>
			<SettingRow label="Agents can message each other" description="And attach files. Everything they send stays in the chat."><Toggle label="Agents can message each other" checked={settings.agentsMayMessage} disabled={!canEdit || crew.busy} onchange={(on) => void crew.updateSettings({ agentsMayMessage: on })} /></SettingRow>
			<SettingRow label="Ask me before agents edit docs" description="Off: an agent changes a doc when you ask it to in the doc's chat or name the doc, with Undo. Edits to other docs always wait for Accept. A doc can choose for itself in its menu."><span data-setting-ask-doc-edits><Toggle label="Ask me before agents edit docs" checked={settings.askBeforeAgentDocEdits} disabled={!canEdit || crew.busy} onchange={(on) => void crew.updateSettings({ askBeforeAgentDocEdits: on })} /></span></SettingRow>
			<div class="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
				<span data-limit="turns"><TextField size="sm" label="Turn limit" value={edits.turns ?? String(settings.agentTurnLimit)} disabled={!canEdit} oninput={(value) => (edits.turns = value)} onblur={() => commit("turns", (value) => Number.isInteger(Number(value)) && void crew.updateSettings({ agentTurnLimit: Number(value) }))} /></span>
				<span data-limit="children"><TextField size="sm" label="Children at once" value={edits.children ?? String(settings.delegateMaxChildren)} disabled={!canEdit} oninput={(value) => (edits.children = value)} onblur={() => commit("children", (value) => Number.isInteger(Number(value)) && void crew.updateSettings({ delegateMaxChildren: Number(value) }))} /></span>
				<span data-limit="depth"><TextField size="sm" label="Levels deep" value={edits.depth ?? String(settings.delegateMaxDepth)} disabled={!canEdit} oninput={(value) => (edits.depth = value)} onblur={() => commit("depth", (value) => Number.isInteger(Number(value)) && void crew.updateSettings({ delegateMaxDepth: Number(value) }))} /></span>
			</div>
			<div class="flex flex-col gap-1" data-no-one-left>
				<span class="text-small font-medium text-fg">When a list has no one left</span>
				<Select label="When a list has no one left" hideLabel full value={settings.crewNoOneLeft} options={NO_ONE} disabled={!canEdit || crew.busy} onchange={(value) => void crew.updateSettings({ crewNoOneLeft: value as "ask" | "wait" })} />
			</div>
		</div>
	</SettingsSection>
{/if}

{#if form.pinnableAgents.length > 0}
	<SettingsSection layout="field" title="Your account here" description="Just for you: which of your own accounts runs here. A pinned account runs only in the workspaces it is pinned to.">
		<div class="flex flex-col gap-[8px]" data-workspace-accounts>
			{#each form.pinnableAgents as agent (agent.provider)}
				<div class="flex flex-col gap-[6px]">
					<span class="truncate text-small font-medium text-fg">{agent.name}</span>
					<Select label="Your {agent.name} account here" hideLabel full value={form.pinnedValue(agent.provider)} options={form.accountChoices(agent.provider)} disabled={form.pinning} onchange={(value) => void form.pinAccount(agent.provider, value)} />
				</div>
			{/each}
		</div>
	</SettingsSection>
{/if}
