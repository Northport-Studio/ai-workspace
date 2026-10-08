<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, CardRow, ConfirmDialog, EmptyState, PageHeader, SidebarSectionLabel, Spinner, WorkspaceCard } from "@yard/shared/ui";
	import { BucketsState, PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { RunnersState } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { handOver, type WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const org = getOrgState();
	const base = $derived(`/${page.params.org ?? ""}`);
	const list = new WorkspacesState(() => org.org?.id);
	const runners = new RunnersState(() => org.org?.id);
	const buckets = new BucketsState(() => (org.org ? { kind: "org", orgId: org.org.id } : null));

	let newOpen = $state(false);
	let creating = $state(false);
	let createError = $state<string | null>(null);
	let showArchived = $state(false);
	let deleting = $state<WorkspaceDto | null>(null);
	let deleteBusy = $state(false);

	const recover = new RecoverFlow(
		() => org.org?.id,
		(recovered) => {
			list.recovered(recovered);
			toasts.show(`Recovering ${recovered.name}${recovered.runner ? ` on ${recovered.runner.name}` : ""}…`);
		},
	);
	$effect(() => () => recover.dispose());

	$effect(() => {
		if (!org.org?.id) return;
		return list.watch();
	});

	// Runner state only matters while the dialog is open.
	$effect(() => {
		if (!newOpen || !org.org?.id) return;
		return runners.watch();
	});

	$effect(() => {
		if (showArchived && org.org?.id) void list.loadArchived();
	});

	function openNew() {
		createError = null;
		newOpen = true;
		void buckets.load();
	}

	async function create(name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null) {
		creating = true;
		createError = null;
		try {
			const created = await list.create(name, runnerId, useGpu, storageBucketId);
			newOpen = false;
			handOver(page.params.org ?? "", created);
			// The workspace page shows the setup progress and opens the canvas when it is done.
			await goto(`${base}/w/${created.slug}`);
		} catch (err) {
			createError = errorText(err);
		} finally {
			creating = false;
		}
	}

	async function confirmDelete() {
		if (!deleting) return;
		deleteBusy = true;
		const ok = await list.remove(deleting.id);
		deleteBusy = false;
		if (ok) {
			toasts.show(`Deleted ${deleting.name}`);
			deleting = null;
		} else {
			toasts.show(list.error ?? "Could not delete the workspace", "error");
		}
	}

	/** The card's last line: what is happening to the workspace, or when it last changed. */
	function updatedText(w: WorkspaceDto): string {
		if (w.status === "provisioning") return `Setting up on ${w.runner?.name ?? "its runner"}…`;
		if (w.status === "error") return `Setup failed${w.error ? `: ${w.error}` : ""}`;
		return `Edited ${relativeTime(w.updatedAt)}`;
	}
</script>

<svelte:head><title>Workspaces · {org.org?.name ?? "Yard"}</title></svelte:head>

<div class="contents" data-page="workspaces">
	<PageHeader title="Workspaces" description="One per product or team. The canvas persists like a design file; projects come and go for each task.">
		{#snippet action()}
			<Button variant="primary" onclick={openNew}>+ New workspace</Button>
		{/snippet}
	</PageHeader>

	{#if list.error && !list.workspaces.length}
		<Banner tone="red">
			{list.error}
			{#snippet action()}<Button variant="secondary" size="sm" onclick={() => list.load()}>Try again</Button>{/snippet}
		</Banner>
	{:else if !list.loaded}
		<div class="flex justify-center py-[40px]"><Spinner size={18} /></div>
	{:else if list.workspaces.length === 0}
		<EmptyState size="page">
			No workspaces yet. Create one for your first project; it needs a runner that is online.
			{#snippet action()}
				<span class="flex flex-wrap gap-x-[16px] gap-y-[4px] text-small">
					<button type="button" class="border-none bg-transparent p-0 text-accent-text hover:text-accent-hover" onclick={openNew}>+ New workspace</button>
					<a href="{base}/runners" class="hover:text-accent-hover">Go to Runners →</a>
				</span>
			{/snippet}
		</EmptyState>
	{:else}
		<div class="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-[14px]" data-workspace-grid>
			{#each list.workspaces as w (w.id)}
				<div class="contents" data-workspace={w.slug} data-status={w.status}>
					<WorkspaceCard
						href="{base}/w/{w.slug}"
						title={w.name}
						runner={w.runner?.name ?? "no runner"}
						runnerOnline={w.runner?.online ?? false}
						runnerLoad={w.runner?.load ?? null}
						blocks={w.blockCount}
						repos={w.repoCount}
						containers={w.containerCount}
						agentWorking={w.agentWorking}
						updated={updatedText(w)}
						state={w.status === "provisioning" || w.status === "error" ? w.status : "ready"}
						logo={w.logo}
						seed={w.id}
					/>
				</div>
			{/each}
		</div>
	{/if}

	{#if list.loaded}
		<div class="flex flex-col gap-[10px]">
			<SidebarSectionLabel label={list.archivedLoaded ? `Archived · ${list.archived.length}` : "Archived"} expanded={showArchived} ontoggle={() => (showArchived = !showArchived)} />
			{#if showArchived}
				{#if !list.archivedLoaded}
					<div class="flex py-[8px]"><Spinner size={14} /></div>
				{:else if list.archived.length === 0}
					<p class="m-0 text-small text-fg-muted">No archived workspaces.</p>
				{:else}
					<ul class="m-0 flex list-none flex-col gap-[8px] p-0" data-archived-list>
						{#each list.archived as w (w.id)}
							<li data-archived={w.slug}>
								<CardRow title={w.name} description={`Archived ${relativeTime(w.archivedAt ?? w.updatedAt)} · ${w.storageConnected && w.lastSyncedAt ? "a read-only copy is kept for the retention period" : "files are kept for the retention period"}`}>
									{#snippet trailing()}
										<Button variant="secondary" size="sm" href="{base}/w/{w.slug}" title="Open it read-only, from its stored copy">View</Button>
										{#if w.role === "owner"}
											<Button variant="secondary" size="sm" loading={recover.busyId === w.id} disabled={recover.busyId !== null} onclick={() => recover.start(w)}>Recover</Button>
											<Button variant="danger" size="sm" onclick={() => (deleting = w)}>Delete</Button>
										{/if}
									{/snippet}
								</CardRow>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</div>
	{/if}
</div>

{#if newOpen}
	<NewWorkspaceDialog runners={runners.runners} loaded={runners.loaded} runnersHref="{base}/runners" buckets={buckets.choices.map((b) => ({ ...b, provider: PROVIDER_LABEL[b.provider] }))} busy={creating} error={createError} oncreate={create} onclose={() => (newOpen = false)} />
{/if}

{#if recover.target}
	<RecoverDialog
		workspaceName={recover.target.name}
		previousRunnerId={recover.target.runner?.id ?? null}
		runners={recover.runners.runners}
		loaded={recover.runners.loaded}
		runnersHref="{base}/runners"
		busy={recover.busyId !== null}
		error={recover.error}
		onrecover={(runnerId) => recover.target && recover.recover(recover.target, runnerId)}
		onclose={() => recover.close()}
	/>
{/if}

{#if deleting}
	<ConfirmDialog
		title={`Delete "${deleting.name}"?`}
		body="The workspace, its history and its chats are removed from Yard for good. This cannot be undone."
		confirmLabel="Delete workspace"
		tone="danger"
		busy={deleteBusy}
		onconfirm={confirmDelete}
		oncancel={() => (deleting = null)}
	/>
{/if}
