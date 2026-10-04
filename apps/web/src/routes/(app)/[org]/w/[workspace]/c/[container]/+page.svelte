<script lang="ts">
	/* One project: its canvas beside spec.md, its files, and its git state. A closed one says so and offers to reopen it. */
	import { tick, untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isContextual, type Block } from "@yard/shared/canvas";
	import { Banner, Button, ConfirmDialog, ContainerToolbar, LocalEditsBar, Menu, MenuDivider, MenuItem, PaperPane, Segmented, Select, SelectionBar, Spinner, SplitPane, type SelectOption } from "@yard/shared/ui";
	import { GROUP_KEYS } from "#lib/canvas/gestures.ts";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import GitView from "#lib/code/GitView.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { READ_ONLY_CHECKOUT } from "#lib/files/files.svelte.ts";
	import { fileTarget, rootKey, type CodeRoot } from "#lib/code/roots.ts";
	import ScreenshotButton from "#lib/container/ScreenshotButton.svelte";
	import SpecPane from "#lib/container/SpecPane.svelte";
	import { ContainerView, SPEC_MAX, SPEC_MIN } from "#lib/container/view.svelte.ts";
	import { agentLine } from "#lib/state/containers.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";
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
		const release = untrack(() => session.bindCanvas({ select: (ids) => created.canvas.select(ids), titleOf: (block) => created.canvas.titleOf(block), block: (id) => created.canvas.byId.get(id) }));
		return () => {
			release();
			created.destroy();
			view = null;
		};
	});

	// ── Tabs ────────────────────────────────────────────────────────────
	const TABS = [
		{ value: "spec", label: "Canvas + spec" },
		{ value: "files", label: "Files" },
		{ value: "git", label: "Git" },
	];
	const tab = $derived.by(() => {
		const wanted = page.url.searchParams.get("tab");
		return wanted === "files" || wanted === "git" ? wanted : "spec";
	});
	const hrefFor = (next: string, root?: string) => {
		const query = new URLSearchParams();
		if (next !== "spec") query.set("tab", next);
		if (next === "files" && root) query.set("root", root);
		const text = query.toString();
		return `${base}/c/${slug}${text ? `?${text}` : ""}`;
	};

	// ── Canvas + spec ───────────────────────────────────────────────────
	/** Below this width the canvas and the spec take turns instead of sitting side by side. */
	const STACK_BELOW = 720;
	let width = $state(0);
	const stacked = $derived(width > 0 && width < STACK_BELOW);
	let side = $state<"canvas" | "spec">("spec");
	let canvasWidth = $state(0);
	const CAPTION_FROM = 640;
	const specMax = $derived(Math.max(SPEC_MIN, Math.min(SPEC_MAX, width - 140)));
	const specWidth = $derived(Math.min(view?.specWidth ?? 460, specMax));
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

	// ── A new project from this canvas ──────────────────────────────────
	// The same bar as on the workspace canvas: the selection (or, with nothing selected, everything here) becomes the
	// context of a new project. Blocks linked from the workspace are named by their workspace id; blocks made here are
	// copied to the workspace canvas when the project is created (see CreateSpecDialog).
	const selected = $derived(view?.canvas.contextualSelection ?? []);
	const everything = $derived(view?.canvas.topLevel.filter(isContextual) ?? []);
	const selectionSummary = $derived(selected.length ? selected.map((block) => view!.canvas.titleOf(block)).join(", ") : everything.length ? "No selection · uses every block here" : "Start from instructions alone");
	// What else the selection can do here: go into the workspace (blocks made in this project; the frame they used to
	// be dragged out of on the workspace canvas is gone), and become a group.
	const takeable = $derived(view?.canvas.takeableSelection.length ?? 0);
	const groupable = $derived(view?.canvas.groupableSelection.length ?? 0);
	const selectionActions = $derived(takeable > 0 ? [{ id: "take", label: "Take into workspace", title: `Copy ${takeable === 1 ? "the selected block" : `the ${takeable} selected blocks`} onto the workspace canvas` }] : []);

	function createFromCanvas(flow: "spec" | "direct" = "spec") {
		const canvas = view?.canvas;
		if (!canvas) return;
		const childrenOf = (block: Block) => canvas.blocks.filter((child) => child.parent === block.id).map((child) => child.origin ?? child.id);
		if (selected.length) session.createSpec(selected, false, slug, childrenOf, flow);
		else session.createSpec(everything, true, slug, childrenOf, flow);
	}

	/** The button the project's menu hangs from, while it is open. */
	let menuAnchor = $state<HTMLElement | null>(null);

	/** The Git tab, with the worktree `repo` brought into view when one is meant. */
	async function showGit(repo?: string) {
		await goto(hrefFor("git"));
		if (!repo) return;
		await tick();
		document.querySelector(`[data-worktree="${CSS.escape(repo)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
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

<svelte:head><title>{container ? `${container.title} · ` : ""}{session.workspace?.name ?? "Workspace"} · Yard</title></svelte:head>

{#snippet tabSwitch()}
	<Segmented label="Project views" items={TABS} value={tab} onchange={(value) => goto(hrefFor(value))} />
{/snippet}

{#snippet toolbarActions()}
	{#if container && canEdit && container.status !== "creating"}
		<ScreenshotButton workspaceId={container.workspaceId} container={container.slug} />
	{/if}
	{#if tab === "files" && roots.length > 1}
		<Select size="sm" placeholder="Which files" value={root?.value ?? ""} options={roots} class="w-[190px] max-w-full" onchange={(value) => goto(hrefFor("files", value))} />
	{/if}
{/snippet}

{#snippet canvasPane()}
	<div class="relative h-full min-h-0 w-full" bind:clientWidth={canvasWidth} data-container-canvas>
		{#if view}
			<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
			{#key view}
				<!-- A project can start another: from the blocks selected here or, with none selected, from everything on this canvas. The canvas puts the bar where its own goes: bottom centre. -->
				<WorkspaceCanvas canvas={view.canvas}>
					{#snippet bar()}
						{#if localEdits.length > 0 && canEdit}
							<div class="pointer-events-auto max-w-full" data-local-edits={localEdits.length}>
								<LocalEditsBar count={localEdits.length} busy={syncing} ondiscard={discardEdits} onsync={syncEdits} class="flex-wrap" />
							</div>
						{/if}
						<div class="flex max-w-full" data-project-selection-bar>
							<SelectionBar
								count={selected.length}
								total={everything.length}
								summary={selectionSummary}
								disabled={!canEdit || view?.canvas.readOnly || container?.status === "creating"}
								{groupable}
								groupKeys={GROUP_KEYS}
								ongroup={() => view?.canvas.groupSelection()}
								actions={selectionActions}
								onaction={(id) => {
									if (id === "take") view?.canvas.askTake();
								}}
								oncreate={() => createFromCanvas()}
								onstart={() => createFromCanvas("direct")}
							/>
						</div>
					{/snippet}
				</WorkspaceCanvas>
			{/key}
			<!-- Beside the cursor mode, only where there is room for it. -->
			{#if canvasWidth >= CAPTION_FROM}
				<span class="pointer-events-none absolute left-[200px] right-[14px] top-[24px] z-10 truncate font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">PROJECT CANVAS · LINKED FROM WORKSPACE · DRAG TO ARRANGE</span>
			{/if}
		{:else}
			<div class="canvas-dots grid h-full place-items-center bg-bg p-[24px]">
				<div class="flex max-w-[320px] items-center gap-[10px] text-[12.5px] text-fg-4"><Spinner />Setting up the project: its directory, linked blocks and worktrees…</div>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet specPane()}
	{#if container}
		<SpecPane
			{session}
			{view}
			{container}
			ongit={(repo) => void showGit(repo)}
			oncanvas={() => (side = "canvas")}
			onfile={(path, repo) => goto(`${hrefFor("files", repo)}${path ? `&path=${encodeURIComponent(path)}` : ""}`)}
		/>
	{/if}
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="container" data-container={slug} data-container-status={container?.status} data-container-agent={container?.agentState}>
	{#if container}
		<ContainerToolbar
			title={container.title}
			status={container.status}
			direct={container.flow === "direct"}
			working={container.status === "done" && container.agentState === "running"}
			needsInput={container.agentState === "awaiting_input"}
			agentText={agentLine(container) ?? undefined}
			additions={container.additions}
			deletions={container.deletions}
			worktrees={container.repos.map((repo) => (repo.worktreeRemoved ? `${repo.slug} · checkout removed (done)` : repo.mode === "worktree" ? `${repo.slug} @ ${repo.branch}` : `${repo.slug} · read-only`))}
			onback={() => goto(base)}
			onterminal={() => session.openTerminal(container.slug)}
			ontitle={canEdit ? rename : undefined}
			{renaming}
			onrenameend={() => (renaming = false)}
			renameHint={`The folder and branch keep the name ${container.slug}`}
			tabs={tabSwitch}
			actions={toolbarActions}
			onmenu={canEdit ? (anchor) => (menuAnchor = menuAnchor ? null : anchor) : undefined}
		/>

		<!-- The corners the frame keeps for its "show sidebar" buttons are in the toolbar above, not down here. -->
		<div class="flex min-h-0 min-w-0 flex-1 flex-col" style="--edge-left:0px;--edge-right:0px" bind:clientWidth={width}>
			{#if tab === "spec"}
				{#if stacked}
					<div class="flex flex-none items-center gap-[8px] border-b border-line bg-surface-2 px-[14px] py-[6px]">
						<Segmented
							label="Canvas or spec"
							items={[
								{ value: "spec", label: "Spec" },
								{ value: "canvas", label: "Canvas" },
							]}
							value={side}
							onchange={(value) => (side = value as "canvas" | "spec")}
						/>
					</div>
					<div class="relative min-h-0 flex-1">
						{#if side === "canvas"}{@render canvasPane()}{:else}{@render specPane()}{/if}
					</div>
				{:else}
					<SplitPane direction="horizontal" fixed="second" size={specWidth} min={SPEC_MIN} max={specMax} label="Resize the spec pane" onresize={(size) => view?.setSpecWidth(size)} first={canvasPane} second={specPane} />
				{/if}
			{:else if tab === "files"}
				{#if root}
					{#key rootKey(root.root)}
						<FileWorkbench workspaceId={container.workspaceId} root={root.root} initialPath={root.root.scope === "container" ? "spec.md" : null} target={wantedFile} readOnly={!canEdit || !!root.readonly} {readOnlyReason} {toast} ondirtychange={(value) => (dirty = value)} onconflict={(id) => shell.openConflict(id)} />
					{/key}
				{/if}
			{:else}
				<PaperPane flush class="flex-1">
					<div class="flex min-h-0 flex-1 flex-col gap-[12px] overflow-auto px-[16px] py-[14px]">
						{#if !session.runnerOnline}
							<Banner tone="amber">The runner is offline. Worktrees can be read again when it is back.</Banner>
						{:else if container.status === "creating" && !openable}
							<div class="flex items-center gap-[8px] text-[12.5px] text-ink-4"><Spinner />Setting up the worktrees…</div>
						{:else}
							<GitView workspaceId={container.workspaceId} container={{ slug: container.slug, title: container.title }} repos={container.repos} readOnly={!canEdit} {toast} {addable} {attaching} onattach={(repoId, mode) => void attachRepo(repoId, mode)} resolving={session.containerState?.resolving[container.id] ?? null} onresolve={({ repo, files, inProgress }) => session.resolveWithAgent(container.id, repo, files, inProgress)} />
						{/if}
					</div>
				</PaperPane>
			{/if}
		</div>
	{:else if closed}
		<!-- Closed is a state, not an error: everything is kept, and one button brings it back. -->
		<div class="grid h-full place-items-center overflow-auto p-[24px]">
			<div class="flex max-w-[420px] flex-col items-center gap-[12px] text-center" data-container-state="closed">
				<span class="rounded-full bg-hover px-[9px] py-[3px] font-mono text-[10.5px] tracking-[.05em] text-fg-3">CLOSED{closed.closedAt ? ` · ${relativeTime(closed.closedAt).toUpperCase()}` : ""}</span>
				<h1 class="m-0 text-[20px] font-semibold">{closed.title}</h1>
				<p class="m-0 text-[13.5px] leading-[1.55] text-fg-3">This project is closed. Its spec, canvas, chat and files are archived in the workspace, and nothing was deleted. Reopening brings it back to the canvas and the sidebar and checks its worktrees out again.</p>
				<div class="flex flex-wrap items-center justify-center gap-[8px] pt-[4px]">
					{#if canEdit}
						<Button size="sm" loading={containers.isBusy(closed.id, "reopen")} onclick={() => void reopen()}>Reopen project</Button>
					{/if}
					<Button variant="outline" size="sm" href={base}>Back to the workspace</Button>
				</div>
				{#if canEdit}
					<button type="button" class="border-none bg-transparent p-0 text-[12px] text-fg-4 underline decoration-line-3 underline-offset-2 hover:text-red-text" disabled={containers.isBusy(closed.id)} onclick={() => session.deleteContainer(closed.id, closed.slug)}>Delete forever…</button>
				{:else}
					<p class="m-0 text-[12px] text-fg-4">{session.runnerOnline ? "Someone who can edit this workspace can reopen it." : "It can be reopened when the runner is back online."}</p>
				{/if}
			</div>
		</div>
	{:else if missing}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-container-state="missing">
				<h1 class="m-0 text-[20px] font-semibold">Project not found</h1>
				<p class="m-0 text-[13.5px] leading-[1.5] text-fg-3">This project does not exist (it may have been deleted).</p>
				<Button variant="outline" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else if lookupError}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center">
				<p class="m-0 text-[13.5px] leading-[1.5] text-fg-3">{lookupError}</p>
				<Button variant="outline" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else}
		<div class="grid h-full place-items-center"><Spinner size={18} /></div>
	{/if}
</div>

{#if menuAnchor && container}
	{@const target = container}
	<Menu anchor={menuAnchor} placement="bottom-end" width={248} label="Project menu" onclose={() => (menuAnchor = null)}>
		<MenuItem onselect={() => (renaming = true)}>Rename</MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log on canvas" : "Add chat log to canvas"}</MenuItem>
		<MenuItem disabled={target.status === "creating"} onselect={() => session.takeFiles(target.id)}>Take files into the workspace…</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}>Close project</MenuItem>
		<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}>Delete project…</MenuItem>
	</Menu>
{/if}

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
