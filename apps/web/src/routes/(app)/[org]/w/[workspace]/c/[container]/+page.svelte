<script lang="ts">
	import { scrollBehavior } from "#lib/motion.ts";
	/* One project: its spec.md, context, progress, files, git state and apps, as tabs. A closed one says so and offers to reopen it. */
	import { tick, untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, ConfirmDialog, Icon, IconButton, LocalEditsBar, Menu, MenuDivider, MenuItem, PaperPane, Select, Spinner, Status, ViewTabs, type SelectOption } from "@yard/shared/ui";
	import ProjectContext from "#lib/container/ProjectContext.svelte";
	import ProjectProgress from "#lib/container/ProjectProgress.svelte";
	import LinkFromWorkspaceDialog from "#lib/container/LinkFromWorkspaceDialog.svelte";
	import { ProjectUploads } from "#lib/container/project-uploads.svelte.ts";
	import { doneBar } from "#lib/container/done-bar.ts";
	import { nextStep, projectStatus } from "#lib/workspace/project-groups.ts";
	import AppsPanel from "#lib/apps/AppsPanel.svelte";
	import { AppsView } from "#lib/apps/apps.svelte.ts";
	import { askToSetUpApps } from "#lib/apps/setup.ts";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import GitView from "#lib/code/GitView.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { READ_ONLY_CHECKOUT } from "#lib/files/files.svelte.ts";
	import { fileTarget, rootKey, type CodeRoot } from "#lib/code/roots.ts";
	import ScreenshotPopover from "#lib/container/ScreenshotPopover.svelte";
	import SpecPane from "#lib/container/SpecPane.svelte";
	import { ContainerView } from "#lib/container/view.svelte.ts";
	import { agentAtWork, agentLine } from "#lib/state/containers.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { projectTabs, projectViewHref, projectViewOf, type ProjectViewId } from "#lib/workspace/views.svelte.ts";
	import ViewRow from "#lib/workspace/ViewRow.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	const shell = useShell();

	const slug = $derived(page.params.container ?? "");
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const containers = $derived(session.containerState!);
	const container = $derived(containers.bySlug(slug));
	/** The project is closed: archived, off the canvas and the sidebar, and it can be reopened. */
	const closed = $derived(container ? null : containers.closedBySlug(slug));
	const canEdit = $derived(session.canEdit);

	// ── Repositories the project can still get ────────────────────────
	const sources = $derived(container ? sourcesOf(container.workspaceId) : null);
	$effect(() => sources?.use());
	const addable = $derived(
		container && sources ? sources.repos.filter((mounted) => mounted.status !== "error" && !container.repos.some((repo) => repo.repoId === mounted.repo.id)).map((mounted) => ({ repoId: mounted.repo.id, fullName: mounted.repo.fullName })) : [],
	);
	let attaching = $state<string | null>(null);

	async function attachRepo(repoId: string, mode: "worktree" | "readonly") {
		if (!container || attaching) return;
		attaching = repoId;
		const ok = await containers.attachRepos(container.id, [{ repoId, mode }]);
		attaching = null;
		if (ok) session.toast("Worktree ready");
		else session.toast(containers.error ?? "The repository could not be added.", "error");
	}

	// ── Finding the project ───────────────────────────────────────────
	/** The slug that was looked up and does not exist. */
	let gone = $state<string | null>(null);
	let lookupError = $state<string | null>(null);

	// Not in the list (yet, or any more): ask for it by name. The list may simply not have loaded.
	// A project that someone closes while it is open here leaves the list and turns up among the closed ones.
	$effect(() => {
		const wanted = slug;
		if (container || closed) return;
		untrack(() => {
			lookupError = null;
			containers.fetchBySlug(wanted).then(
				(found) => {
					if (!found && slug === wanted) gone = wanted;
				},
				(err) => {
					if (slug === wanted) lookupError = errorText(err);
				},
			);
		});
	});
	const missing = $derived(!container && !closed && gone === slug);

	async function reopen() {
		const target = closed;
		if (!target) return;
		if (await containers.reopen(target.id)) session.toast(`Reopened "${target.title}"`);
		else session.toast(containers.error ?? "The project could not be reopened.", "error");
	}

	// ── Presence and chat scope ─────────────────────────────────────────
	$effect(() => {
		const view = slug;
		untrack(() => shell.setView(view));
	});

	type ChatScope = { containerId: string; chatId: string; title: string } | null;
	// The chat owner adds this to the shell; until then there is nothing to tell.
	const setChatScope = (scope: ChatScope) => (shell as { setChatScope?: (scope: ChatScope) => void }).setChatScope?.(scope);
	const scopeId = $derived(container?.id ?? null);
	const scopeChat = $derived(container?.chatId ?? null);
	const scopeTitle = $derived(container?.title ?? "");
	$effect(() => {
		const scope = scopeId && scopeChat ? { containerId: scopeId, chatId: scopeChat, title: scopeTitle } : null;
		untrack(() => setChatScope(scope));
	});
	$effect(() => () => setChatScope(null));

	// ── The project's document ────────────────────────────────────────
	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer");
	// While the runner is still building the project its directory is not there to open; the agent starting means it is.
	const openable = $derived(!!container && (container.status !== "creating" || container.agentState === "running" || container.agentState === "awaiting_input"));
	let view = $state.raw<ContainerView | null>(null);

	$effect(() => {
		void viewer;
		const wanted = slug;
		if (!openable) return;
		const created = untrack(() => new ContainerView(session, wanted));
		view = created;
		const release = untrack(() => session.bindCanvas({ select: (ids) => created.canvas.select(ids), titleOf: (block) => created.canvas.titleOf(block), block: (id) => created.canvas.byId.get(id), blocks: () => created.canvas.blocks, addNote: () => void created.canvas.addNote(), addTree: () => void created.canvas.addTree() }));
		return () => {
			release();
			created.destroy();
			view = null;
		};
	});

	// ── Context: blocks picked from the board, and the project's uploaded files ──
	let picking = $state(false);
	const linking = $derived(!!container && !!containers.isBusy(container.id, "link"));
	async function linkPicked(blockIds: string[]) {
		if (!container) return;
		if (await containers.link(container.id, blockIds, session.sheetId)) {
			picking = false;
			session.toast(blockIds.length === 1 ? "Added 1 block to the project" : `Added ${blockIds.length} blocks to the project`);
		} else session.toast(containers.error ?? "The blocks could not be added.", "error");
	}
	async function unlinkBlock(blockId: string) {
		if (!container) return;
		if (!(await containers.unlink(container.id, blockId))) session.toast(containers.error ?? "The block could not be removed from the project.", "error");
	}
	let uploads = $state.raw<ProjectUploads | null>(null);
	$effect(() => {
		const ws = session.workspace?.id;
		const wanted = slug;
		if (!ws || !openable) return;
		const list = untrack(() => new ProjectUploads(ws, wanted, (text, tone) => session.toast(text, tone)));
		uploads = list;
		void list.load();
		return () => {
			if (uploads === list) uploads = null;
		};
	});

	// ── Tabs ────────────────────────────────────────────────────────────
	// Context · Spec · Progress · Files · Git · Apps; the address says which one is open.
	const progressCount = $derived.by(() => {
		const steps = container?.progress?.phases.flatMap((phase) => phase.steps) ?? [];
		return steps.length ? `${steps.filter((step) => step.status === "done").length} of ${steps.length}` : undefined;
	});
	const prNumbers = $derived(container?.repos.filter((repo) => repo.pr).map((repo) => `#${repo.pr!.number}`).join(" ") || undefined);
	// Apps only this project has (not promoted): said on the tab, so it shows from every view.
	const onlyHere = $derived(container?.projectApps ? "Only here" : undefined);
	const tabs = $derived(projectTabs(base, slug, { progress: progressCount, git: prNumbers, apps: onlyHere }));
	const tab = $derived(projectViewOf(page.url.searchParams));
	const hrefFor = (next: ProjectViewId, root?: string) => projectViewHref(base, slug, next, root);
	/** Context shows a page; "Arrange on a board" (`&board`) shows the same blocks on the project's own board, the tab in the bottom bar too. */
	const boardOpen = $derived(tab === "context" && page.url.searchParams.has("board"));
	const showBoard = () => void goto(`${hrefFor("context")}&board`);

	// ── Apps ────────────────────────────────────────────────────────────
	// One state per project while its Apps tab shows; it follows the project's and the workspace's realtime channels.
	const appsTarget = $derived(tab === "apps" && container ? { id: container.id, workspaceId: container.workspaceId, slug: container.slug, title: container.title } : null);
	const appsKey = $derived(appsTarget ? `${appsTarget.workspaceId}/${appsTarget.id}` : null);
	let apps = $state.raw<AppsView | null>(null);
	$effect(() => {
		void appsKey;
		const target = untrack(() => appsTarget);
		if (!target) return;
		apps = untrack(() => new AppsView({ containerId: target.id, workspaceId: target.workspaceId, toast: (text, tone) => session.toast(text, tone), ask: () => askToSetUpApps(session, { project: { slug: target.slug, title: target.title } }) }));
		return () => (apps = null);
	});

	// ── Canvas ──────────────────────────────────────────────────────────
	/** spec.md lies over the right of the canvas (it never resizes the canvas); the Spec tab shows it on its own. */
	let specOverlay = $state(false);
	let specOverlayWidth = $state(0);
	// Fit on the canvas keeps the blocks clear of spec.md lying over its right side.
	$effect(() => {
		const canvas = view?.canvas;
		if (canvas) canvas.coverRight = specOverlay && tab === "context" ? specOverlayWidth + 14 : 0;
	});

	const localEdits = $derived(view?.localEdits ?? []);
	const syncing = $derived(!!container && (containers.isBusy(container.id, "sync") || containers.isBusy(container.id, "discard")));

	async function syncEdits() {
		if (!container || localEdits.length === 0) return;
		const count = localEdits.length;
		let clashed: { id: string; path: string }[] = [];
		if (await containers.syncBack(container.id, localEdits.map((block) => block.id), (conflicts) => (clashed = conflicts))) {
			if (clashed.length) session.conflictsArrived(clashed);
			else session.toast(`Synced ${count} block(s) to the workspace canvas`);
		}
		else session.toast(containers.error ?? "The edits could not be synced.", "error");
	}

	async function discardEdits() {
		if (!container || localEdits.length === 0) return;
		if (await containers.discardEdits(container.id, localEdits.map((block) => block.id))) session.toast("Local edits discarded");
		else session.toast(containers.error ?? "The edits could not be discarded.", "error");
	}

	async function rename(title: string) {
		if (!container) return;
		if (!(await containers.rename(container.id, title))) session.toast(containers.error ?? "The project could not be renamed.", "error");
	}

	/** The button the project's menu hangs from, while it is open. */
	let menuAnchor = $state<HTMLElement | null>(null);
	/** The same button, while the screenshot form hangs from it. */
	let shotAnchor = $state<HTMLElement | null>(null);
	// ── The header: where the project is and its one next step ─────────
	const status = $derived(container ? projectStatus(container) : null);
	/** One sentence on where the project is. */
	const sentence = $derived.by(() => {
		if (!container) return "";
		if (container.agentState === "awaiting_input") return "The agent has a question before it goes on.";
		const line = agentLine(container);
		if (line) return `${line}.`;
		if (container.status === "done") return doneBar(container).text;
		if (container.status === "draft") return "The spec is ready for you to read. Start work when it says what you want.";
		if (container.agentState === "error") return container.error ?? "The agent stopped with an error.";
		if (container.agentState === "idle" && container.status === "ready") return "The agent stopped before it was done.";
		return "";
	});
	const busyStart = $derived(!!container && containers.isBusy(container.id, "start"));
	/** The primary action for the project's state: the step the done-bar ladder starts with, in plain words. */
	const next = $derived.by((): { label: string; run: () => void } | null => {
		if (!container || !canEdit) return null;
		const id = container.id;
		if (container.agentState === "awaiting_input") return { label: "Answer the agent", run: () => session.layout?.setChat("open") };
		if (container.status === "draft") return { label: "Start work", run: () => void containers.start(id) };
		if (container.status === "ready" && (container.agentState === "idle" || container.agentState === "error")) return { label: "Resume work", run: () => void containers.start(id) };
		if (container.status === "done") {
			// At work again (a turn, or work left running in the box): nothing is closed, pushed or reviewed while files change.
			if (agentAtWork(container)) return null;
			const bar = doneBar(container);
			if (bar.kind === "merged") return { label: "Close project", run: () => session.closeContainer(id, container.slug) };
			if (bar.kind === "push") return { label: "Push branch", run: () => void goto(hrefFor("spec")) };
			return { label: "Review changes", run: () => void goto(hrefFor("git")) };
		}
		return null;
	});
	/** "Projects" in the header opens the top bar's Projects menu. */
	function openProjects() {
		document.querySelector<HTMLButtonElement>("[data-nav-menu='projects']")?.click();
	}
	let titleInput = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (renaming) titleInput?.select();
	});

	/** The Git tab, with the worktree `repo` brought into view when one is meant. */
	async function showGit(repo?: string) {
		await goto(hrefFor("git"));
		if (!repo) return;
		await tick();
		document.querySelector(`[data-worktree="${CSS.escape(repo)}"]`)?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
	}
	/** "Rename" in the project menu: the caret goes into the title. */
	let renaming = $state(false);

	// ── Files ───────────────────────────────────────────────────────────
	interface RootChoice extends SelectOption {
		root: CodeRoot;
		/** A read-only checkout: it can be read here, and made writable from the Git tab. */
		readonly?: boolean;
	}
	const roots = $derived<RootChoice[]>(
		container
			? [
					{ value: "", label: "Project files", hint: `~/${container.slug}`, root: { scope: "container", container: container.slug } },
					...container.repos
						.filter((repo) => !repo.worktreeRemoved)
						.map((repo) => ({ value: repo.slug, label: repo.slug, hint: repo.mode === "readonly" ? "read-only" : repo.branch, readonly: repo.mode === "readonly", root: { scope: "worktree", container: container.slug, repo: repo.slug } as CodeRoot })),
				]
			: [],
	);
	const root = $derived(roots.find((choice) => choice.value === (page.url.searchParams.get("root") ?? "")) ?? roots[0] ?? null);
	const readOnlyReason = $derived(session.workspace?.role === "viewer" ? "You have view access to this workspace." : !session.runnerOnline ? "The runner is offline. Files can be edited again when it is back." : root?.readonly ? READ_ONLY_CHECKOUT : undefined);
	// A file the address asks for (`&path=…&line=…`, what a file name in the chat links to). Following the
	// same link again is a navigation too: it opens the file again after another was picked in the tree.
	let navigations = $state(0);
	afterNavigate(() => void (navigations += 1));
	const wantedFile = $derived.by(() => {
		void navigations;
		return fileTarget(page.url.searchParams);
	});

	let dirty = $state(false);
	/** Something that would drop unsaved edits in the open file, waiting for the person to confirm. */
	let pending = $state.raw<{ href: string } | null>(null);
	let confirmed = false;

	beforeNavigate((navigation) => {
		if (!dirty || confirmed) return;
		if (navigation.willUnload) return navigation.cancel();
		if (!navigation.to) return;
		navigation.cancel();
		pending = { href: navigation.to.url.pathname + navigation.to.url.search };
	});

	function leave() {
		const next = pending;
		pending = null;
		if (!next) return;
		confirmed = true;
		void goto(next.href).finally(() => (confirmed = false));
	}

	const toast = (text: string, tone?: "default" | "error") => session.toast(text, tone);
</script>

<svelte:head><title>{container ? `${container.title}, ` : ""}{session.workspace?.name ?? "Workspace"}, Yard</title></svelte:head>

<!-- The project's header: a crumb back to the Projects menu, its name and status, where it is, and its one next step. -->
{#snippet header()}
	{#if container && status}
		{@const repo = container.repos.find((r) => r.mode === "worktree" && !r.worktreeRemoved)}
		<header class="flex flex-none flex-col gap-2 border-b border-line bg-bg px-4 pb-3 pt-3 md:px-6" data-project-header>
			<!-- A phone shows the title alone (truncated, whole in its tooltip), the status as a dot, the next step and More. -->
			<div class={["flex items-center gap-x-3 gap-y-2", viewport.phone ? "flex-nowrap" : "flex-wrap"]} data-no-clip="project header">
				<nav aria-label="Breadcrumb" class="flex min-w-0 flex-1 items-center gap-2">
					{#if !viewport.phone}
						<button type="button" class="flex-none rounded-control border-none bg-transparent px-1 text-body text-fg-muted hover:text-fg" data-project-crumb onclick={openProjects}>Projects</button>
						<Icon name="chevron-right" size={16} class="flex-none text-fg-muted" />
					{/if}
					{#if renaming}
						<input
							bind:this={titleInput}
							class="h-10 min-w-0 flex-1 rounded-control border border-focus bg-surface px-2 text-h3 font-bold text-fg outline-none!"
							aria-label="Project name"
							value={container.title}
							onkeydown={(event) => {
								if (event.key === "Enter") (renaming = false), void rename(event.currentTarget.value.trim() || container.title);
								if (event.key === "Escape") renaming = false;
							}}
							onblur={() => (renaming = false)}
						/>
					{:else}
						<h1 class="m-0 min-w-0 truncate text-h3 font-bold" title={container.title} data-tip={viewport.phone ? container.title : undefined} data-project-title>{container.title}</h1>
					{/if}
					<span class="flex flex-none" title={container.agentState === "error" ? (container.error ?? undefined) : undefined} data-status-pill={status.kind}><Status label={status.label} tone={status.tone} variant={viewport.phone ? "icon" : "chip"} /></span>
				</nav>
				<div class="flex flex-none items-center gap-2">
					{#if canEdit}<span><IconButton label="More" variant="outline" size={viewport.phone ? 44 : 32} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>{/if}
					{#if next}<span class="contents" data-project-next><!-- The Spec and Git tabs carry the same step in their own bar, and Apps has its own main action: there the header's is secondary, so a view has one primary. -->
						<Button variant={tab === "spec" || tab === "git" || tab === "apps" ? "secondary" : "primary"} loading={busyStart} onclick={next.run}>{next.label}</Button></span>{/if}
				</div>
			</div>
			<p class="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-fg-muted" data-project-meta>
				{#if repo}
					<span class="inline-flex items-center gap-1"><Icon name="branch" size={16} /><span class="font-mono">{repo.branch}</span></span>
					{#if container.additions || container.deletions}<span><span class="text-ok-text">+{container.additions}</span> <span class="text-danger-text">−{container.deletions}</span></span>{/if}
					{#if repo.pr}<a href={repo.pr.url} target="_blank" rel="noopener noreferrer" class="text-accent-text underline">Pull request #{repo.pr.number}</a>{/if}
				{/if}
				{#if sentence}<span class="min-w-0 text-fg">{sentence}</span>{:else}<span class="text-fg">{nextStep(container)}.</span>{/if}
			</p>
		</header>
	{/if}
{/snippet}

<!-- The project's views, at the top left of the toolbar row under the header (the canvas's own row on its board). -->
{#snippet viewTabs()}
	<!-- On the board the row also holds the canvas tools: the other views are icons, named in their tooltips. -->
	<ViewTabs {tabs} value={tab} label="Project views" compact={viewport.phone ? true : boardOpen ? "others" : false} />
{/snippet}

{#snippet specPane(overlay: boolean)}
	{#if container}
		<SpecPane
			{session}
			{view}
			{container}
			ongit={(repo) => void showGit(repo)}
			oncanvas={() => (overlay ? (specOverlay = false) : void goto(hrefFor("context")))}
			onfile={(path, repo) => goto(`${hrefFor("files", repo)}${path ? `&path=${encodeURIComponent(path)}` : ""}`)}
		/>
	{/if}
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="container" data-container={slug} data-container-status={container?.status} data-container-agent={container?.agentState}>
	{#if container}
		{@render header()}
		{#if tab === "context" && boardOpen}
			<div class="relative min-h-0 w-full flex-1" data-container-canvas>
				{#if view}
					<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
					{#key view}
						<!-- No selection bar here: a project has one spec and is closed when it is done. Only edits not yet synced to the workspace show bottom centre. -->
						<WorkspaceCanvas canvas={view.canvas} tabs={viewTabs}>
							{#snippet heading()}
								<span class="flex items-center gap-1">
									<span data-spec-overlay-toggle><Button variant={specOverlay ? "secondary" : "ghost"} size="sm" onclick={() => (specOverlay = !specOverlay)}><Icon name="file" size={16} /><span class="max-sm:sr-only">{specOverlay ? "Hide spec" : "Show spec"}</span></Button></span>
								</span>
							{/snippet}
							{#snippet bar()}
								{#if localEdits.length > 0 && canEdit}
									<div class="pointer-events-auto max-w-full" data-local-edits={localEdits.length}>
										<LocalEditsBar count={localEdits.length} busy={syncing} ondiscard={discardEdits} onsync={syncEdits} class="flex-wrap" />
									</div>
								{/if}
							{/snippet}
						</WorkspaceCanvas>
					{/key}
					{#if specOverlay}
						<!-- Over the board, never beside it: the board keeps its size. -->
						<!-- A narrow window (as ExpandShell): the whole board, with a close button of its own. -->
						<div class={["absolute z-30 flex flex-col overflow-hidden bg-surface", viewport.narrow ? "inset-0" : "bottom-4 right-4 top-16 w-[min(480px,calc(100%-32px))] rounded-panel border border-line shadow-overlay"]} bind:clientWidth={specOverlayWidth} data-spec-overlay={viewport.narrow ? "full" : ""}>
							{#if viewport.narrow}
								<div class="flex min-h-12 flex-none items-center gap-2 border-b border-line pl-4 pr-1">
									<span class="min-w-0 flex-1 truncate text-body font-semibold">Spec</span>
									<IconButton label="Close the spec" size={44} onclick={() => (specOverlay = false)}><Icon name="close" size={20} /></IconButton>
								</div>
							{/if}
							{@render specPane(true)}
						</div>
					{/if}
				{:else}
					<div class="grid h-full place-items-center bg-bg p-6">
						<div class="flex max-w-[360px] items-center gap-3 text-body text-fg-muted"><Spinner />Setting up the project: its directory, linked blocks and worktrees</div>
					</div>
				{/if}
			</div>
		{:else}
			<ViewRow tabs={viewTabs}>
				{#if tab === "files" && roots.length > 1}
					<span class="flex min-w-0 items-center gap-2" data-view-bar>
						<span class="text-small text-fg-muted max-sm:hidden">Showing</span>
						<Select size="sm" placeholder="Which files" value={root?.value ?? ""} options={roots} class="w-[220px] max-w-full" onchange={(value) => goto(hrefFor("files", value))} />
					</span>
				{/if}
			</ViewRow>
			<div class="flex min-h-0 min-w-0 flex-1 flex-col">
				{#if tab === "context"}
					<ProjectContext
						{container}
						{view}
						{canEdit}
						{addable}
						{attaching}
						fileUrl={(path) => session.fileUrl(path, container.slug)}
						onattach={(repoId, mode) => void attachRepo(repoId, mode)}
						onfiles={(repo) => goto(hrefFor("files", repo))}
						ongit={(repo) => void showGit(repo)}
						onboard={showBoard}
						onworkspace={() => (picking = true)}
						onunlink={(blockId) => void unlinkBlock(blockId)}
						{uploads}
						fileHref={(path) => `${hrefFor("files")}&path=${encodeURIComponent(path)}`}
						localEdits={localEdits.length}
						{syncing}
						onsync={() => void syncEdits()}
					/>
				{:else if tab === "progress"}
					<ProjectProgress {container} onanswer={() => session.layout?.setChat("open")} onspec={() => goto(hrefFor("spec"))} />
				{:else if tab === "spec"}
					<div class="flex min-h-0 min-w-0 flex-1 flex-col" style="--spec-bar-inset:var(--chat-cover, 0px)" data-spec-tab>{@render specPane(false)}</div>
				{:else if tab === "files"}
					{#if root}
						{#key rootKey(root.root)}
							<FileWorkbench workspaceId={container.workspaceId} root={root.root} initialPath={root.root.scope === "container" ? "spec.md" : null} target={wantedFile} readOnly={!canEdit || !!root.readonly} {readOnlyReason} {toast} ondirtychange={(value) => (dirty = value)} onconflict={(id) => shell.openConflict(id)} />
						{/key}
					{/if}
				{:else if tab === "apps"}
					{#if apps}
						{#key apps}
							<AppsPanel view={apps} repos={container.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => repo.slug)} readOnly={!canEdit} />
						{/key}
					{/if}
				{:else}
					<PaperPane flush class="flex-1">
						<div class="flex min-h-0 flex-1 flex-col gap-[12px] overflow-auto px-[16px] py-[14px]">
							{#if !session.runnerOnline}
								<Banner tone="amber">The runner is offline. Worktrees can be read again when it is back.</Banner>
							{:else if container.status === "creating" && !openable}
								<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Setting up the worktrees…</div>
							{:else}
								<GitView workspaceId={container.workspaceId} container={{ slug: container.slug, title: container.title }} repos={container.repos} readOnly={!canEdit} {toast} {addable} {attaching} onattach={(repoId, mode) => void attachRepo(repoId, mode)} resolving={session.containerState?.resolving[container.id] ?? null} onresolve={({ repo, files, inProgress }) => session.resolveWithAgent(container.id, repo, files, inProgress, { workspaceId: container.workspaceId, container: container.slug })} />
							{/if}
						</div>
					</PaperPane>
				{/if}
			</div>
		{/if}
	{:else if closed}
		<!-- Closed is a state, not an error: everything is kept, and one button brings it back. -->
		<div class="grid h-full place-items-center overflow-auto p-[24px]">
			<div class="flex max-w-[420px] flex-col items-center gap-[12px] text-center" data-container-state="closed">
				<Status label={closed.closedAt ? `Closed ${relativeTime(closed.closedAt)}` : "Closed"} tone="neutral" />
				<h1 class="m-0 text-h3 font-semibold">{closed.title}</h1>
				<p class="m-0 text-small text-fg-muted">This project is closed. Its spec, context, chat and files are archived in the workspace, and nothing was deleted. Reopening brings it back to the board and the projects list and checks its worktrees out again.</p>
				<div class="flex flex-wrap items-center justify-center gap-[8px] pt-[4px]">
					{#if canEdit}
						<Button variant="primary" size="sm" loading={containers.isBusy(closed.id, "reopen")} onclick={() => void reopen()}>Reopen project</Button>
					{/if}
					<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
				</div>
				{#if canEdit}
					<button type="button" class="border-none bg-transparent p-0 text-small text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-danger-text" disabled={containers.isBusy(closed.id)} onclick={() => session.deleteContainer(closed.id, closed.slug)}>Delete forever</button>
				{:else}
					<p class="m-0 text-small text-fg-muted">{session.runnerOnline ? "Someone who can edit this workspace can reopen it." : "It can be reopened when the runner is back online."}</p>
				{/if}
			</div>
		</div>
	{:else if missing}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-container-state="missing">
				<h1 class="m-0 text-h3 font-semibold">Project not found</h1>
				<p class="m-0 text-small text-fg-muted">This project does not exist (it may have been deleted).</p>
				<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else if lookupError}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center">
				<p class="m-0 text-small text-fg-muted">{lookupError}</p>
				<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else}
		<div class="grid h-full place-items-center"><Spinner size={18} /></div>
	{/if}
</div>

{#if picking && container}
	<LinkFromWorkspaceDialog {session} linked={container.links} boardHref={session.sheetId ? `${base}?sheet=${encodeURIComponent(session.sheetId)}` : base} busy={linking} onadd={(ids) => void linkPicked(ids)} onclose={() => (picking = false)} />
{/if}

{#if menuAnchor && container}
	{@const target = container}
	{@const anchor = menuAnchor}
	<Menu {anchor} placement="bottom-end" width={248} label="Project menu" onclose={() => (menuAnchor = null)}>
		<MenuItem onselect={() => (renaming = true)}>Rename</MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log on the board" : "Add chat log to the board"}</MenuItem>
		<MenuItem disabled={target.status === "creating"} onselect={() => session.takeFiles(target.id)}>Take files into the workspace…</MenuItem>
		<MenuItem disabled={target.status === "creating"} onselect={() => (shotAnchor = anchor)}>Take a screenshot…</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}>Close project</MenuItem>
		<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}>Delete project…</MenuItem>
	</Menu>
{/if}

{#if container && canEdit}
	{#key container.slug}
		<ScreenshotPopover workspaceId={container.workspaceId} container={container.slug} anchor={shotAnchor} onclose={() => (shotAnchor = null)} />
	{/key}
{/if}

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
