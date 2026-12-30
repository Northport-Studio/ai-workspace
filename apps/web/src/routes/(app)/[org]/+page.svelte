<script lang="ts">
	/*
	 * The organisation's home: Workspaces and New workspace, then Needs you (everything in every workspace that waits
	 * for the person, each row with its icon, where it is, what it waits for and the one thing to do), then all the
	 * workspaces as one list (its runner, what is going on in it, when it was last edited), the archived ones folded.
	 */
	import { page } from "$app/state";
	import { plural } from "@yard/shared";
	import { Banner, Button, ResourceRow, ConfirmDialog, Icon, Spinner, Status, type StatusTone } from "@yard/shared/ui";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";
	import { getOrgNav } from "#lib/workspace/nav.svelte.ts";
	import { projectGroup } from "#lib/workspace/project-groups.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const org = getOrgState();
	const base = $derived(`/${page.params.org ?? ""}`);
	const list = new WorkspacesState(() => org.org?.id);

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

	$effect(() => {
		if (showArchived && org.org?.id) void list.loadArchived();
	});

	/** "New workspace": the organisation's one New workspace dialog (its layout shows it). */
	function openNew() {
		nav?.openNew();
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

	/**
	 * What is going on in a workspace, in a few words, after how many projects it has: "3 projects · 1 needs you, 1
	 * working", "1 project · Nothing running"; or what keeps it from working. As before the round-38 pass, "need you"
	 * counts the projects whose agent asks (or stopped with an error): a draft whose spec waits for review is listed
	 * under Needs you above, but it is not running and does not make the workspace's row say so.
	 */
	function summaryOf(w: WorkspaceDto): { label: string; tone?: StatusTone; title?: string } {
		if (w.status === "provisioning") return { label: "Setting up", tone: "info", title: `Setting up on ${w.runner?.name ?? "its computer"}` };
		if (w.status === "error") return { label: "Setup failed", tone: "danger", title: w.error ?? undefined };
		const projects = (nav?.projects[w.id] ?? []).filter((p) => !p.closedAt);
		const count = (group: ReturnType<typeof projectGroup>) => projects.filter((p) => projectGroup(p) === group).length;
		const asks = count("needs_you");
		const running = count("running");
		const ready = count("review");
		const parts = [asks && `${asks} ${asks === 1 ? "needs" : "need"} you`, running && `${running} working`, ready && `${ready} ready to review`].filter(Boolean);
		if (!parts.length && w.agentWorking) parts.push("Working");
		const total = w.containerCount ? plural(w.containerCount, "project") : "No projects";
		const say = (rest: string) => `${total} · ${rest}`;
		if (!w.runner?.online) return { label: say(parts.length ? `${parts.join(", ")}, computer offline` : "Computer offline"), tone: "neutral" };
		// A runner under load (this workspace's limit or the whole machine): a warning, beside what is running.
		if (w.runner.load && w.runner.load !== "normal") return { label: say(parts.length ? `${parts.join(", ")}, busy` : "Busy"), tone: "warn", title: "Under high load" };
		return { label: say(parts.length ? parts.join(", ") : "Nothing running") };
	}
</script>

<svelte:head><title>Workspaces, {org.org?.name ?? "Yard"}</title></svelte:head>

<div class="mx-auto flex w-full max-w-[1016px] flex-col gap-8" data-page="workspaces">
	<header class="flex flex-wrap items-center justify-between gap-4">
		<h1 class="m-0 text-h1 font-bold">Workspaces</h1>
		<Button variant="primary" onclick={openNew}><Icon name="plus" size={18} />New workspace</Button>
	</header>

	{#if needsYou.length > 0}
		<section class="flex flex-col gap-3" aria-labelledby="needs-you" data-needs-you>
			<h2 id="needs-you" class="m-0 text-h3 font-bold">Needs you</h2>
			<ul class="m-0 flex list-none flex-col overflow-hidden rounded-(--r-3) border border-line p-0">
				<!-- The rows each workspace's Home lists (`home-lists.ts`), with the workspace they are in. -->
				{#each needsYou as { workspace, row, at } (`${workspace.id}:${row.key}`)}
					{@const updated = relativeTime(at)}
					<li class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-line px-4 py-1.5 last:border-b-0 hover:bg-bg-subtle sm:grid-cols-[minmax(0,1fr)_240px_200px_auto] max-sm:py-3" data-needs-you-row={row.data?.["data-home-row"] ?? row.key}>
						<a href={row.href} class="flex min-w-0 items-center gap-2 text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:underline" title={row.action ? `${row.action.label}: ${row.label}` : row.label}>
							<Icon name={row.icon ?? "layers"} size={16} class="flex-none" label="Project" />
							<span class="min-w-0 sm:truncate">{row.label}</span>
						</a>
						<span class="col-start-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2) sm:col-start-auto" title={updated ? `${workspace.name}, updated ${updated}` : workspace.name} data-needs-you-updated={at}>{workspace.name}{updated ? `, updated ${updated}` : ""}</span>
						<span class="col-start-1 sm:col-start-auto">{#if row.status}<Status variant="plain" label={row.status.label} tone={row.status.tone} />{/if}</span>
						<span class="col-start-2 row-span-3 row-start-1 flex justify-end sm:col-start-auto sm:row-span-1 sm:row-start-auto">{#if row.action}<Button variant="secondary" size="sm" href={row.href}>{row.action.label}</Button>{/if}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="flex flex-col gap-3" aria-labelledby="all-workspaces">
		<div class="flex flex-wrap items-end justify-between gap-3">
			<h2 id="all-workspaces" class="m-0 text-h3 font-bold">All workspaces</h2>
			{#if list.workspaces.length > 4}
				<label data-field="box" class="flex h-9 w-[260px] max-w-full items-center gap-2 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-3">
					<Icon name="search" size={16} class="text-(--text-2)" />
					<span class="sr-only">Filter workspaces</span>
					<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-(length:--text-md)/(--lh) text-fg outline-none! placeholder:text-(--text-2)" placeholder="Filter workspaces" bind:value={filter} />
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
			<div class="flex flex-col items-start gap-4 rounded-(--r-3) border border-line p-6" data-workspaces-empty>
				<p class="m-0 max-w-[60ch] text-(length:--text-md)/(--lh)">
					A workspace is a shared board for one product or team: its notes, files and repositories. Projects start from it, and a coding agent builds each one in its own container on a computer.
				</p>
				{#if (nav?.runners.loaded ?? false) && onlineRunners === 0}
					<Button variant="primary" href="{base}/runners">Connect a computer</Button>
				{:else}
					<Button variant="primary" onclick={openNew}>New workspace</Button>
				{/if}
			</div>
		{:else}
			<ul class="m-0 flex list-none flex-col overflow-hidden rounded-(--r-3) border border-line p-0" data-workspace-grid>
				{#each shown as w (w.id)}
					{@const summary = summaryOf(w)}
					<li class="border-b border-line last:border-b-0" data-workspace={w.slug} data-status={w.status}>
						<a href="{base}/w/{w.slug}" class="grid min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-4 py-2 text-fg no-underline hover:bg-bg-subtle sm:grid-cols-[minmax(0,1fr)_180px_280px_96px]">
							<span class="flex min-w-0 items-baseline gap-2">
								<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium">{w.name}</span>
								<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-workspace-repos={w.repoCount}>{w.repoCount ? plural(w.repoCount, "repository", "repositories") : "No repositories"}</span>
							</span>
							<span class="col-start-1 min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2) sm:col-start-auto">{w.runner?.name ?? "No computer"}</span>
							<span class="col-start-1 min-w-0 text-(length:--text-sm)/(--lh) sm:col-start-auto" title={summary.title}>{#if summary.tone}<Status variant="plain" label={summary.label} tone={summary.tone} />{:else}<span class="text-(--text-2)">{summary.label}</span>{/if}</span>
							<span class="col-start-2 row-start-1 text-right text-(length:--text-sm)/(--lh) text-(--text-2) sm:col-start-auto sm:row-start-auto">{relativeTime(w.updatedAt)}</span>
						</a>
					</li>
				{:else}
					<li class="px-4 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)">No workspace matches "{filter}".</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if list.loaded}
		<details class="group flex flex-col gap-3" bind:open={showArchived} data-archived>
			<summary class="flex min-h-10 w-fit cursor-pointer list-none items-center gap-2 rounded-(--r-2) text-(length:--text-md)/(--lh) font-medium [&::-webkit-details-marker]:hidden">
				<Icon name="chevron-right" size={16} class="text-(--text-2) transition-transform duration-150 group-open:rotate-90" />
				Archived{list.archivedLoaded ? ` (${list.archived.length})` : ""}
			</summary>
			{#if showArchived}
				{#if !list.archivedLoaded}
					<div class="flex py-2"><Spinner size={16} /></div>
				{:else if list.archived.length === 0}
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">No archived workspaces.</p>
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

	<footer class="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4 text-(length:--text-sm)/(--lh) text-(--text-2)" data-home-footer>
		<a href="{base}/runners" class="inline-flex items-center gap-2 text-(--text-2) no-underline hover:text-fg"><Icon name="server" size={16} />{plural(onlineRunners, "computer")} online</a>
		<a href="{base}/runners" class="inline-flex items-center gap-2 text-(--text-2) no-underline hover:text-fg" data-home-hosting><Icon name="globe" size={16} />{plural(hostingCount, "computer")} with hosting</a>
	</footer>
</div>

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
