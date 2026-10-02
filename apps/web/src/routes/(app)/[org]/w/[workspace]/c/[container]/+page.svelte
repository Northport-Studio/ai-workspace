<script lang="ts">
	/* One container: its canvas beside spec.md, its files, and its git state. */
	import { untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, ConfirmDialog, ContainerToolbar, LocalEditsBar, PaperPane, Segmented, Select, Spinner, SplitPane, type SelectOption } from "@yard/shared/ui";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import GitView from "#lib/code/GitView.svelte";
	import { fileTarget, rootKey, type CodeRoot } from "#lib/code/roots.ts";
	import ScreenshotButton from "#lib/container/ScreenshotButton.svelte";
	import SpecPane from "#lib/container/SpecPane.svelte";
	import { ContainerView, SPEC_MAX, SPEC_MIN } from "#lib/container/view.svelte.ts";
	import { agentLine } from "#lib/state/containers.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";

	const session = useSession();
	const shell = useShell();

	const slug = $derived(page.params.container ?? "");
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const containers = $derived(session.containerState!);
	const container = $derived(containers.bySlug(slug));
	const canEdit = $derived(session.canEdit);

	// ── Finding the container ───────────────────────────────────────────
	/** The slug that was looked up and does not exist. */
	let gone = $state<string | null>(null);
	let lookupError = $state<string | null>(null);

	// Not in the list (yet, or any more): ask for it by name. The list may simply not have loaded.
	$effect(() => {
		const wanted = slug;
		if (container) return;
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
	const missing = $derived(!container && gone === slug);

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

	// ── The container's document ────────────────────────────────────────
	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer");
	// While the runner is still building the container its directory is not there to open; the agent starting means it is.
	const openable = $derived(!!container && (container.status !== "creating" || container.agentState === "running" || container.agentState === "awaiting_input"));
	let view = $state.raw<ContainerView | null>(null);

	$effect(() => {
		void viewer;
		const wanted = slug;
		if (!openable) return;
		const created = untrack(() => new ContainerView(session, wanted));
		view = created;
		const release = untrack(() => session.bindCanvas({ select: (ids) => created.canvas.select(ids), titleOf: (block) => created.canvas.titleOf(block) }));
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
		if (await containers.syncBack(container.id, localEdits.map((block) => block.id))) session.toast(`Synced ${count} block(s) to the workspace canvas`);
		else session.toast(containers.error ?? "The edits could not be synced.", "error");
	}

	async function discardEdits() {
		if (!container || localEdits.length === 0) return;
		if (await containers.discardEdits(container.id, localEdits.map((block) => block.id))) session.toast("Local edits discarded");
		else session.toast(containers.error ?? "The edits could not be discarded.", "error");
	}

	async function rename(title: string) {
		if (!container) return;
		if (!(await containers.rename(container.id, title))) session.toast(containers.error ?? "The container could not be renamed.", "error");
	}

	// ── Files ───────────────────────────────────────────────────────────
	interface RootChoice extends SelectOption {
		root: CodeRoot;
	}
	const roots = $derived<RootChoice[]>(
		container
			? [
					{ value: "", label: "Container files", hint: `~/${container.slug}`, root: { scope: "container", container: container.slug } },
					...container.repos.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved).map((repo) => ({ value: repo.slug, label: repo.slug, hint: repo.branch, root: { scope: "worktree", container: container.slug, repo: repo.slug } as CodeRoot })),
				]
			: [],
	);
	const root = $derived(roots.find((choice) => choice.value === (page.url.searchParams.get("root") ?? "")) ?? roots[0] ?? null);
	const readOnlyReason = $derived(session.workspace?.role === "viewer" ? "You have view access to this workspace." : !session.runnerOnline ? "The runner is offline. Files can be edited again when it is back." : undefined);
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
	<Segmented label="Container views" items={TABS} value={tab} onchange={(value) => goto(hrefFor(value))} />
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
				<WorkspaceCanvas canvas={view.canvas} />
			{/key}
			<!-- Only where the canvas controls leave the top-left corner free. -->
			{#if canvasWidth >= CAPTION_FROM}
				<span class="pointer-events-none absolute left-[12px] right-[330px] top-[10px] z-10 truncate font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">CONTAINER CANVAS · LINKED FROM WORKSPACE · DRAG TO ARRANGE</span>
			{/if}
			{#if localEdits.length > 0 && canEdit}
				<div class="absolute bottom-[64px] right-[12px] z-20 max-w-[calc(100%-24px)]" data-local-edits={localEdits.length}>
					<LocalEditsBar count={localEdits.length} busy={syncing} ondiscard={discardEdits} onsync={syncEdits} class="flex-wrap" />
				</div>
			{/if}
		{:else}
			<div class="canvas-dots grid h-full place-items-center bg-bg p-[24px]">
				<div class="flex max-w-[320px] items-center gap-[10px] text-[12.5px] text-fg-4"><Spinner />Setting up the container: its directory, linked blocks and worktrees…</div>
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
			ongit={() => goto(hrefFor("git"))}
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
			needsInput={container.agentState === "awaiting_input"}
			agentText={agentLine(container) ?? undefined}
			additions={container.additions}
			deletions={container.deletions}
			worktrees={container.repos.map((repo) => (repo.worktreeRemoved ? `${repo.slug} · checkout removed (done)` : repo.mode === "worktree" ? `${repo.slug} @ ${repo.branch}` : `${repo.slug} · read-only`))}
			onback={() => goto(base)}
			onterminal={() => session.openTerminal(container.slug)}
			ontitle={canEdit ? rename : undefined}
			tabs={tabSwitch}
			actions={toolbarActions}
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
						<FileWorkbench workspaceId={container.workspaceId} root={root.root} initialPath={root.root.scope === "container" ? "spec.md" : null} target={wantedFile} readOnly={!canEdit} {readOnlyReason} {toast} ondirtychange={(value) => (dirty = value)} />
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
							<GitView workspaceId={container.workspaceId} container={{ slug: container.slug, title: container.title }} repos={container.repos} readOnly={!canEdit} {toast} />
						{/if}
					</div>
				</PaperPane>
			{/if}
		</div>
	{:else if missing}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-container-state="missing">
				<h1 class="m-0 text-[20px] font-semibold">Container not found</h1>
				<p class="m-0 text-[13.5px] leading-[1.5] text-fg-3">This container does not exist (it may have been deleted).</p>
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

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
