<script lang="ts">
	/* What Create project will make (plan O5, the dialog's aside): the project and its parts, the repos, the grants, and what it leaves alone. Stateless. */
	import type { AgentAccount, ProjectTemplate, SecretNameView } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import type { Runner } from "#lib/state/runners.svelte.ts";
	import { laterRepos, PARTS, type Draft } from "./new-project.ts";

	interface Props {
		draft: Draft;
		orgName: string;
		template: ProjectTemplate | null;
		runners: Runner[];
		accounts: AgentAccount[];
		secrets: SecretNameView[];
		hue: number | null;
	}

	let { draft, orgName, template, runners, accounts, secrets, hue }: Props = $props();

	const name = $derived(draft.name.trim() || "Untitled");
	const repos = $derived(draft.repos.filter((r) => r.attached));
	const later = $derived(laterRepos(template));
	const machines = $derived(runners.filter((r) => r.id === draft.runnerId || draft.grants.machines.includes(r.id)).map((r) => r.name));
	const agents = $derived(accounts.filter((a) => draft.grants.agentAccounts.includes(a.id)).map((a) => a.label));
	const granted = $derived(secrets.filter((s) => draft.grants.secrets.includes(s.id)));
	const untouched = $derived(secrets.length - granted.length);
</script>

<div class="p-plan" data-new-project-summary>
	<div class="p-plan-head">Will be created</div>
	<div class="p-plan-row">
		<Icon name="plus" class="p-i add" /><span>Project <b>{name}</b> {#if draft.key}<span class="p-proj"><span class={["p-pdot", hue === null ? "all" : `p-hue${hue}`]}></span>{draft.key}</span>{/if} in {orgName}</span>
	</div>
	{#each draft.parts as part (part)}
		<div class="p-plan-row"><Icon name={PARTS[part].icon} class="p-i add" /><span>{PARTS[part].makes}</span></div>
	{/each}
	{#if template && template.items.length}
		<div class="p-plan-row"><Icon name="circle-dot" class="p-i add" /><span>{template.items.length} starting {template.items.length === 1 ? "item" : "items"} from {template.name}</span></div>
	{/if}
	{#if template && template.automations.length}
		<div class="p-plan-row"><Icon name="workflow" class="p-i add" /><span>{template.automations.map((a) => a.name).join(", ")}</span></div>
	{/if}

	<div class="p-plan-head">Repos · {repos.length} attached</div>
	{#each repos as r (r.repoId)}
		<div class="p-plan-row"><Icon name="git-branch" class="p-i add" /><span>Worktree of <span class="p-mono">{r.name}</span> on <span class="p-mono">{r.branch.trim() || r.defaultBranch}</span></span></div>
	{:else}
		<div class="p-plan-row"><Icon name="info" class="p-i" /><span class="p-c2">No repos; attach one later from the project's settings.</span></div>
	{/each}
	{#each later as r, i (i)}
		<div class="p-plan-row"><Icon name="info" class="p-i" /><span class="p-c2">{r.kind === "new" ? "New repo" : "Fork"} <span class="p-mono">{r.name ?? ""}</span> waits for the project's settings</span></div>
	{/each}

	<div class="p-plan-head">Gets access to</div>
	<div class="p-plan-row"><Icon name="server" class="p-i grant" /><span>{machines.length ? machines.join(", ") : "No machine yet"}</span></div>
	<div class="p-plan-row"><Icon name="bot" class="p-i grant" /><span>{agents.length ? agents.join(", ") : "No agents"}</span></div>
	<div class="p-plan-row">
		<Icon name="key-round" class="p-i grant" />
		<span>{#if granted.length}{#each granted as s, i (s.id)}{i ? ", " : ""}<span class="p-mono">{s.name}</span>{/each} as env vars{:else}No secrets{/if}</span>
	</div>

	<div class="p-plan-head">Not touched</div>
	<div class="p-plan-row"><Icon name="info" class="p-i" /><span class="p-c2">Other projects{untouched ? `, ${untouched} other ${untouched === 1 ? "secret" : "secrets"}` : ""}. Inbox and Chat stay shared across the org.</span></div>
</div>
