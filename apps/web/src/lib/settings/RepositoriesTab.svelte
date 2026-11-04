<script lang="ts">
	/* Repositories: the ones this workspace has, and "Add a repository" for another of the organization's. */
	import { untrack } from "svelte";
	import { Banner, Button, Select, SettingsSection, Spinner, Status, Tag, EmptyState } from "@yard/shared/ui";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { repoChoice } from "#lib/code/repo-choice.ts";
	import { WorkspaceRepositories } from "./repositories.svelte.ts";

	interface Props {
		session: WorkspaceSession;
	}

	let { session }: Props = $props();

	const list = untrack(() => new WorkspaceRepositories(session.workspace!.id, session.workspace!.orgId));
	void list.load();
	let picked = $state("");
	const options = $derived(list.others.map((repo) => ({ value: repo.id, label: repo.fullName })));

	async function add() {
		if (!picked) return;
		if (await list.add(picked)) {
			picked = "";
			void session.refresh();
		}
	}
</script>

<SettingsSection title="Repositories" description="What the agents of this workspace can read. A project gets its own branch of the ones it works on.">
	{#if list.error}<Banner tone="red">{list.error}</Banner>{/if}
	{#if list.loading}
		<div class="flex justify-center py-[18px]"><Spinner size={14} /></div>
	{:else if list.repos.length === 0}
		<EmptyState size="page" data={{ "data-repositories-empty": "" }}>No repository yet. Add one below, and the runner clones it.</EmptyState>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0" data-repositories>
			{#each list.repos as entry (entry.repo.id)}
				{@const choice = repoChoice(entry)}
				<li class="flex min-h-11 flex-col justify-center gap-1 border-b border-line py-2 last:border-b-0" data-repository={entry.repo.fullName}>
					<div class="flex min-w-0 items-center gap-3">
						<span class="min-w-0 flex-1 truncate font-mono text-small text-fg">{entry.repo.fullName}</span>
						<Tag>{entry.branch || entry.repo.defaultBranch}</Tag>
						{#if choice.note && choice.tone}<Status variant="plain" label={choice.note} tone={choice.tone} title={choice.reason ?? undefined} />{/if}
					</div>
					{#if choice.reason && choice.tone !== "info"}
						<p class="m-0 text-small break-words text-fg-muted" data-repository-reason>{choice.reason}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</SettingsSection>

{#if session.canEdit}
	<SettingsSection title="Add a repository" description="One of the repositories connected to this organization.">
		{#snippet aside()}<Button variant="secondary" size="sm" onclick={() => void openConnectRepos()}>Connect from GitHub…</Button>{/snippet}
		{#if !list.loading && options.length === 0}
			<p class="m-0 text-body text-fg-muted">Every connected repository is in this workspace already. Connect another from GitHub.</p>
		{:else}
			<div class="flex flex-wrap items-center gap-2" data-repositories-add>
				<div class="min-w-[240px] flex-1"><Select value={picked} {options} full hideLabel placeholder="Choose a repository" label="Repository" onchange={(value) => (picked = value)} /></div>
				<Button variant="primary" size="sm" disabled={!picked} loading={list.adding !== null} onclick={() => void add()}>Add</Button>
			</div>
		{/if}
	</SettingsSection>
{/if}
