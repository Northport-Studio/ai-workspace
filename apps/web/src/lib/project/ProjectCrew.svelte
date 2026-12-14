<script lang="ts">
	/*
	 * A project's Crew tab: the workspace's rules as draggable lists, what this project changed with Reset, what happens
	 * when a list has nobody left, and who is running now with Steer and Pause. Each rule's ⋯ menu renames, edits,
	 * duplicates or deletes it, for this project or the workspace.
	 */
	import { AgentLogo, Button, Icon, RuleCard, Select, Toggle, ViewState, type RuleCardAction } from "@yard/shared/ui";
	import type { CrewRule, CrewState, RuleScope } from "#lib/crew/crew.svelte.ts";
	import RuleDeleteDialog from "#lib/crew/RuleDeleteDialog.svelte";
	import RuleEditor, { type RuleDraft } from "#lib/crew/RuleEditor.svelte";

	interface Props {
		crew: CrewState;
		canEdit: boolean;
		/** May change the workspace's own rules (an owner): otherwise only this project's. */
		canOwn?: boolean;
		/** Edit for the workspace: the settings' Agents tab. */
		onedit: () => void;
		/** Steer: the thread opens, its composer ready. */
		onsteer: (chatId: string) => void;
		onretry: () => void;
	}

	let { crew, canEdit, canOwn = false, onedit, onsteer, onretry }: Props = $props();

	/** The rule edited in place, and whether it opened for a rename (the name takes the focus). */
	let editing = $state<{ id: string; rename: boolean } | null>(null); // ui-state: the rule being edited in place
	let deleting = $state<CrewRule | null>(null); // ui-state: the delete confirmation is open for this rule
	const workspaceRefusal = $derived(canOwn ? null : "Only the workspace's owners change its rules.");
	const DEFAULT_REASON = "The default rule takes the work no other rule does.";
	function actionsOf(rule: CrewRule): RuleCardAction[] {
		return [
			{ id: "rename", label: "Rename", onselect: () => (editing = { id: rule.id, rename: true }) },
			{ id: "edit", label: "Edit rule", onselect: () => (editing = { id: rule.id, rename: false }) },
			...(canOwn ? [{ id: "duplicate", label: "Duplicate", onselect: () => void duplicate(rule.id) }] : []),
			{ id: "delete", label: "Delete rule…", tone: "danger" as const, onselect: () => (deleting = rule), ...(rule.isDefault ? { disabledReason: DEFAULT_REASON } : {}) },
		];
	}
	async function duplicate(id: string) {
		const copy = await crew.duplicateRule(id);
		if (copy) editing = { id: copy.id, rename: true };
	}
	async function save(rule: CrewRule, draft: RuleDraft, scope: RuleScope) {
		// A rule's model and skill are the workspace's: a project's change does not hold them.
		const patch = { name: draft.name, instructions: draft.instructions || null, agentIds: draft.agentIds, mode: draft.mode, ...(scope === "workspace" ? { model: draft.model || null, skill: draft.skill || null } : {}) };
		if (await crew.updateRule(rule.id, patch, scope)) editing = null;
	}
	async function remove(scope: RuleScope) {
		const rule = deleting;
		if (!rule) return;
		if (await crew.removeRule(rule.id, scope)) deleting = null;
	}

	const viewState = $derived(crew.error ? "error" : !crew.loaded ? "loading" : crew.rules.length === 0 ? "empty" : "ready");
	const available = $derived(crew.agents.filter((agent) => agent.enabled).map((agent) => ({ id: agent.id, provider: agent.provider, label: agent.model ? `${agent.name}, ${agent.model}` : agent.name })));
	const NO_ONE = [
		{ value: "ask", label: "Ask me" },
		{ value: "wait", label: "Wait for the reset" },
	];
	let adding = $state(false); // ui-state: the new-rule form is open
	let newName = $state(""); // ui-state: the new rule's draft
	let newAgent = $state<string | null>(null); // ui-state: the new rule's draft
	const agentForNew = $derived(available.some((agent) => agent.id === newAgent) ? newAgent : (available[0]?.id ?? null));
	/** Why Add cannot be pressed, in words; null when it can. */
	const addRefusal = $derived(!available.length ? "No agent is on in this workspace: turn one on under Edit for the workspace." : !newName.trim() ? "Name the rule to add it." : null);
	async function addRule() {
		if (addRefusal || !agentForNew) return;
		if (await crew.addRule(newName.trim(), [agentForNew])) {
			newName = "";
			newAgent = null;
			adding = false;
		}
	}
	const agentOf = (id: string | null | undefined) => crew.agents.find((agent) => agent.id === id);
</script>

<div class="flex min-w-0 flex-col gap-3 p-5 max-sm:p-4" data-project-crew>
	<ViewState {viewState} size="sm" errorText={crew.error ?? undefined} {onretry} emptyTitle="No rules yet" emptyText="The workspace's settings say which agents do what.">
		{#snippet children()}
			<header class="flex min-w-0 flex-wrap items-center gap-2">
				<div class="min-w-0 flex-1">
					<h2 class="m-0 text-body font-bold text-fg">Rules from the workspace</h2>
					<p class="m-0 text-small text-fg-muted" data-crew-changed-count>{crew.changedCount ? `${crew.changedCount} changed for this project` : "As the workspace has them"}</p>
				</div>
				{#if crew.changedCount > 0 && canEdit}<Button variant="ghost" size="sm" disabled={crew.busy} onclick={() => void crew.reset()}><span data-crew-reset>Reset to the workspace</span></Button>{/if}
				{#if canEdit}<Button size="sm" onclick={onedit}><span data-crew-edit-workspace>Edit for the workspace</span></Button>{/if}
			</header>
			<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface" data-crew-rules>
				{#each crew.shown as rule (rule.id)}
					<RuleCard
						menu={canEdit && !editing ? actionsOf(rule) : []}
						editing={editing?.id === rule.id}
						name={rule.name}
						instructions={rule.instructions}
						agents={crew.agentsOf(rule).map((agent) => ({ id: agent.id, provider: agent.provider, label: agent.label }))}
						{available}
						mode={rule.mode}
						tag={rule.changed ? "Changed for this project" : rule.isDefault ? "Default" : "Workspace"}
						changed={!!rule.changed}
						disabled={!canEdit || crew.busy}
						onorder={canEdit ? (agentIds) => void crew.updateRule(rule.id, { agentIds }) : undefined}
						onmode={canEdit ? (mode) => void crew.updateRule(rule.id, { mode }) : undefined}
					>
						{#snippet editor()}
							<RuleEditor rule={{ name: rule.name, instructions: rule.instructions ?? "", agentIds: rule.agentIds, mode: rule.mode, model: rule.model ?? "", skill: rule.skill ?? "" }} {available} kinds={crew.kinds} scope="project" {workspaceRefusal} focusName={editing?.rename} busy={crew.busy} onsave={(draft, scope) => void save(rule, draft, scope)} oncancel={() => (editing = null)} />
						{/snippet}
						{#snippet actions()}
							{#if rule.changed && canEdit}<button type="button" class="h-7 flex-none rounded-control border-none bg-transparent px-2 text-small font-medium text-fg-muted hover:bg-surface-hover hover:text-fg" data-rule-reset onclick={() => void crew.reset(rule.id)}>Reset</button>{/if}
						{/snippet}
					</RuleCard>
				{/each}
			</div>
			{#if canEdit}
				{#if adding}
					<form class="flex flex-col gap-1" onsubmit={(event) => (event.preventDefault(), void addRule())} data-crew-add-form>
						<div class="flex flex-wrap items-end gap-2">
							<input class="h-9 min-w-[160px] flex-1 rounded-control border border-line-strong bg-surface px-2.5 text-body text-fg" placeholder="Writing and changing code" aria-label="The rule's name" bind:value={newName} data-crew-new-rule />
							<span class="flex w-[200px] max-w-full" data-crew-new-agent><Select size="sm" label="Its first agent" full value={agentForNew ?? ""} placeholder="No agent" options={available.map((agent) => ({ value: agent.id, label: agent.label }))} onchange={(value) => (newAgent = value)} /></span>
							<span data-crew-add-submit><Button type="submit" size="sm" disabled={!!addRefusal || crew.busy}>Add</Button></span>
							<Button size="sm" variant="ghost" onclick={() => (adding = false)}>Cancel</Button>
						</div>
						{#if addRefusal}<p class="m-0 text-small text-fg-muted" data-crew-add-reason>{addRefusal}</p>{/if}
					</form>
				{:else}
					<div class="flex flex-wrap items-center gap-2">
						<Button size="sm" onclick={() => (adding = true)}><Icon name="plus" size={14} /><span data-crew-add-rule>Add a rule</span></Button>
						<span class="min-w-0 text-small text-fg-muted">In your words and your order. The first that is free and within its limit does it.</span>
					</div>
				{/if}
			{/if}
			{#if crew.settings}
				{@const settings = crew.settings}
				<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface" data-crew-settings>
					<div class="flex items-center gap-2 px-3 py-2">
						<Icon name="info" size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 text-small text-fg">When a list has no one left</span>
						<span class="w-[172px] flex-none"><Select label="When a list has no one left" hideLabel full value={settings.crewNoOneLeft} options={NO_ONE} disabled={!canEdit || crew.busy} onchange={(value) => void crew.updateSettings({ crewNoOneLeft: value as "ask" | "wait" })} /></span>
					</div>
					<div class="flex items-center gap-2 px-3 py-2">
						<span class="min-w-0 flex-1 text-small text-fg">Agents can message each other and attach files</span>
						<Toggle label="Agents can message each other and attach files" checked={settings.agentsMayMessage} disabled={!canEdit || crew.busy} onchange={(on) => void crew.updateSettings({ agentsMayMessage: on })} />
					</div>
				</div>
			{/if}
			{#if crew.running.length}
				<h3 class="m-0 text-body font-bold text-fg">Running now</h3>
				<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0" data-crew-running>
					{#each crew.running as child (child.id)}
						{@const agent = agentOf((child as { workspaceAgentId?: string | null }).workspaceAgentId)}
						<li class="flex items-center gap-2 px-3 py-2" data-crew-running-row={child.id}>
							{#if agent}<AgentLogo provider={agent.provider} size={18} />{/if}
							<span class="min-w-0 flex-1 truncate text-small text-fg">{agent ? `${agent.name} on ` : ""}{child.title ?? "A thread"}</span>
							<Button size="sm" onclick={() => onsteer(child.id)}>Steer</Button>
							<Button size="sm" onclick={() => void crew.pause(child.id)}>Pause</Button>
						</li>
					{/each}
				</ul>
			{/if}
		{/snippet}
	</ViewState>
</div>

{#if deleting}
	<RuleDeleteDialog name={deleting.name} {workspaceRefusal} busy={crew.busy} onconfirm={(scope) => void remove(scope)} oncancel={() => (deleting = null)} />
{/if}
