<script lang="ts">
	/*
	 * The Code app (plan A17): `/[org]/[scope]/code?root=<key>&path=<file>`. The column lists the project's code
	 * (home, worktrees, reference clones) and the tree of one with git's letters; the editor shows the open files as
	 * tabs over Monaco (the workbench's `FileEditor`). The `all` scope asks for a project first.
	 */
	import { page } from "$app/state";
	import { Breadcrumbs, DocTabs, PageShell, ViewRawToggle } from "@yard/shared/ui";
	import CodeColumn, { type CodeTreeRow } from "#lib/code/CodeColumn.svelte";
	import FileEditor from "#lib/code/FileEditor.svelte";
	import QuickOpen from "#lib/code/QuickOpen.svelte";
	import { changedFolders, CodeCommit, codeRoots } from "#lib/code/code-app.svelte.ts";
	import { fileTarget, rootKey } from "#lib/code/roots.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { WorkbenchState } from "#lib/code/workbench.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { scopeOf } from "#lib/files/scope.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const sources = $derived(project ? sourcesOf(project.id) : null);
	const roots = $derived(sources ? codeRoots(sources.repos, sources.containers) : []);
	const rootParam = $derived(page.url.searchParams.get("root") ?? rootKey({ scope: "workspace" }));
	const option = $derived(roots.find((r) => r.key === rootParam) ?? roots[0] ?? null);
	const base = $derived(`/${slug}/${scope}/code`);
	const rootHref = (key: string) => `${base}?root=${encodeURIComponent(key)}`;

	const notify = (text: string, tone: "default" | "error" = "default") => toasts.show(text, tone);
	// One workbench per root: its tabs and drafts stay with it.
	const bench = $derived.by(() => {
		const id = project?.id;
		const root = option?.root;
		return id && root ? new WorkbenchState({ workspaceId: id, root, toast: notify, initialPath: fileTarget(page.url.searchParams)?.path ?? null }) : null;
	});
	const commit = new CodeCommit(() => (project && option && !option.readOnly ? { workspaceId: project.id, root: option.root } : null), { notify, committed: () => bench?.reloadChanges() });

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => sources?.use());
	$effect(() => bench?.start());

	const folders = $derived(bench ? changedFolders(bench.changes) : new Set<string>());
	const rows = $derived((bench?.nodes ?? []).map((n): CodeTreeRow => ({ ...n, changed: n.dir && folders.has(n.path) })));
	const tabs = $derived((bench?.tabs ?? []).map((path) => ({ id: path, title: path.split("/").pop() ?? path, icon: "file" as const, dirty: path === bench?.path && bench.dirty })));
	const locked = $derived(!!option?.readOnly);
	const crumbs = $derived([...(project ? [{ label: project.name, href: `/${slug}/${scope}` }] : []), { label: "Code", href: base }, ...(bench?.path ? bench.path.split("/").map((label) => ({ label })) : [])]);

	function onkeydown(event: KeyboardEvent) {
		if (!bench || !(event.metaKey || event.ctrlKey)) return;
		if (event.key.toLowerCase() === "s") {
			event.preventDefault();
			if (!locked) void bench.save();
		} else if (event.key.toLowerCase() === "p" && !event.shiftKey) {
			event.preventDefault();
			bench.quickOpen = true;
		}
	}
</script>

<svelte:window {onkeydown} />
<svelte:head><title>Code · {project?.name ?? "All projects"}</title></svelte:head>

<div class="code-app" data-code-app>
	{#if project && bench && option}
		<CodeColumn
			{roots}
			root={option.key}
			{rootHref}
			{rows}
			loading={bench.listing}
			error={bench.listError}
			active={bench.path}
			changes={bench.changes.size}
			canCommit={!option.readOnly}
			message={commit.message}
			committing={commit.busy}
			ontoggle={(path) => bench.toggleDir(path)}
			onopen={(path) => bench.open(path)}
			onmessage={(value) => (commit.message = value)}
			oncommit={() => void commit.commit()}
		/>
	{:else}
		<nav class="p-sm p-c3 pick" aria-label="Projects">
			{#each scopes.projects as p (p.id)}<a class="p-row" href={`/${slug}/${scopeOf(p)}/code`}>{p.name}</a>{/each}
		</nav>
	{/if}
	<PageShell>
		{#snippet lead()}<Breadcrumbs items={crumbs} label="Path" />{/snippet}
		{#snippet actions()}
			{#if bench?.file?.kind === "text" && /\.(md|markdown)$/i.test(bench.file.path)}
				<ViewRawToggle class="sm" raw={bench.markdownViews.get(bench.root, bench.file.path) === "raw"} onchange={(on) => bench.file && bench.markdownViews.set(bench.root, bench.file.path, on ? "raw" : "preview")} />
			{/if}
		{/snippet}
		{#if project === undefined}
			<div class="p-empty"><div class="p-empty-title">{scopes.error ? "Projects could not be read" : scopes.loaded ? `No project ${scope}` : ""}</div></div>
		{:else if project === null}
			<div class="p-empty"><div class="p-empty-title">Code lives in projects</div><div class="p-empty-text">Pick a project from the column to read and edit its code.</div></div>
		{:else if bench && option}
			{#key bench}
				<div class="editor">
					{#if tabs.length}
						<DocTabs {tabs} active={bench.path ?? ""} closable onselect={(id) => bench.open(id)} onclose={(id) => bench.close(id)} />
					{/if}
					<div class="monaco">
						<FileEditor {bench} workspaceId={project.id} root={option.root} {locked} view={bench.markdownViews.get(bench.root, bench.path ?? "") ?? "preview"} idle="Choose a file in the tree, or press ⌘/Ctrl+P to open one by name." onquickopen={() => (bench.quickOpen = true)} />
					</div>
					{#if bench.quickOpen}
						<QuickOpen
							files={bench.view.visible(bench.files)}
							onpick={(path) => {
								bench.quickOpen = false;
								bench.open(path);
							}}
							onclose={() => (bench.quickOpen = false)}
						/>
					{/if}
				</div>
			{/key}
		{/if}
	</PageShell>
</div>

<style>
	.code-app {
		display: grid;
		grid-template-columns: 260px minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.code-app > :global(.p-main) {
		grid-area: auto;
		min-height: 0;
	}
	.code-app :global(.p-main-body) {
		padding: 0;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.pick {
		display: flex;
		flex-direction: column;
		padding: var(--s2);
		border-right: 1px solid var(--line);
		background: var(--panel);
	}
	.editor {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.monaco {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
</style>
