<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, ResourceRow, ConfirmDialog, Icon, PageHeader, Spinner, Status, type StatusTone } from "@yard/shared/ui";
	import { BucketsState, PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { RunnersState } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { handOver, type WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";
	import { getOrgNav } from "#lib/workspace/nav.svelte.ts";
	import { projectGroup, projectStatus } from "#lib/workspace/project-groups.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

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

	// The top bar reads every workspace's open projects; "Needs you" and the counts come from there.
	const nav = getOrgNav();
	const needsYou = $derived(nav?.needsYou ?? []);
	let filter = $state("");
	const shown = $derived(list.workspaces.filter((w) => !filter.trim() || `${w.name} ${w.slug} ${w.runner?.name ?? ""}`.toLowerCase().includes(filter.trim().toLowerCase())));
	const onlineRunners = $derived(nav ? nav.runners.runners.filter((r) => r.online).length : 0);
	const hostingCount = $derived(nav ? nav.runners.runners.filter((r) => r.hosting.enabled && !r.hosting.edge).length : 0);

	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

	/** Its projects, written out: "3 projects, 1 needs input". */
	function projectsText(w: WorkspaceDto): string {
		if (w.containerCount === 0) return "No projects";
		const needs = nav?.needsYouIn(w.id) ?? 0;
		return `${plural(w.containerCount, "project")}${needs ? `, ${needs} ${needs === 1 ? "needs" : "need"} input` : ""}`;
	}

	/** One status per workspace: what is happening to it, or what it waits for. */
	function statusOf(w: WorkspaceDto): { label: string; tone: StatusTone; title?: string } {
		if (w.status === "provisioning") return { label: "Setting up", tone: "info", title: `Setting up on ${w.runner?.name ?? "its runner"}` };
		if (w.status === "error") return { label: "Setup failed", tone: "danger", title: w.error ?? undefined };
		if (nav?.needsYouIn(w.id)) return { label: "Needs input", tone: "warn" };
		if (w.agentWorking) return { label: "Working", tone: "info" };
		if (!w.runner?.online) return { label: "Runner offline", tone: "neutral" };
		// Its runner's machine, or its own CPU and memory, near a limit: still usable, but slow.
		if (w.runner.load && w.runner.load !== "normal") return { label: "Busy", tone: "warn", title: "Under high load" };
		return { label: "Idle", tone: "neutral" };
	}

	function rowStatus(row: (typeof needsYou)[number]) {
		const group = projectGroup(row.project);
		return group === "review" ? { label: "Ready for review", tone: "info" as const } : projectStatus(row.project);
	}
</script>

<svelte:head><title>Workspaces, {org.org?.name ?? "Yard"}</title></svelte:head>

<div class="mx-auto flex w-full max-w-[1100px] flex-col gap-10" data-page="workspaces">
	<PageHeader title="Workspaces" description={list.loaded ? `${plural(list.workspaces.length, "workspace")} in ${org.org?.name ?? "this organisation"}.` : `The workspaces of ${org.org?.name ?? "this organisation"}.`}>
		{#snippet action()}
			<Button variant="primary" size="lg" onclick={openNew}><Icon name="plus" size={18} />Create workspace</Button>
		{/snippet}
	</PageHeader>

	<div class="grid grid-cols-1 items-start gap-10 xl:grid-cols-[minmax(0,1fr)_320px]">
		<div class="flex min-w-0 flex-col gap-10">
			<section class="flex flex-col gap-3" aria-labelledby="all-workspaces">
				<div class="flex flex-wrap items-end justify-between gap-3">
					<h2 id="all-workspaces" class="m-0 text-h3 font-bold">All workspaces</h2>
					{#if list.workspaces.length > 4}
						<label data-field="box" class="flex h-10 w-[260px] max-w-full items-center gap-2 rounded-control border border-gray-9 bg-surface px-3">
							<Icon name="search" size={16} class="text-fg-muted" />
							<span class="sr-only">Filter workspaces</span>
							<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none! placeholder:text-fg-muted" placeholder="Filter workspaces" bind:value={filter} />
						</label>
					{/if}
				</div>
				{#if list.error && !list.workspaces.length}
					<Banner tone="red">
						{list.error}
						{#snippet action()}<Button variant="secondary" size="sm" onclick={() => list.load()}>Try again</Button>{/snippet}
					</Banner>
				{:else if !list.loaded}
					<div class="flex justify-center py-10"><Spinner size={20} /></div>
				{:else if list.workspaces.length === 0}
					<div class="flex flex-col items-start gap-4 rounded-panel border border-line p-6" data-workspaces-empty>
						<p class="m-0 max-w-[60ch] text-body">
							A workspace is a shared board for one product or team: its notes, files and repositories. Projects start from it, and a coding agent builds each one in its own container on a runner.
						</p>
						{#if (nav?.runners.loaded ?? false) && onlineRunners === 0}
							<Button variant="primary" size="lg" href="{base}/runners">Connect a runner</Button>
						{:else}
							<Button variant="primary" size="lg" onclick={openNew}>Create workspace</Button>
						{/if}
					</div>
				{:else if viewport.phone}
					<!-- A phone: one card per workspace, the name and its repositories, then the runner and the status. -->
					<ul class="m-0 flex list-none flex-col overflow-hidden rounded-panel border border-line p-0" data-workspace-grid="cards">
						{#each shown as w (w.id)}
							{@const status = statusOf(w)}
							<li class="border-t border-line first:border-t-0" data-workspace={w.slug} data-status={w.status}>
								<a href="{base}/w/{w.slug}" class="flex min-w-0 flex-col gap-1 px-4 py-3 text-fg no-underline hover:bg-bg-subtle">
									<span class="flex min-w-0 items-baseline gap-2">
										<span class="min-w-0 truncate text-body font-bold">{w.name}</span>
										<span class="ml-auto flex-none text-small text-fg-muted">{w.repoCount ? plural(w.repoCount, "repository", "repositories") : "No repositories"}</span>
									</span>
									<span class="flex min-w-0 items-center gap-2 text-small text-fg-muted">
										<Icon name="server" size={16} class="flex-none" /><span class="min-w-0 truncate font-mono">{w.runner?.name ?? "None"}</span>
										<span class="ml-auto flex-none"><Status label={status.label} tone={status.tone} title={status.title} /></span>
									</span>
								</a>
							</li>
						{:else}
							<li class="px-4 py-4 text-small text-fg-muted">No workspace matches "{filter}".</li>
						{/each}
					</ul>
				{:else}
					<div class="overflow-x-auto rounded-panel border border-line">
						<table class="w-full min-w-[640px] border-collapse text-left text-small" data-workspace-grid>
							<thead class="bg-bg-subtle text-fg-muted">
								<tr>
									<th scope="col" class="h-11 px-4 font-medium">Name</th>
									<th scope="col" class="h-11 px-4 font-medium">Runner</th>
									<th scope="col" class="h-11 px-4 font-medium">Projects</th>
									<th scope="col" class="h-11 px-4 font-medium">Status</th>
									<th scope="col" class="h-11 px-4 font-medium">Last edited</th>
								</tr>
							</thead>
							<tbody>
								{#each shown as w (w.id)}
									{@const status = statusOf(w)}
									<tr class="border-t border-line hover:bg-bg-subtle" data-workspace={w.slug} data-status={w.status}>
										<td class="px-4 py-2.5">
											<a href="{base}/w/{w.slug}" class="text-body font-bold text-fg no-underline hover:underline">{w.name}</a>
											<div class="text-small text-fg-muted">{w.repoCount ? plural(w.repoCount, "repository", "repositories") : "No repositories"}</div>
										</td>
										<td class="px-4 py-2.5"><span class="font-mono">{w.runner?.name ?? "None"}</span></td>
										<td class="px-4 py-2.5">{projectsText(w)}</td>
										<td class="px-4 py-2.5"><Status label={status.label} tone={status.tone} title={status.title} /></td>
										<td class="whitespace-nowrap px-4 py-2.5 text-fg-muted">{relativeTime(w.updatedAt)}</td>
									</tr>
								{:else}
									<tr><td colspan="5" class="px-4 py-4 text-fg-muted">No workspace matches "{filter}".</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</section>

			{#if list.loaded}
				<details class="group flex flex-col gap-3" bind:open={showArchived} data-archived>
					<summary class="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-control text-body font-medium [&::-webkit-details-marker]:hidden">
						<Icon name="chevron-right" size={16} class="text-fg-muted transition-transform duration-150 group-open:rotate-90" />
						Archived{list.archivedLoaded ? ` (${list.archived.length})` : ""}
					</summary>
					{#if showArchived}
						{#if !list.archivedLoaded}
							<div class="flex py-2"><Spinner size={16} /></div>
						{:else if list.archived.length === 0}
							<p class="m-0 text-body text-fg-muted">No archived workspaces.</p>
						{:else}
							<ul class="m-0 flex list-none flex-col gap-2 p-0" data-archived-list>
								{#each list.archived as w (w.id)}
									<li data-archived={w.slug}>
										<ResourceRow variant="card" label={w.name} meta={`Archived ${relativeTime(w.archivedAt ?? w.updatedAt)}. ${w.storageConnected && w.lastSyncedAt ? "A read-only copy is kept for the retention period." : "Files are kept for the retention period."}`}>
											{#snippet trailing()}
												<Button variant="secondary" size="sm" href="{base}/w/{w.slug}" title="Open it read-only, from its stored copy">View</Button>
												{#if w.role === "owner"}
													<Button variant="secondary" size="sm" loading={recover.busyId === w.id} disabled={recover.busyId !== null} onclick={() => recover.start(w)}>Recover</Button>
													<Button variant="danger" size="sm" onclick={() => (deleting = w)}>Delete</Button>
												{/if}
											{/snippet}
										</ResourceRow>
									</li>
								{/each}
							</ul>
						{/if}
					{/if}
				</details>
			{/if}
		</div>
		<!-- Beside the list on a wide screen, under it on a narrow one: nothing that comes and goes sits above the list. -->
		<aside class="flex min-w-0 flex-col gap-3" aria-label="Needs you">
			{#if needsYou.length > 0}
				<section class="flex flex-col gap-3" aria-labelledby="needs-you" data-needs-you>
					<div class="flex flex-col gap-1">
						<h2 id="needs-you" class="m-0 text-h3 font-bold">Needs you</h2>
						<p class="m-0 text-body text-fg-muted">{plural(needsYou.length, "project is", "projects are")} waiting for an answer or a review.</p>
					</div>
					<ul class="m-0 flex list-none flex-col rounded-panel border border-line p-0">
						{#each needsYou as row (row.project.id)}
							{@const status = rowStatus(row)}
							<li class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-b-0" data-needs-you-row={row.project.slug}>
								<div class="flex min-w-0 flex-1 basis-[280px] flex-col">
									<a href={row.href} class="font-bold text-fg no-underline hover:underline">{row.action}</a>
									<span class="text-small text-fg-muted">{row.workspace.name}, updated {relativeTime(row.project.updatedAt)}</span>
								</div>
								<Status label={status.label} tone={status.tone} />
								<Button variant="secondary" href={row.href}>{projectGroup(row.project) === "review" ? "Review" : "Answer"}</Button>
							</li>
						{/each}
					</ul>
				</section>
			{:else if list.loaded}
				<div class="hidden flex-col gap-1 rounded-panel border border-dashed border-line-strong p-4 xl:flex" data-needs-you-empty>
					<h2 class="m-0 text-h3 font-bold">Needs you</h2>
					<p class="m-0 text-body text-fg-muted">No project is waiting for you.</p>
				</div>
			{/if}
		</aside>
	</div>

	<footer class="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4 text-small text-fg-muted" data-home-footer>
		<a href="{base}/runners" class="inline-flex items-center gap-2 text-fg-muted no-underline hover:text-fg"><Icon name="server" size={16} />{plural(onlineRunners, "runner")} online</a>
		<a href="{base}/runners" class="inline-flex items-center gap-2 text-fg-muted no-underline hover:text-fg" data-home-hosting><Icon name="globe" size={16} />{plural(hostingCount, "runner")} with hosting</a>
	</footer>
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
