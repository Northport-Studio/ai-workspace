<script lang="ts">
	/*
	 * A board with no doc open: its docs (and the archived ones) and the workspace's projects, so nothing is opened for
	 * the person on the way in. A doc or a project is one click away; "New doc" starts one. The composer floats over the
	 * bottom, as on a doc: tick docs here (or anything in the side nav, or with @) and start creating without opening one.
	 */
	import type { Snippet } from "svelte";
	import { Button, Icon, IconButton, Menu, MenuDivider, MenuItem, Spinner, Status } from "@yard/shared/ui";
	import type { DocMeta } from "@yard/shared/canvas";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { BoardState } from "./board.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		board: BoardState;
		chats: DocChatsState;
		phone?: boolean;
		/** The composer, floating over the bottom of the page. */
		composer?: Snippet;
		/** "Files N" in the bar: the board's Files panel, pressed while it is open. */
		files?: { count: number; open: boolean; ontoggle: () => void };
	}

	let { session, board, chats, phone = false, composer, files }: Props = $props();
	let composerHeight = $state(0);

	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
	const ready = $derived(board.canvas.sync === "synced" || board.canvas.showingSnapshot);
	const docs = $derived(board.active);
	const archived = $derived(board.archived);
	const projects = $derived([...session.containers].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
	let archivedOpen = $state(false);
	/** The button a doc card's ⋯ menu hangs from while it is open, and that doc (kept after it closes, for its items to act on). */
	let menu = $state.raw<HTMLElement | null>(null);
	let menuDoc = $state.raw<DocMeta | null>(null);

	function docLine(doc: DocMeta): string {
		const placed = board.placed(doc.id).length;
		const talks = chats.chatsOn(doc.id).length;
		return [doc.by, doc.createdAt ? `started ${relativeTime(doc.createdAt)}` : "", placed ? `${placed} file${placed === 1 ? "" : "s"}` : "", talks ? `${talks} chat${talks === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
	}
</script>

<section class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" aria-label={`${board.host.boardName()}: docs and projects`} data-board-overview-page>
	<div class={["flex h-12 flex-none items-center border-b border-line bg-bg", phone ? "gap-1 pl-3 pr-1" : "gap-2 px-4"]} data-doc-bar>
		<nav aria-label="Breadcrumb" class="flex min-w-0 flex-1 items-center gap-1.5 text-small text-fg-muted">
			<Icon name="board" size={14} class="flex-none" /><span class="truncate">{board.host.boardName()}</span><span aria-hidden="true">/</span><span class="min-w-0 truncate font-medium text-fg">All docs and projects</span>
		</nav>
		{#if board.picked.count && !phone}
			<span class="text-small font-medium text-accent-text" data-picked-count>{board.picked.count} picked</span>
			<button type="button" class="border-none bg-transparent p-0 text-small font-medium text-fg hover:underline" data-picked-clear onclick={() => board.picked.clear()}>Clear</button>
		{/if}
		{#if files}
			<button type="button" class={["inline-flex flex-none items-center gap-1.5 rounded-control border px-2.5 text-small font-medium text-fg", phone ? "h-10" : "h-8", files.open ? "border-line-strong bg-surface-active" : "border-line-strong bg-surface hover:bg-surface-hover"]} aria-pressed={files.open} aria-label="Files, {files.count}" data-doc-files onclick={files.ontoggle}>
				<Icon name="folder" size={14} />Files<span class="font-normal text-fg-muted">{files.count}</span>
			</button>
		{/if}
	</div>

	<div class="min-h-0 flex-1 overflow-y-auto" data-doc-scroll>
		<div class={["mx-auto flex max-w-[860px] flex-col gap-8 pt-8", phone ? "px-4" : "px-8"]} style="padding-bottom:{composer ? composerHeight + 40 : 64}px">
			<header class="flex flex-wrap items-start gap-x-6 gap-y-3">
				<div class="flex min-w-0 flex-1 basis-[280px] flex-col gap-1">
					<h1 class="m-0 text-h2 font-bold">{board.host.boardName()}</h1>
					<p class="m-0 text-body text-fg-muted">Docs of this board and the workspace's projects. Open one, or tick what to start from and write below.</p>
				</div>
				{#if !board.readOnly && ready}
					<span class="flex flex-none" data-overview-new-doc><Button variant="primary" onclick={() => void board.addDoc()}><Icon name="plus" size={14} />New doc</Button></span>
				{/if}
			</header>

			<section class="flex flex-col gap-3" aria-labelledby="overview-docs" data-overview-docs>
				<h2 id="overview-docs" class="m-0 flex items-baseline gap-2 text-body font-semibold">Docs<span class="text-small font-normal text-fg-muted">{docs.length}</span></h2>
				{#if !ready}
					<p class="m-0 flex items-center gap-2 text-small text-fg-muted" data-doc-state={board.migrating ? "migrating" : "loading"}><Spinner size={14} />{board.migrating ? "Moving this board's tabs into docs…" : "Opening the board…"}</p>
				{:else if docs.length}
					<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3 p-0">
						{#each docs as doc (doc.id)}
							{@const ticked = board.picked.isDoc(doc.id)}
							<li class={["group relative flex min-w-0 flex-col rounded-panel border bg-surface", ticked ? "border-accent" : "border-line hover:border-line-strong"]} data-overview-doc={doc.id}>
								<button type="button" class="flex min-w-0 flex-1 flex-col items-start gap-1.5 border-none bg-transparent p-4 pl-11 pr-10 text-left" onclick={() => board.open(doc.id)}>
									<span class="flex min-w-0 max-w-full items-center gap-2">
										<Icon name="file-text" size={16} class="flex-none text-fg-muted" />
										<span class={["min-w-0 truncate text-body font-semibold text-fg", doc.naming !== "named" && "italic"]}>{doc.title || "Untitled"}</span>
									</span>
									<span class="min-w-0 max-w-full truncate text-small text-fg-muted">{docLine(doc) || "Empty"}</span>
								</button>
								<!-- The box ticks the whole doc for the composer; the card itself opens it. -->
								<button
									type="button"
									role="checkbox"
									aria-checked={ticked}
									aria-label={`Tick ${doc.title || "Untitled"} for the composer`}
									class="absolute left-2 top-2 grid size-7 place-items-center rounded-control border-none bg-transparent p-0"
									data-tick={ticked ? "on" : "off"}
									onclick={() => board.picked.toggleDoc(doc.id)}
								>
									<span class={["grid size-[18px] place-items-center rounded-control border", ticked ? "border-accent bg-accent text-accent-contrast" : "border-line-strong bg-bg"]}>
										{#if ticked}<Icon name="check" size={12} />{/if}
									</span>
								</button>
								{#if !board.readOnly}
									<span class="absolute right-2 top-2"><IconButton label={`More for ${doc.title || "Untitled"}`} size={28} onclick={(event: MouseEvent) => ((menuDoc = doc), (menu = event.currentTarget as HTMLElement))}><Icon name="dots" size={16} /></IconButton></span>
								{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<div class="flex flex-col items-start gap-2 rounded-panel border border-dashed border-line p-5" data-overview-empty>
						<p class="m-0 text-body text-fg">No docs yet.</p>
						<p class="m-0 text-small text-fg-muted">A doc is a page to write in, place the board's files in, and ask the agent about.</p>
					</div>
				{/if}

				{#if archived.length}
					<button type="button" class="flex h-8 w-fit items-center gap-1.5 border-none bg-transparent p-0 text-small font-medium text-fg-muted hover:text-fg" aria-expanded={archivedOpen} data-overview-archived-toggle onclick={() => (archivedOpen = !archivedOpen)}>
						<Icon name={archivedOpen ? "chevron-down" : "chevron-right"} size={14} />Archived · {archived.length}
					</button>
					{#if archivedOpen}
						<ul class="m-0 flex list-none flex-col gap-px p-0" data-overview-archived>
							{#each archived as doc (doc.id)}
								<li class="flex min-h-9 items-center gap-2 rounded-control px-2 text-small hover:bg-surface-hover" data-overview-doc={doc.id} data-archived>
									<button type="button" class="flex min-w-0 flex-1 items-center gap-2 self-stretch border-none bg-transparent p-0 text-left text-fg-muted" onclick={() => board.open(doc.id)}>
										<Icon name="archive" size={14} class="flex-none" /><span class="min-w-0 truncate">{doc.title || "Untitled"}</span>
									</button>
									{#if !board.readOnly}
										<Button size="sm" variant="ghost" onclick={() => board.archive(doc.id, false)}>Restore</Button>
										<Button size="sm" variant="ghost" onclick={() => (board.deleting = doc)}>Delete…</Button>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</section>

			<section class="flex flex-col gap-3" aria-labelledby="overview-projects" data-overview-projects>
				<h2 id="overview-projects" class="m-0 flex items-baseline gap-2 text-body font-semibold">
					Projects<span class="text-small font-normal text-fg-muted">{projects.length}</span>
					<span class="flex-1"></span>
					{#if projects.length}<a class="text-small font-normal text-fg-muted hover:text-fg" href={`${base}/projects`}>See all</a>{/if}
				</h2>
				{#if projects.length}
					<ul class="m-0 flex list-none flex-col overflow-hidden rounded-panel border border-line p-0">
						{#each projects as project (project.id)}
							{@const status = projectStatus(project)}
							<li class="border-b border-line last:border-b-0">
								<a class="flex min-h-11 items-center gap-3 px-4 py-2 text-small text-fg no-underline hover:bg-surface-hover" href={`${base}/c/${project.slug}`} data-overview-project={project.slug}>
									<Icon name="layers" size={14} class="flex-none text-fg-muted" />
									<span class="min-w-0 flex-1 truncate font-medium">{project.title}</span>
									<Status label={status.label} tone={status.tone} variant="plain" />
									{#if !phone}<span class="w-24 flex-none text-right text-fg-muted">{relativeTime(project.updatedAt)}</span>{/if}
								</a>
							</li>
						{/each}
					</ul>
				{:else}
					<div class="flex flex-col items-start gap-2 rounded-panel border border-dashed border-line p-5">
						<p class="m-0 text-body text-fg">No projects yet.</p>
						<p class="m-0 text-small text-fg-muted">Each piece of work is a project: an agent in its own branch, with its spec and its chat.</p>
					</div>
				{/if}
				{#if session.canEdit}
					<a class="w-fit text-small font-medium text-accent-text hover:underline" href={`${base}/home`} data-overview-new-project>New project</a>
				{/if}
			</section>
		</div>
	</div>

	{#if composer && ready}
		<div class={["pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center", phone ? "px-2 pb-2" : "px-6 pb-5"]} data-overview-composer-dock>
			<div class="pointer-events-auto w-full max-w-[720px]" bind:clientHeight={composerHeight}>{@render composer()}</div>
		</div>
	{/if}
</section>

{#if menu && menuDoc}
	{@const doc = menuDoc}
	<Menu anchor={menu} placement="bottom-end" width={200} label={`Doc ${doc.title || "Untitled"}`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => ((menu = null), board.open(doc.id))}>Open</MenuItem>
		<MenuItem onselect={() => ((menu = null), board.picked.toggleDoc(doc.id))}>{board.picked.isDoc(doc.id) ? "Untick for the composer" : "Tick for the composer"}</MenuItem>
		<MenuItem onselect={() => ((menu = null), board.archive(doc.id))}>Archive</MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" onselect={() => ((menu = null), (board.deleting = doc))}>Delete…</MenuItem>
	</Menu>
{/if}
