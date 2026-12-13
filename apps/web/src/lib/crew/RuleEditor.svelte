<script lang="ts">
	/*
	 * A rule edited in place of its card: for this project or the workspace, its name, what it is for (the
	 * instructions the agents read), its agents in order with how they pick, and, for the workspace, the model its agents
	 * run and the kind of work it is for. Save hands the whole rule back.
	 */
	import { Button, RuleCard, Segmented, Select, TextArea, TextField, type RuleCardAgent, type RuleCardMode } from "@yard/shared/ui";
	import type { RuleScope } from "./crew.svelte.ts";

	export interface RuleDraft {
		name: string;
		instructions: string;
		agentIds: string[];
		mode: RuleCardMode;
		/** The model its agents run (for the CLI it belongs to); "" for none. Workspace only. */
		model: string;
		/** The kind of work it is for; "" for none. Workspace only. */
		skill: string;
	}

	interface Props {
		rule: RuleDraft;
		/** Every agent of the workspace that is on: those on the rule are drawn from here, in the rule's order. */
		available: RuleCardAgent[];
		/** The workspace's kinds of work, as Settings → Agents lists them. */
		kinds?: { key: string; label: string }[];
		/** In a project, whether it changes for the project or the workspace; null in the workspace's own settings. */
		scope: RuleScope | null;
		/** The workspace cannot be chosen (the person may not change the workspace's rules): why. */
		workspaceRefusal?: string | null;
		/** Rename: the name field takes the focus. */
		focusName?: boolean;
		busy?: boolean;
		onsave: (rule: RuleDraft, scope: RuleScope) => void;
		oncancel: () => void;
	}

	let { rule, available, kinds = [], scope, workspaceRefusal = null, focusName = false, busy = false, onsave, oncancel }: Props = $props();

	// The draft starts from the rule and is the editor's own until Save.
	// svelte-ignore state_referenced_locally
	let draft = $state<RuleDraft>({ ...rule, agentIds: [...rule.agentIds] }); // ui-state: the rule being edited, the editor's own until Save
	// svelte-ignore state_referenced_locally
	let where = $state<RuleScope>(scope ?? "workspace"); // ui-state: where the edited rule goes, picked in the editor until Save
	const agents = $derived(draft.agentIds.flatMap((id) => available.filter((agent) => agent.id === id)));
	const refusal = $derived(!draft.name.trim() ? "Name the rule." : !draft.agentIds.length ? "Put at least one agent on it." : where === "workspace" && workspaceRefusal ? workspaceRefusal : null);
	const skills = $derived([{ value: "", label: "Any kind of work" }, ...kinds.map((one) => ({ value: one.key, label: one.label }))]);
	const SCOPES = [
		{ value: "project", label: "This project" },
		{ value: "workspace", label: "The workspace" },
	];
</script>

<form class="flex min-w-0 flex-col gap-3" data-rule-editor onsubmit={(event) => (event.preventDefault(), !refusal && onsave({ ...draft, name: draft.name.trim(), instructions: draft.instructions.trim(), model: draft.model.trim() }, where))}>
	<div class="flex min-w-0 flex-wrap items-center gap-2">
		<h3 class="m-0 min-w-0 flex-1 text-small font-semibold text-fg">Edit rule</h3>
		{#if scope}
			<span class="text-small text-fg-muted" id="rule-scope-label">Change it for</span>
			<Segmented role="radio" size="sm" label="Change it for" items={SCOPES} value={where} onchange={(value) => (where = value as RuleScope)} data-rule-scope={where} />
		{/if}
	</div>
	{#if scope && where === "workspace"}<p class="m-0 text-small text-fg-muted" data-rule-scope-note>{workspaceRefusal ?? "Every project that has not changed this rule gets the change."}</p>{/if}
	<TextField label="Name" size="sm" value={draft.name} autofocus={focusName} data={{ "data-rule-name": "" }} oninput={(value) => (draft.name = value)} />
	<div class="flex min-w-0 flex-col gap-1">
		<TextArea label="What it is for" rows={2} autosize maxRows={8} value={draft.instructions} data={{ "data-rule-instructions": "" }} oninput={(value) => (draft.instructions = value)} />
		<p class="m-0 text-small text-fg-muted">The agents read this to know when the rule applies.</p>
	</div>
	<div class="flex min-w-0 flex-col gap-1">
		<span class="text-small font-medium text-fg">Agents, in order</span>
		<RuleCard bare name={draft.name || "The rule"} {agents} {available} mode={draft.mode} disabled={busy} onorder={(ids) => (draft.agentIds = ids)} onmode={(mode) => (draft.mode = mode)} />
	</div>
	{#if where === "workspace"}
		<div class="grid grid-cols-2 gap-2 max-sm:grid-cols-1" data-rule-model-skill>
			<TextField label="Model" size="sm" placeholder="By skill, else each agent's own" value={draft.model} data={{ "data-rule-model": "" }} oninput={(value) => (draft.model = value)} />
			<span data-rule-skill><Select label="Kind of work" full size="sm" value={draft.skill} options={skills} onchange={(value) => (draft.skill = value)} /></span>
		</div>
	{/if}
	<div class="flex flex-wrap items-center justify-end gap-2">
		{#if refusal}<span class="min-w-0 flex-1 text-small text-fg-muted" data-rule-refusal>{refusal}</span>{/if}
		<Button variant="ghost" size="sm" onclick={oncancel}>Cancel</Button>
		<span data-rule-save><Button type="submit" size="sm" loading={busy} disabled={!!refusal || busy}>Save</Button></span>
	</div>
</form>
