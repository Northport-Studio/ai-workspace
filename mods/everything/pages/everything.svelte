<script lang="ts">
	/*
	 * Everything (plan 7): the one place to browse anything, which replaced the Files and Search pages (their
	 * addresses redirect here). The bare address lists every kind (`FilesList` with `EverythingEntities`: projects,
	 * docs, files, chats, charts, tasks, folders and each mod's kinds), with filters by kind, status, person, date and
	 * project, a search that also looks inside things, and a sort. `?kind=`, `?q=` and `?folder=` set them from a link.
	 * A mod's `everything.view` views show above the list.
	 *
	 * The workspace's own files are edited here too: "Browse folders" (`?editor`), a link to a file (`?path=`,
	 * `?dir=`, `?root=`) and the file dialog's "Open beside" open the tree on the left and the viewer and editor on the
	 * right, like a project's Files tab. Repository files are read here; an old link to a project's files goes there.
	 */
	import FilesList from "@yard/web/lib/files/FilesList.svelte";
	import { FilesList as FilesListState } from "@yard/web/lib/files/files-list.svelte.ts";
	import { useSidebar } from "@yard/web/lib/workspace/sidebar.svelte.ts";
	import { untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, ConfirmDialog, FileFinder, FilePreview, FileTree, FileTreeSection, Icon, RepoFileHead, RepoMenu, setItemDrag, type FileTreeNode, PageHeader } from "@yard/shared/ui";
	import MarkdownPictures from "@yard/web/lib/chat/MarkdownPictures.svelte";
	import FileWorkbench from "@yard/web/lib/code/FileWorkbench.svelte";
	import "@yard/web/lib/code/highlight.css";
	import { fileTarget, type CodeRoot } from "@yard/web/lib/code/roots.ts";
	import { WorkbenchState } from "@yard/web/lib/code/workbench.svelte.ts";
	import { useFiles } from "@yard/web/lib/files/context.ts";
	import { repoKey, repoName, splitRepoKey } from "@yard/web/lib/files/repo-nodes.ts";
	import { RepoFilesState } from "@yard/web/lib/files/repo-files.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { recordVisit } from "@yard/web/lib/workspace/recent.svelte.ts";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";
	import { EverythingEntities } from "@yard/web/lib/everything/everything-rows.svelte.ts";
	import { focusOfRef } from "@yard/web/lib/everything/filters.ts";
	import ViewSlot from "@yard/web/lib/views/ViewSlot.svelte";
	import { viewRegistry } from "@yard/web/lib/views/registry.svelte.ts";

	const shell = useShell();
	const session = useSession();
	const workspaceId = $derived(shell.workspace.id);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);

	$effect(() => untrack(() => shell.setView("everything")));
	const root: CodeRoot = { scope: "workspace" };

	const files = useFiles();
	/** The tree and the editor, instead of the list: asked for, or a file or folder the address names. */
	const browsing = $derived(["editor", "path", "dir", "root", "line"].some((key) => page.url.searchParams.has(key)));
	/** The workspace's own files in the editor: made each time the tree and the editor show. */
	const bench = $derived(
		browsing
			? untrack(() => new WorkbenchState({ workspaceId, root, toast: (text, tone) => shell.toast(text, tone), onconflict: (id) => shell.openConflict(id), conflicted: (path) => files?.conflicted(root, path) ?? false }))
			: null,
	);
	const sidebar = useSidebar();
	const entities = new EverythingEntities(() => session.workspace?.id);
	const list = untrack(() => new FilesListState(session, sidebar, files, entities));
	$effect(() => list.use());
	$effect(() => entities.use());
	// A link sets the filter, the search and the folder (`?kind=files&q=hero`, `?folder=folder:…`).
	$effect(() => {
		const params = page.url.searchParams;
		const kind = params.get("kind");
		const q = params.get("q");
		const folder = params.get("folder");
		const person = params.get("person");
		untrack(() => {
			if (kind) list.filter = kind as typeof list.filter;
			if (person) list.person = person;
			if (q !== null) list.query = q;
			list.folder = folder;
		});
	});
	// A link to one thing (`?ref=…`, where a search result goes): once it is listed, its kind's chip and its title.
	let focused: string | null = null;
	$effect(() => {
		const ref = page.url.searchParams.get("ref");
		if (!ref || ref === focused) return;
		const focus = focusOfRef(list.rows, ref);
		if (!focus) return;
		untrack(() => {
			focused = ref;
			list.filter = focus.filter;
			list.query = focus.query;
		});
	});
	const modViews = $derived(viewRegistry.forSlot("everything.view"));
	$effect(() => {
		void list.found;
		untrack(() => list.sync());
	});
	const repoFiles = untrack(() => new RepoFilesState(workspaceId, files));
	$effect(() => untrack(() => repoFiles.start()));
	// The fenced code of a repository's Markdown is highlighted once it is read.
	$effect(() => {
		void repoFiles.markdown;
		untrack(() => void repoFiles.highlight());
	});

	// `?root=container:<slug>` or `worktree:<slug>:<repo>` from before: those files live in the project now.
	$effect(() => {
		const old = page.url.searchParams.get("root");
		const project = old?.match(/^(?:container|worktree):([^:]+)(?::(.+))?$/);
		if (project) untrack(() => void goto(`${base}/c/${project[1]}?tab=files${project[2] ? `&root=${encodeURIComponent(project[2])}` : ""}`, { replaceState: true }));
	});

	const readOnlyReason = $derived(shell.workspace.role === "viewer" ? "You have view access to this workspace." : !shell.runnerOnline ? "The computer is offline. Files can be edited again when it is back." : undefined);

	// A file the address asks for (`?path=…&line=…`, what a file name in the chat links to). Following the
	// same link again is a navigation too: it opens the file again after another was picked in the tree.
	let navigations = $state(0);
	/** A file of the workspace that was found by name or just uploaded: it opens as one from the address does. */
	let asked = $state.raw<{ path: string } | null>(null);
	afterNavigate(() => {
		navigations += 1;
		asked = null;
	});
	const wantedFile = $derived.by(() => {
		void navigations;
		return fileTarget(page.url.searchParams);
	});
	/**
	 * The address asks for a file of a repository: `?root=repo:<slug>&path=…` (a code block's "Open in Files"), or a
	 * path under `repos/<slug>/` (a GitHub link in a chat). It is read here like one picked in the tree.
	 */
	const wantedRepoFile = $derived.by(() => {
		const wanted = wantedFile;
		if (!wanted || wanted.dir) return null;
		const slug = page.url.searchParams.get("root")?.match(/^repo:([^:/]+)$/)?.[1];
		if (slug) return repoKey(slug, wanted.path);
		return /^repos\/[a-z0-9][a-z0-9._-]*\/./.test(wanted.path) ? wanted.path.slice("repos/".length) : null;
	});
	const target = $derived(asked ?? (wantedRepoFile ? null : wantedFile));
	$effect(() => {
		const key = wantedRepoFile;
		const wanted = wantedFile;
		untrack(() => {
			if (key) repoFiles.select(key);
			else if (wanted) repoFiles.clear();
		});
	});

	function found(id: string) {
		const path = repoFiles.pick(id);
		if (path) asked = { path };
	}

	let picker = $state<HTMLInputElement>();
	async function upload(list: FileList | null) {
		const chosen = [...(list ?? [])];
		if (picker) picker.value = "";
		const path = await files?.upload(chosen);
		if (!path) return;
		repoFiles.clear();
		asked = { path };
	}

	/** A repository file dragged out of the tree: the file of that repository at the branch the workspace reads it at. */
	function dragRepoFile(node: FileTreeNode, event: DragEvent): void {
		const { slug, path } = splitRepoKey(node.path);
		const mount = repoFiles.repos.find((entry) => entry.repo.slug === slug);
		if (!mount || !path) return;
		setItemDrag(event.dataTransfer, {
			type: "file",
			id: `${mount.repo.id}:${path}`,
			label: node.name,
			source: { repoId: mount.repo.id, path },
			data: { slug, ref: { type: "branch", name: mount.branch || mount.repo.defaultBranch } },
		});
	}

	/** The repository row whose "⋯" menu is open. */
	let repoMenu = $state.raw<{ node: FileTreeNode; anchor: HTMLElement } | null>(null);
	const repoMenuUrl = $derived(repoMenu ? repoFiles.githubUrl(repoMenu.node.path, repoMenu.node.dir) : null);

	async function removeRepo() {
		const result = await repoFiles.confirmRemove();
		if (result) shell.toast(result.text, result.ok ? "default" : "error");
	}

	/** A file opened here is a visit: Home's "Recently opened" lists it. */
	function visit(path: string) {
		recordVisit({ kind: "file", id: path, workspace: workspaceId, title: path.split("/").pop() || path });
	}
	$effect(() => {
		const wanted = wantedFile?.path;
		if (wanted) untrack(() => visit(wanted));
	});

	let dirty = $state(false);
	/** Something that would drop unsaved edits, waiting for the person to confirm. */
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
</script>

<!-- The repositories, under the workspace's own files in the same column. Nothing in them is changed here: their menu reads, copies and adds to a canvas; a repository can leave the workspace. -->
{#snippet repositories(close: () => void)}
	<FileTreeSection title="Repositories" count={repoFiles.loaded && !repoFiles.error ? repoFiles.repos.length : undefined}>
		{#if !repoFiles.loaded}
			<p class="m-0 px-2 py-1.5 text-small text-fg-muted">Listing repositories…</p>
		{:else if repoFiles.error}
			<p class="m-0 px-2 py-1.5 text-small text-danger-text">{repoFiles.error}</p>
		{:else if repoFiles.repos.length === 0}
			<p class="m-0 px-2 py-1.5 text-small text-fg-muted" data-repo-files-empty>No repository is in the workspace yet. Add one, and its files can be read here.</p>
		{:else}
			<div class="min-w-0" data-repo-files>
				<FileTree
					icons
					label="Repositories"
					nodes={repoFiles.nodes}
					busy={repoFiles.busyKey}
					selected={repoFiles.current ? repoFiles.selectedKey : ""}
					onselect={(key) => {
						close();
						repoFiles.select(key);
					}}
					ontoggle={(key) => repoFiles.toggle(key)}
					onadd={shell.canEdit ? (key) => void repoFiles.addToCanvas(key) : undefined}
					onmenu={(node, anchor) => (repoMenu = { node, anchor })}
					ondragrow={(node, event) => dragRepoFile(node, event)}
				/>
			</div>
		{/if}
	</FileTreeSection>
{/snippet}

<!-- A repository file, in place of the editor: read, never written. -->
{#snippet repoFile(onfiles: (() => void) | undefined)}
	{@const open = repoFiles.current}
	{@const preview = repoFiles.preview}
	{#if open && preview}
		<section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label={open.path} data-repo-file={repoKey(open.repo.repo.slug, open.path)}>
			<RepoFileHead crumbs={open.crumbs} branch={open.branch} href={open.githubUrl} adding={repoFiles.adding} onexport={preview.kind === "markdown" && preview.text?.status === "ready" ? (as) => repoFiles.exportMarkdown(as) : undefined} onadd={shell.canEdit ? () => void repoFiles.addToCanvas() : undefined} {onfiles} />
			{#if preview.kind === "other"}
				<p class="m-0 px-4 py-3 text-small text-fg-muted" data-repo-file-notice>There is no preview for this kind of file. It can be opened on GitHub.</p>
			{:else}
				{#if preview.cut}
					<p class="m-0 flex-none border-b border-line bg-surface-hover px-4 py-1.5 text-small text-fg-muted" data-repo-file-notice>This file is large: only its beginning is shown. The whole file is on GitHub.</p>
				{/if}
				<MarkdownPictures><FilePreview kind={preview.kind} name={open.path} mode="full" src={preview.src} text={preview.text} offline={!shell.runnerOnline} /></MarkdownPictures>
			{/if}
		</section>
	{/if}
{/snippet}

{#if !bench}
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-view="everything" data-files-view="list">
		<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
			<div class="flex w-full max-w-[1064px] flex-col gap-6 px-6 pt-8 pb-28 max-sm:px-4 max-sm:pt-4">
				<FilesList {list} title="Everything" browseHref={`${base}/everything?editor`} onopenbeside={(row) => window.open(row.href, "_blank", "noopener")} />
				{#if modViews.length && workspaceId}
					<section class="flex flex-col gap-4" data-everything-views>
						<ViewSlot registry={viewRegistry} {workspaceId} slot="everything.view" showTitle context={{ project: session.openContainerDto, me: session.user }} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
					</section>
				{/if}
			</div>
		</div>
	</div>
{:else}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="everything" data-files-view="browse">
		<PageHeader variant="bar" bold title="Files" description="The workspace's own files, and the repositories connected to it." titleData={{ "data-view-bar": "" }}>
			{#snippet action()}
				<a href={`${base}/everything?kind=files`} class="inline-flex h-9 flex-none items-center gap-2 rounded-control px-2 text-small font-medium text-fg-muted no-underline hover:bg-surface-hover hover:text-fg" data-files-all>All files</a>
				<FileFinder class="w-[260px] flex-none max-sm:order-last max-sm:w-full pane-compact:order-none! pane-compact:w-auto! pane-compact:min-w-0 pane-compact:flex-[1_1_8rem]" query={repoFiles.query} groups={repoFiles.hits} loading={repoFiles.finding} onquery={(value) => repoFiles.find(value)} onfocus={() => repoFiles.prepare()} onpick={found} />
				{#if files && shell.canEdit}
					<Button variant="secondary" class="flex-none" loading={files.uploading} onclick={() => picker?.click()}>{#if !files.uploading}<Icon name="upload" size={16} class="flex-none text-fg-muted" />{/if}<span class="pane-compact:sr-only">Upload</span></Button>
					<input bind:this={picker} type="file" multiple hidden aria-hidden="true" tabindex="-1" onchange={(event) => void upload(event.currentTarget.files)} data-files-upload />
				{/if}
			{/snippet}
		</PageHeader>
				<FileWorkbench
			{workspaceId}
			{bench}
			{target}
			readOnly={!shell.canEdit}
			{readOnlyReason}
			heading="Workspace files"
			roomy
			aside={repositories}
			pane={repoFiles.current ? repoFile : null}
			onpick={(path) => {
				repoFiles.clear();
				visit(path);
			}}
			ondirtychange={(value) => (dirty = value)}
		/>
	</div>
{/if}

{#if repoMenu && repoMenuUrl}
	{@const node = repoMenu.node}
	{@const slug = splitRepoKey(node.path).slug}
	{@const path = splitRepoKey(node.path).path}
	<RepoMenu
		name={node.name}
		repo={!path}
		dir={node.dir}
		githubUrl={repoMenuUrl}
		anchor={repoMenu.anchor}
		oncopy={() => void files?.copyPath({ scope: "repo", repo: slug }, path)}
		onadd={shell.canEdit && path ? () => void repoFiles.addToCanvas(node.path) : undefined}
		onremove={shell.canEdit && !path ? () => repoFiles.askRemove(slug) : undefined}
		onclose={() => (repoMenu = null)}
	/>
{/if}

{#if repoFiles.removing}
	{@const name = repoName(repoFiles.removing.repo.repo.fullName)}
	<ConfirmDialog
		title={`Remove ${name} from the workspace?`}
		body={`Its copy in the workspace (~/repos/${repoFiles.removing.repo.repo.slug}) is deleted. The repository on GitHub is not touched, and its blocks stay where they are. A project that works in it has to be closed first. Add it to the workspace again to read it here.`}
		confirmLabel="Remove"
		tone="danger"
		busy={repoFiles.removing.busy}
		onconfirm={() => void removeRepo()}
		oncancel={() => (repoFiles.removing = null)}
	/>
{/if}

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
