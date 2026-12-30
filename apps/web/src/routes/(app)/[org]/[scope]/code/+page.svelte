<script lang="ts">
	/*
	 * The Code app (plan A17): `/[org]/[scope]/code?root=<key>&path=<file>`. The column lists the project's code
	 * (home, worktrees, reference clones) and the tree of one with git's letters; the editor shows the open files as
	 * tabs over Monaco (the workbench's `FileEditor`). The `all` scope asks for a project first.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Breadcrumbs, DocTabs, IconButton, Icon, PageShell, ViewRawToggle } from "@yard/shared/ui";
	import BottomPanel from "#lib/code/BottomPanel.svelte";
	import CodeColumn, { type CodeTreeRow } from "#lib/code/CodeColumn.svelte";
	import FileEditor from "#lib/code/FileEditor.svelte";
	import GitPanel from "#lib/code/GitPanel.svelte";
	import ProblemsPanel from "#lib/code/ProblemsPanel.svelte";
	import QuickOpen from "#lib/code/QuickOpen.svelte";
	import SuggestionBar from "#lib/code/SuggestionBar.svelte";
	import { CodeBottom } from "#lib/code/bottom.svelte.ts";
	import { changedFolders, changesLabel, CodeCommit, codeRoots } from "#lib/code/code-app.svelte.ts";
	import { WorktreeGit } from "#lib/code/git.svelte.ts";
	import { CodeProblems, type Problem } from "#lib/code/problems.svelte.ts";
	import { CodeSuggestions, suggestionQuestion } from "#lib/code/suggestions.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import CodeTerminal from "#lib/terminal/CodeTerminal.svelte";
	import { TerminalList } from "#lib/terminal/list.svelte.ts";
	import { terminalTitle } from "#lib/terminal/worktree.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { fileTarget, rootKey } from "#lib/code/roots.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { WorkbenchState } from "#lib/code/workbench.svelte.ts";
	import WorktreeDialog from "#lib/code/WorktreeDialog.svelte";
	import { WorktreeActions } from "#lib/code/worktree-actions.svelte.ts";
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

	// A worktree's menu: Rename branch, Remove worktree. A removed one leaves the column: the page goes to the home.
	const worktreeActions = new WorktreeActions({
		notify,
		done: (next) => {
			sources?.putContainer(next);
			if (!roots.some((r) => r.key === rootParam)) void goto(rootHref(rootKey({ scope: "workspace" })), { replaceState: true });
		},
	});

	// The worktree on screen: its project (container) row and repository.
	const container = $derived(option?.root.scope === "worktree" ? (sources?.containers.find((c) => c.slug === option.root.container) ?? null) : null);
	const worktreeRepo = $derived(container ? (container.repos.find((r) => r.slug === option?.root.repo) ?? null) : null);
	const phone = $derived(viewport.phone);

	// Plan A19: an agent's suggestions on the file on screen. "Ask about this" opens the shell's Ask with its lines.
	const rightPanel = getPanelState();
	const suggestions = $derived.by(() => {
		const id = project?.id;
		const root = option?.root;
		return id && root ? new CodeSuggestions(id, root, { notify, accepted: (s) => (s.path === bench?.path && bench.reload(), bench?.reloadChanges()), ask: rightPanel ? (s) => rightPanel.askAbout(suggestionQuestion(s)) : undefined }) : null;
	});
	$effect(() => suggestions?.use(bench?.path ?? null));

	// Plans A20–A22: Problems, Terminal and Git under the editor.
	const bottom = new CodeBottom();
	const problems = new CodeProblems({
		testRuns: () => container?.testRuns ?? [],
		repo: () => option?.root.repo ?? null,
		agent: () => (container?.agentState === "running" ? "The agent" : null),
		run: () => bottom.run,
	});
	let problemAt = $state<string | null>(null); // the problem F8 walks from
	const git = $derived(project && container && worktreeRepo ? new WorktreeGit({ workspaceId: project.id, container: { slug: container.slug, title: container.title }, repo: worktreeRepo, toast: notify }) : null);
	// A worktree's shell starts in its repository, not the project's box folder.
	const terminals = $derived(project ? new TerminalList(project.id, container?.slug ?? null, worktreeRepo?.slug ?? null) : null);
	const termTitle = $derived(terminalTitle({ machine: bottom.machine, container: container?.slug ?? null, repo: worktreeRepo?.slug ?? null, branch: git?.status?.branch ?? null }));

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => sources?.use());
	$effect(() => bench?.start());
	$effect(() => git?.start());
	$effect(() => {
		if (project) void bottom.load(project.id, org.org?.id, container?.agentState === "running");
	});
	$effect(() => {
		if (bottom.open && bottom.tab === "terminal") void terminals?.load();
	});
	$effect(() => {
		void option?.key;
		void commit.loadWorktrees();
	});

	function openProblem(problem: Problem) {
		problemAt = problem.id;
		bench?.show(problem.path, problem.line);
	}

	const folders = $derived(bench ? changedFolders(bench.changes) : new Set<string>());
	const rows = $derived((bench?.nodes ?? []).map((n): CodeTreeRow => ({ ...n, changed: n.dir && folders.has(n.path) })));
	const tabs = $derived((bench?.tabs ?? []).map((path) => ({ id: path, title: path.split("/").pop() ?? path, icon: "file" as const, dirty: path === bench?.path && bench.dirty })));
	// A reference clone reads only, and so does a phone (plan A24).
	const locked = $derived(!!option?.readOnly || phone);
	const runHref = $derived(`/${slug}/${scope}/runs?kind=agent`);
	const crumbs = $derived([...(project ? [{ label: project.name, href: `/${slug}/${scope}` }] : []), { label: "Code", href: base }, ...(bench?.path ? bench.path.split("/").map((label) => ({ label })) : [])]);

	function onkeydown(event: KeyboardEvent) {
		if (!bench) return;
		if (event.ctrlKey && event.code === "Backquote") {
			event.preventDefault();
			if (!phone) bottom.toggle("terminal");
			return;
		}
		if (event.key === "F8") {
			event.preventDefault();
			const next = problems.next(problemAt);
			if (next) openProblem(next);
			return;
		}
		if (event.altKey && !event.metaKey && !event.ctrlKey && suggestions?.current) {
			const act = { BracketRight: () => suggestions.step(1), BracketLeft: () => suggestions.step(-1), Enter: () => void suggestions.accept(), Backspace: () => void suggestions.reject() }[event.code];
			if (act) {
				event.preventDefault();
				act();
			}
			return;
		}
		if (!(event.metaKey || event.ctrlKey)) return;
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
			changesText={changesLabel(bench.changes.size, commit.worktrees)}
			canCommit={!option.readOnly}
			message={commit.message}
			committing={commit.busy}
			ontoggle={(path) => bench.toggleDir(path)}
			onopen={(path) => bench.open(path)}
			onmessage={(value) => (commit.message = value)}
			oncommit={() => void commit.commit()}
			onworktree={(action, worktree) => worktreeActions.start(action, worktree)}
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
			{#if !bottom.open}
				<IconButton label="Problems, terminal and git" shortcut="⌃`" size={24} onclick={() => bottom.show(problems.counts.errors || phone ? "problems" : "terminal")} data-code-bottom-open><Icon name="terminal" size={14} /></IconButton>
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
					{#if suggestions?.current}
						{@const shown = suggestions.current}
						<SuggestionBar
							suggestion={shown}
							index={suggestions.index}
							count={suggestions.openCount}
							busy={suggestions.busy === shown.id}
							{phone}
							onaccept={() => void suggestions.accept(shown.id)}
							onreject={() => void suggestions.reject(shown.id)}
							onstep={(by) => suggestions.step(by)}
							onask={rightPanel ? () => suggestions.ask(shown.id) : undefined}
							onreveal={(line) => bench.path && bench.show(bench.path, line)}
						/>
					{/if}
					<div class="monaco">
						<FileEditor {bench} workspaceId={project.id} root={option.root} {locked} view={bench.markdownViews.get(bench.root, bench.path ?? "") ?? "preview"} idle="Choose a file in the tree, or press ⌘/Ctrl+P to open one by name." onquickopen={() => (bench.quickOpen = true)} onmarkers={(path, found) => problems.setMarkers(path, found)} />
					</div>
					{#if bottom.open}
						<BottomPanel
							tab={bottom.tab}
							height={bottom.height}
							maximized={bottom.maximized}
							problems={problems.rows.length}
							git={!!git}
							terminal={!phone}
							onselect={(tab) => bottom.show(tab)}
							onresize={(px) => bottom.resize(px)}
							onmaximize={() => (bottom.maximized = !bottom.maximized)}
							onclose={() => bottom.close()}
						>
							{#snippet body(tab)}
								{#if tab === "problems"}
									{@const fixing = problems.fixing}
									<ProblemsPanel rows={problems.rows} fixing={fixing ? { text: fixing.text, href: runHref } : null} active={problemAt} onopen={openProblem} />
								{:else if tab === "terminal" && terminals}
									{@const list = terminals}
									<CodeTerminal {list} title={termTitle} active={bottom.open && bottom.tab === "terminal"} onselect={(key) => (list.active = key)} onadd={() => void list.add().then((err) => err && notify(err, "error"))} />
								{:else if tab === "git" && git}
									<GitPanel {git} readOnly={locked} {phone} onopenfile={(path) => bench.open(path)} />
								{/if}
							{/snippet}
						</BottomPanel>
					{/if}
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

{#if worktreeActions.open}
	<WorktreeDialog
		action={worktreeActions.open.action}
		worktree={worktreeActions.open.worktree}
		branch={worktreeActions.branch}
		problem={worktreeActions.problem}
		busy={worktreeActions.busy}
		error={worktreeActions.error}
		onbranch={(value) => worktreeActions.setBranch(value)}
		onsubmit={() => void worktreeActions.submit()}
		onclose={() => worktreeActions.close()}
	/>
{/if}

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
