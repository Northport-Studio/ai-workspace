<script lang="ts">
	/*
	 * Repositories: the ones this workspace has, each with a ⋯ (Change branch…, Open on GitHub, Remove from workspace…),
	 * and "Add a repository" for another of the organization's.
	 */
	import { untrack } from "svelte";
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, Select, SettingsSection, Spinner, Status, Tag } from "@yard/shared/ui";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
	import { cloneDetail, repoChoice } from "#lib/code/repo-choice.ts";
	import { WorkspaceRepositories, type WorkspaceRepo } from "./repositories.svelte.ts";

	interface Props {
		session: ProjectContext;
	}

	let { session }: Props = $props();

	const list = untrack(() => new WorkspaceRepositories(session.project!.id, session.project!.orgId));
	void list.load();
	$effect(() => list.watch());
	let picked = $state(""); // ui-state: the repository picked, before it is added
	const options = $derived(list.others.map((repo) => ({ value: repo.id, label: repo.fullName })));

	/** The repository whose ⋯ menu is open, and the button it hangs from. */
	let menu = $state.raw<{ id: string; anchor: HTMLElement } | null>(null); // ui-state: the row menu that is open
	const menuEntry = $derived(menu ? list.repos.find((entry) => entry.repo.id === menu!.id) : undefined);

	/**
	 * Closes the ⋯ menu and acts on its repository. The entry is read before the menu closes: `menuEntry` (and a
	 * `{@const}` of it) is derived from `menu`, so read afterwards it is already undefined.
	 */
	function fromMenu(act: (entry: WorkspaceRepo) => void) {
		const entry = menuEntry;
		menu = null;
		if (entry) act(entry);
	}
	const branchOptions = $derived((list.branching?.branches ?? []).map((branch) => ({ value: branch, label: branch })));

	async function changed(done: Promise<boolean>) {
		if (await done) void session.refresh();
	}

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
		<EmptyState size="page" data={{ "data-repositories-empty": "" }}>No repository yet. Add one below, and the computer clones it.</EmptyState>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0" data-repositories>
			{#each list.repos as entry (entry.repo.id)}
				{@const choice = repoChoice(entry)}
				{@const detail = cloneDetail(entry)}
				<li class="flex min-h-11 flex-col justify-center gap-1 border-b border-line py-2 last:border-b-0" data-repository={entry.repo.fullName}>
					<div class="flex min-w-0 items-center gap-3">
						<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{entry.repo.fullName}</span>
						<Tag>{entry.branch || entry.repo.defaultBranch}</Tag>
						{#if choice.note && choice.tone}<Status variant="plain" label={choice.note} tone={choice.tone} title={choice.reason ?? undefined} />{/if}
						{#if session.canEdit && detail.action}<span data-repository-retry={entry.repo.fullName}><Button variant="secondary" size="sm" loading={list.retrying === entry.repo.id} onclick={() => void list.retry(entry)}>{detail.action}</Button></span>{/if}
						<span class="flex" data-repository-menu={entry.repo.fullName}><IconButton label={`Actions for ${entry.repo.fullName}`} size={28} active={menu?.id === entry.repo.id} onclick={(event: MouseEvent) => (menu = menu?.id === entry.repo.id ? null : { id: entry.repo.id, anchor: event.currentTarget as HTMLElement })}><Icon name="ellipsis" size={16} /></IconButton></span>
					</div>
					{#if choice.reason && choice.tone !== "info"}
						<p class="m-0 text-(length:--text-sm)/(--lh) break-words text-(--text-2)" data-repository-reason>{choice.reason}</p>
					{/if}
					{#if detail.timing}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-repository-timing>{detail.timing}{#if detail.stuck}. It may be stuck: Restart clone starts it again.{/if}</p>
					{/if}
					{#if detail.lastError}
						<p class="m-0 text-(length:--text-sm)/(--lh) break-words text-danger-text" data-repository-last-error>The last attempt failed: {detail.lastError}</p>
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
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">Every connected repository is in this workspace already. Connect another from GitHub.</p>
		{:else}
			<div class="flex flex-wrap items-center gap-2" data-repositories-add>
				<div class="min-w-[240px] flex-1"><Select value={picked} {options} full hideLabel placeholder="Choose a repository" label="Repository" onchange={(value) => (picked = value)} /></div>
				<Button variant="primary" size="sm" disabled={!picked} loading={list.adding !== null} onclick={() => void add()}>Add</Button>
			</div>
		{/if}
	</SettingsSection>
{/if}

{#if menu && menuEntry}
	{@const entry = menuEntry}
	<Menu anchor={menu.anchor} placement="bottom-end" label={`Actions for ${entry.repo.fullName}`} onclose={() => (menu = null)} data={{ "data-repository-menu-open": entry.repo.fullName }}>
		{#if session.canEdit}
			<MenuItem onselect={() => fromMenu((picked) => void list.askBranch(picked))}>{#snippet leading()}<Icon name="git-branch" size={16} class="flex-none text-(--text-2)" />{/snippet}Change branch…</MenuItem>
		{/if}
		<MenuItem onselect={() => fromMenu((picked) => window.open(`https://github.com/${picked.repo.fullName}`, "_blank", "noopener"))}>{#snippet leading()}<Icon name="github" size={16} class="flex-none text-(--text-2)" />{/snippet}Open on GitHub</MenuItem>
		{#if session.canEdit}
			<MenuDivider />
			<span class="contents" data-repository-remove>
				<MenuItem tone="danger" onselect={() => fromMenu((picked) => (list.removing = { entry: picked, busy: false }))}>{#snippet leading()}<Icon name="trash-2" size={16} class="flex-none" />{/snippet}Remove from workspace…</MenuItem>
			</span>
		{/if}
	</Menu>
{/if}

{#if list.branching}
	{@const asked = list.branching}
	<Modal width={440} label="Change branch" onclose={() => !asked.busy && (list.branching = null)} data-dialog="repository-branch">
		<DialogHeader title="Change branch" description={`The branch ${asked.entry.repo.fullName} is read at in this workspace. New projects start from it.`} />
		<DialogBody>
			{#if asked.branches === null}
				<div class="flex justify-center py-[18px]"><Spinner size={14} /></div>
			{:else}
				<Select value={asked.picked} options={branchOptions} full label="Branch" onchange={(value) => list.branching && (list.branching = { ...list.branching, picked: value })} />
			{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" size="md" disabled={asked.busy} onclick={() => (list.branching = null)}>Cancel</Button>
			<Button variant="primary" size="md" loading={asked.busy} disabled={asked.branches === null || asked.picked === (asked.entry.branch || asked.entry.repo.defaultBranch)} onclick={() => void changed(list.confirmBranch())}>Change branch</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if list.removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${list.removing.entry.repo.fullName}?`}
		body="The workspace's copy goes; its blocks stay on the canvases. It can be added again later. Refused while a project works in it."
		confirmLabel="Remove"
		busy={list.removing.busy}
		onconfirm={() => void changed(list.confirmRemove())}
		oncancel={() => (list.removing = null)}
		data-dialog="repository-remove"
	/>
{/if}
