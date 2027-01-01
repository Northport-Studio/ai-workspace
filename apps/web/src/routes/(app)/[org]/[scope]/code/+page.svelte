<script lang="ts">
	/*
	 * The Code app (plan A17): `/[org]/[scope]/code?root=<key>&path=<file>`. The column lists the project's code
	 * (home, worktrees, reference clones) and the tree of one with git's letters; the editor shows the open files as
	 * tabs over Monaco (the workbench's `FileEditor`). The `all` scope asks for a project first.
	 *
	 * `?item=SHED-41` (an item's Open in Code, round 3) opens it for the item: the item's header (its agent at work,
	 * Pause, Back to item), its worktrees stacked in the column with a branch switcher and "Add a worktree from another
	 * repo", its `item.md` as a tab and its folder at the foot. A phone shows the column, then the file (Files ‹ back).
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import { Breadcrumbs, DocTabs, IconButton, Icon, Menu, MenuItem, PageShell, RunLog, SplitView, ViewRawToggle } from "@yard/shared/ui";
	import BottomPanel from "#lib/code/BottomPanel.svelte";
	import CodeBar from "#lib/code/CodeBar.svelte";
	import CodeColumn, { type ColumnItem, type CodeTreeRow } from "#lib/code/CodeColumn.svelte";
	import CodeItemHead from "#lib/code/CodeItemHead.svelte";
	import type { LineRange } from "#lib/code/CodeEditor.svelte";
	import FileEditor from "#lib/code/FileEditor.svelte";
	import GitPanel from "#lib/code/GitPanel.svelte";
	import ProblemsPanel from "#lib/code/ProblemsPanel.svelte";
	import QuickOpen from "#lib/code/QuickOpen.svelte";
	import SuggestionBar from "#lib/code/SuggestionBar.svelte";
	import { CodeBottom } from "#lib/code/bottom.svelte.ts";
	import { changedFolders, changesLabel, CodeCommit, codeRoots } from "#lib/code/code-app.svelte.ts";
	import { WorktreeGit } from "#lib/code/git.svelte.ts";
	import { canvasBlockId, enclosingSymbol, ItemCode, languageLabel, lineLink, presenceOf, selectionQuestion } from "#lib/code/item-code.svelte.ts";
	import { CodeProblems, type Problem } from "#lib/code/problems.svelte.ts";
	import { CodeSuggestions, suggestionQuestion } from "#lib/code/suggestions.svelte.ts";
	import { CommentsState } from "#lib/comments/comments.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { projectContext } from "#lib/project/project-context.svelte.ts";
	import StartWorkDialog from "#lib/project/StartWorkDialog.svelte";
	import { gitItemRequest } from "#lib/project/start-requests.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { RunPage } from "#lib/runs/run.svelte.ts";
	import { httpRun, httpTests } from "#lib/runs/runs-api.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { pageChrome, type StatusbarItem } from "#lib/shell/panel/slots.svelte.ts";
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
	import { api, unwrap } from "#lib/api.ts";
	import { errorText } from "#lib/format/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const sources = $derived(project ? sourcesOf(project.id) : null);
	const roots = $derived(sources ? codeRoots(sources.repos, sources.containers) : []);
	const base = $derived(`/${slug}/${scope}/code`);
	// The project's session (no workspace layout is around this page): the titles of its canvas notes, its file actions.
	const sessionState = projectContext(() => ({
		org: page.params.org ?? null,
		project: project?.slug ?? null,
		user: auth.user ? { id: auth.user.id, name: auth.user.name, email: auth.user.email } : null,
	}));
	const session = $derived(sessionState.ctx);
	const files = $derived(session?.files ?? null);

	const notify = (text: string, tone: "default" | "error" = "default") => toasts.show(text, tone);

	// ── Opened for an item (`?item=`) ──
	const itemKey = $derived(page.url.searchParams.get("item"));
	const itemCode = new ItemCode();
	$effect(() => void itemCode.load(slug, itemKey));
	const item = $derived(itemKey ? itemCode.item : null);
	const itemContainer = $derived(item?.containerId ? (sources?.containers.find((c) => c.id === item.containerId) ?? null) : null);
	const itemWorktrees = $derived((itemContainer?.repos ?? []).filter((r) => r.mode === "worktree" && !r.worktreeRemoved));
	const itemRootKeys = $derived(itemContainer ? itemWorktrees.map((r) => rootKey({ scope: "worktree", container: itemContainer.slug, repo: r.slug })) : []);

	const rootParam = $derived(page.url.searchParams.get("root") ?? itemRootKeys[0] ?? rootKey({ scope: "workspace" }));
	const option = $derived(roots.find((r) => r.key === rootParam) ?? roots[0] ?? null);
	/** A root's address, keeping the item the page was opened for. */
	const rootHref = (key: string, path?: string) => {
		const query = new URLSearchParams({ root: key });
		if (itemKey) query.set("item", itemKey);
		if (path) query.set("path", path);
		return `${base}?${query}`;
	};

	// One workbench per root: its tabs and drafts stay with it.
	const bench = $derived.by(() => {
		const id = project?.id;
		const root = option?.root;
		return id && root ? new WorkbenchState({ workspaceId: id, root, toast: notify, initialPath: fileTarget(page.url.searchParams)?.path ?? null }) : null;
	});
	const commit = new CodeCommit(() => (project && option && !option.readOnly ? { projectId: project.id, root: option.root } : null), { notify, committed: () => bench?.reloadChanges() });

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

	// Plans A20–A22: Problems, Terminal, the agent's run and Git under the editor.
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
	let termSend = $state.raw<{ text: string } | null>(null); // what Run tests typed into the terminal
	const run = new RunPage(httpRun(), () => bottom.run?.id ?? null);
	// Problems and Terminal side by side (round 3) when the panel has the width for both.
	const sideBySide = $derived(!phone && !viewport.narrow && !!terminals);

	// The editor bar: the caret, the lines picked, the comments on the file and the repository's test command.
	let cursor = $state<{ line: number; col: number } | null>(null); // where the caret is in the file on screen
	let picked = $state<LineRange | null>(null); // the lines picked in it
	const symbol = $derived(bench?.file?.kind === "text" && cursor ? enclosingSymbol(bench.draft, cursor.line) : null);
	const comments = $derived(project && container ? new CommentsState(project.id, container.slug) : null);
	$effect(() => comments?.start());
	const fileComments = $derived(
		(comments?.threads ?? []).filter((t) => t.anchor.kind === "diff" && !t.resolved && t.anchor.path === bench?.path && (t.anchor.repo === worktreeRepo?.slug || t.anchor.repo === worktreeRepo?.repoSlug)).length,
	);
	let testCommand = $state<string | null>(null); // the repository's first test command, for Run tests
	$effect(() => {
		const ws = project?.id;
		const repoId = worktreeRepo?.repoId;
		testCommand = null;
		if (!ws || !repoId) return;
		void httpTests()
			.config(ws, repoId)
			.then((config) => {
				if (worktreeRepo?.repoId === repoId) testCommand = config?.commands[0]?.run ?? null;
			})
			.catch(() => {});
	});

	// Split right: a second editor on the same root, opened on the file on screen.
	let split = $state(false); // the editor is split in two
	let splitSizes = $state([0.5, 0.5]); // the two editors' shares
	const second = $derived.by(() => {
		const id = project?.id;
		const root = option?.root;
		return split && id && root ? new WorkbenchState({ workspaceId: id, root, toast: notify, initialPath: untrack(() => bench?.path ?? null) }) : null;
	});
	$effect(() => second?.start());
	let fileMenu = $state<HTMLElement | null>(null); // the ⋯ of the file on screen, while its menu is open

	// Phone: the column first, then the file it opens (a list, then its detail).
	let browsing = $state(!fileTarget(page.url.searchParams)?.path); // the phone shows the column, not the file

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => sources?.use());
	$effect(() => bench?.start());
	$effect(() => git?.start());
	$effect(() => {
		if (project) void bottom.load(project.id, org.org?.id, container?.agentState === "running" || itemContainer?.agentState === "running");
	});
	$effect(() => {
		if (bottom.open && (bottom.tab === "terminal" || (bottom.tab === "problems" && sideBySide))) void terminals?.load();
	});
	$effect(() => {
		void option?.key;
		void commit.loadWorktrees();
	});
	$effect(() => {
		if (!bottom.run || !org.org?.id || !bottom.open || bottom.tab !== "run") return;
		void run.load();
		return run.watch(org.org.id);
	});
	$effect(() => {
		void bench?.path;
		cursor = null;
		picked = null;
	});

	function openProblem(problem: Problem) {
		problemAt = problem.id;
		bench?.show(problem.path, problem.line);
	}

	function openFile(path: string) {
		bench?.open(path);
		browsing = false;
	}

	/** Ask about selection: the lines picked (or the caret's line) with where they are, in Ask's composer. */
	function askAbout(lines?: LineRange & { text: string }) {
		if (!rightPanel || !bench?.path || bench.file?.kind !== "text") return;
		const range = lines ?? picked ?? (cursor ? { from: cursor.line, to: cursor.line } : null);
		if (!range) return notify("Pick the lines to ask about first.");
		const text = lines?.text ?? bench.draft.split("\n").slice(range.from - 1, range.to).join("\n");
		rightPanel.askAbout(selectionQuestion(bench.path, range, text));
	}

	function runTests() {
		if (!testCommand) return;
		bottom.show("terminal");
		termSend = { text: `${testCommand}\r` };
	}

	function compareWithMain(path: string) {
		if (!git) return;
		bottom.show("git");
		git.select("all");
		if (!git.open.has(path)) git.toggleFile(path);
	}

	async function addWorktree(repoId: string) {
		if (!itemContainer || adding) return;
		adding = true;
		try {
			await unwrap(api.POST("/v1/containers/{id}/repos", { params: { path: { id: itemContainer.id } }, body: { repos: [{ repoId, mode: "worktree" }] } }));
			notify("Adding the worktree. It shows here once it is checked out.");
			sources?.refresh();
		} catch (err) {
			notify(errorText(err), "error");
		} finally {
			adding = false;
		}
	}
	let adding = $state(false); // a worktree is being added to the item

	const folders = $derived(bench ? changedFolders(bench.changes) : new Set<string>());
	// A canvas note's file is named for its block (`canvas/blk_….md`): the tree shows the note's title.
	const blockTitles = $derived(session && session.project?.id === project?.id && option?.root.scope === "workspace" ? session.blockIndex : null);
	// The index opens the tabs' documents only when asked to follow the list.
	$effect(() => {
		void session?.sheets?.items;
		if (blockTitles) untrack(() => blockTitles.sync());
	});
	const titleOf = (path: string) => {
		const id = canvasBlockId(path);
		return id ? (blockTitles?.titleOf(id) ?? undefined) : undefined;
	};
	const rows = $derived((bench?.nodes ?? []).map((n): CodeTreeRow => ({ ...n, changed: n.dir && folders.has(n.path), title: n.dir ? undefined : titleOf(n.path) })));
	const itemMd = $derived(item?.bundlePath ? `${item.bundlePath}/item.md` : null);
	const workspaceKey = rootKey({ scope: "workspace" });
	const tabs = $derived.by(() => {
		const open = (bench?.tabs ?? []).map((path) => ({ id: path, title: titleOf(path) ?? path.split("/").pop() ?? path, icon: "file" as const, dirty: path === bench?.path && bench.dirty }));
		// The item's own text, a tab away wherever the page is.
		if (itemMd && !(option?.key === workspaceKey && open.some((t) => t.id === itemMd))) open.push({ id: "item:md", title: "item.md", icon: "file" as const, dirty: false });
		return open;
	});
	// A reference clone reads only, and so does a phone (plan A24).
	const locked = $derived(!!option?.readOnly || phone);
	const runHref = $derived(`/${slug}/${scope}/runs?kind=agent`);
	const crumbs = $derived([...(project ? [{ label: project.name, href: `/${slug}/${scope}` }] : []), { label: "Code", href: base }, ...(bench?.path ? [...bench.path.split("/").slice(0, -1), titleOf(bench.path) ?? bench.path.split("/").pop() ?? ""].map((label) => ({ label })) : [])]);
	const barParts = $derived(bench?.path ? [...(worktreeRepo ? [worktreeRepo.slug] : []), ...bench.path.split("/").slice(0, -1), titleOf(bench.path) ?? bench.path.split("/").pop() ?? ""] : []);

	const columnItem = $derived.by((): ColumnItem | null => {
		if (!itemKey || !item) return null;
		const have = new Set(itemWorktrees.map((r) => r.repoId));
		return {
			key: itemKey,
			worktrees: itemWorktrees.map((r, i) => ({ key: itemRootKeys[i]!, repo: r.slug, branch: r.branch, changed: commit.worktrees?.find((w) => w.repo === r.slug)?.changed ?? (r.dirty || null) })),
			addable: (sources?.repos ?? []).filter((m) => !have.has(m.repo.id)).map((m) => ({ id: m.repo.id, label: m.repo.slug })),
			folder: item.bundlePath ? { href: filesHref(slug, scope, item.bundlePath), name: item.bundlePath.split("/").pop() ?? item.bundlePath, path: item.bundlePath } : null,
			adding,
		};
	});
	const itemCrumbs = $derived(item ? [{ label: org.org?.name ?? slug, href: `/${slug}` }, ...(project ? [{ label: project.name, href: `/${slug}/${scope}` }] : []), { label: "Items", href: `/${slug}/${scope}/items` }, { label: item.key, href: `/${slug}/${scope}/items/${item.key}` }, ...(worktreeRepo ? [{ label: `${worktreeRepo.slug} @ ${worktreeRepo.branch}` }] : [])] : []);
	const presence = $derived(item ? presenceOf(itemContainer, bottom.machine) : null);

	// The status bar (round 3): the caret, indentation, language, the branch's sync and the problems; errors open Problems.
	pageChrome("code", () => {
		const items: StatusbarItem[] = [];
		const text = bench?.path && bench.file?.kind === "text";
		if (text && cursor) items.push({ key: "code.cursor", label: `Ln ${cursor.line}, Col ${cursor.col}` });
		if (text) items.push({ key: "code.indent", label: "Spaces: 2" }, { key: "code.language", label: languageLabel(bench!.path!) });
		if (git?.status) items.push({ key: "code.sync", icon: "refresh", label: `${git.unpushed}↑ ${git.upstreamBehind}↓`, onpress: () => bottom.show("git") });
		if (bench) {
			const { errors, warnings } = problems.counts;
			const open = () => bottom.show("problems");
			items.push({ key: "code.errors", icon: "circle-x", label: `${errors}`, tone: errors ? "err" : undefined, onpress: open }, { key: "code.warnings", icon: "alert", label: `${warnings}`, tone: warnings ? "warn" : undefined, onpress: open });
		}
		return { items };
	});

	function selectTab(id: string) {
		if (id === "item:md" && itemMd) {
			void goto(rootHref(workspaceKey, itemMd));
			return;
		}
		bench?.open(id);
	}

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
<svelte:head><title>{item ? `${item.key} · Code` : `Code · ${project?.name ?? "All projects"}`}</title></svelte:head>

{#snippet trailing()}
	{#if bench?.file?.kind === "text" && /\.(md|markdown)$/i.test(bench.file.path)}
		<ViewRawToggle class="sm" raw={bench.markdownViews.get(bench.root, bench.file.path) === "raw"} onchange={(on) => bench.file && bench.markdownViews.set(bench.root, bench.file.path, on ? "raw" : "preview")} />
	{/if}
	{#if !phone && bench?.file}
		<IconButton label={split ? "Close the split" : "Split right"} size={24} toggle active={split} onclick={() => (split = !split)} data-code-split><Icon name="columns-2" size={14} /></IconButton>
	{/if}
	{#if bench?.path}
		<IconButton label="More" size={24} haspopup="menu" expanded={!!fileMenu} onclick={(e) => (fileMenu = e.currentTarget as HTMLElement)} data-code-file-menu><Icon name="ellipsis" size={14} /></IconButton>
	{/if}
	{#if !bottom.open}
		<IconButton label="Problems, terminal and git" shortcut="⌃`" size={24} onclick={() => bottom.show(problems.counts.errors || phone ? "problems" : "terminal")} data-code-bottom-open><Icon name="terminal" size={14} /></IconButton>
	{/if}
{/snippet}

{#snippet editorOf(target: WorkbenchState, main: boolean)}
	{#if project && option}
		<FileEditor
			bench={target}
			workspaceId={project.id}
			root={option.root}
			{locked}
			view={target.markdownViews.get(target.root, target.path ?? "") ?? "preview"}
			idle="Choose a file in the tree, or press ⌘/Ctrl+P to open one by name."
			onquickopen={() => (bench!.quickOpen = true)}
			onmarkers={(path, found) => problems.setMarkers(path, found)}
			minimap={!phone && !viewport.narrow}
			oncursor={main ? (at) => (cursor = at) : undefined}
			onselectionchange={main ? (range) => (picked = range) : undefined}
			onask={main && rightPanel ? (lines) => askAbout(lines) : undefined}
		/>
	{/if}
{/snippet}

<div class={["code-app", phone && "phone", phone && (browsing ? "browsing" : "reading")]} data-code-app>
	{#if project && bench && option}
		<CodeColumn
			{roots}
			root={option.key}
			rootHref={(key) => rootHref(key)}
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
			onopen={openFile}
			onmessage={(value) => (commit.message = value)}
			oncommit={() => void commit.commit()}
			onworktree={(action, worktree) => worktreeActions.start(action, worktree)}
			item={columnItem}
			onroot={(key) => void goto(rootHref(key))}
			onaddworktree={itemContainer ? (repoId) => void addWorktree(repoId) : undefined}
		/>
	{:else}
		<nav class="p-sm p-c3 pick" aria-label="Projects">
			{#each scopes.projects as p (p.id)}<a class="p-row" href={`/${slug}/${scopeOf(p)}/code`}>{p.name}</a>{/each}
		</nav>
	{/if}
	{#snippet lead()}
		{#if phone && bench}<IconButton label="Files" size={28} onclick={() => (browsing = true)} data-code-back-to-files><Icon name="chevron-left" size={16} /></IconButton>{/if}
		<Breadcrumbs items={crumbs} label="Path" />
	{/snippet}
	{#snippet itemBar()}
		{#if item}
			<CodeItemHead crumbs={itemCrumbs} itemKey={item.key} title={item.title} {presence} pausing={itemCode.pausing} onpause={itemContainer ? () => void itemCode.pause(itemContainer.chatId, notify) : undefined} backHref={`/${slug}/${scope}/items/${item.key}`} />
		{/if}
	{/snippet}
	<PageShell lead={item && !phone ? undefined : lead} bar={item ? itemBar : undefined}>
		{#if project === undefined}
			<div class="p-empty"><div class="p-empty-title">{scopes.error ? "Projects could not be read" : scopes.loaded ? `No project ${scope}` : ""}</div></div>
		{:else if project === null}
			<div class="p-empty"><div class="p-empty-title">Code lives in projects</div><div class="p-empty-text">Pick a project from the column to read and edit its code.</div></div>
		{:else if bench && option}
			{#key bench}
				<div class="editor">
					<DocTabs {tabs} active={bench.path ?? ""} closable onselect={selectTab} onclose={(id) => id !== "item:md" && bench.close(id)} {trailing} />
					{#if bench.path && bench.file?.kind === "text"}
						<CodeBar parts={barParts} {symbol} comments={fileComments} tests={testCommand} onruntests={!phone && worktreeRepo ? runTests : undefined} onask={rightPanel && !phone ? () => askAbout() : undefined} />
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
						{#if second}
							{@const other = second}
							<SplitView sizes={splitSizes} min={[240, 240]} label="Resize the editors" onResize={(sizes) => (splitSizes = sizes)}>
								{#snippet first()}<div class="pane">{@render editorOf(bench, true)}</div>{/snippet}
								{#snippet second()}
									<div class="pane" data-code-split-pane>
										<div class="p-codebar split-head"><span class="p-c3 p-ell">{other.path ?? "No file"}</span><span class="p-right"><IconButton label="Close the split" size={20} onclick={() => (split = false)}><Icon name="x" size="sm" /></IconButton></span></div>
										{@render editorOf(other, false)}
									</div>
								{/snippet}
							</SplitView>
						{:else}
							{@render editorOf(bench, true)}
						{/if}
					</div>
					{#if bottom.open}
						<BottomPanel
							tab={bottom.tab}
							height={bottom.height}
							maximized={bottom.maximized}
							problems={problems.rows.length}
							git={!!git}
							terminal={!phone}
							run={bottom.run}
							onselect={(tab) => bottom.show(tab)}
							onresize={(px) => bottom.resize(px)}
							onmaximize={() => (bottom.maximized = !bottom.maximized)}
							onclose={() => bottom.close()}
						>
							{#snippet body(tab)}
								{#snippet terminal()}
									{#if terminals}
										{@const list = terminals}
										<CodeTerminal {list} title={termTitle} active={bottom.open && (bottom.tab === "terminal" || (bottom.tab === "problems" && sideBySide))} send={termSend} onselect={(key) => (list.active = key)} onadd={() => void list.add().then((err) => err && notify(err, "error"))} />
									{/if}
								{/snippet}
								{#if tab === "problems"}
									{@const fixing = problems.fixing}
									{#if sideBySide}
										<div class="p-bpanel-body" data-code-problems-terminal>
											<div class="cell"><ProblemsPanel rows={problems.rows} fixing={fixing ? { text: fixing.text, href: runHref } : null} active={problemAt} onopen={openProblem} /></div>
											<div class="cell">{@render terminal()}</div>
										</div>
									{:else}
										<ProblemsPanel rows={problems.rows} fixing={fixing ? { text: fixing.text, href: runHref } : null} active={problemAt} onopen={openProblem} />
									{/if}
								{:else if tab === "terminal"}
									{@render terminal()}
								{:else if tab === "run" && bottom.run}
									<div class="run-log" data-code-run={bottom.run.id}>
										{#if run.detail}
											<RunLog lines={run.detail.log.lines} total={run.detail.log.total} height="100%" label="Run #{bottom.run.number} log" />
										{:else}
											<p class="p-sm p-c3 none">{run.error ?? "Reading the run…"}</p>
										{/if}
									</div>
								{:else if tab === "git" && git}
									<GitPanel {git} readOnly={locked} {phone} onopenfile={(path) => bench.open(path)} onmakeitem={session ? () => session.startWork.compose(gitItemRequest(git.source)) : undefined} />
								{/if}
							{/snippet}
						</BottomPanel>
					{/if}
					{#if bench.quickOpen}
						<QuickOpen
							files={bench.view.visible(bench.files)}
							onpick={(path) => {
								bench.quickOpen = false;
								openFile(path);
							}}
							onclose={() => (bench.quickOpen = false)}
						/>
					{/if}
				</div>
			{/key}
		{/if}
	</PageShell>
</div>

{#if fileMenu && bench?.path}
	{@const path = bench.path}
	{@const line = cursor?.line ?? 1}
	<Menu anchor={fileMenu} placement="bottom-end" label="File" onclose={() => (fileMenu = null)} data={{ "data-code-file-actions": path }}>
		<MenuItem icon="save" shortcut="⌘S" disabled={locked || !bench.dirty} onselect={() => void bench.save()}>Save</MenuItem>
		{#if git}<MenuItem icon="git-compare" onselect={() => compareWithMain(path)}>Compare with {git.status?.base ?? "main"}</MenuItem>{/if}
		<MenuItem icon="link" onselect={() => void copyText(lineLink(page.url, path, line)).then((ok) => notify(ok ? `Copied a link to line ${line}` : "The browser did not allow copying", ok ? "default" : "error"))}>Copy link to line {line}</MenuItem>
		{#if files && option}
			<MenuItem icon="folder-tree" onselect={() => void goto(files.fileHref(option.root, path))}>Show in Files</MenuItem>
		{/if}
	</Menu>
{/if}

{#if session}
	<!-- Make item from the branch or its pull request: the one create path (`StartWorkDialog`, `ItemCreate.from`). -->
	<StartWorkDialog dialog={session.startWork} />
{/if}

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
	/* A phone: the column, or the file it opened, the whole width. */
	.code-app.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.code-app.browsing > :global(.p-main),
	.code-app.reading > :global([data-code-column]) {
		display: none;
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
	.monaco,
	.pane {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		height: 100%;
	}
	.monaco > :global(.p-splitview) {
		flex: 1;
		min-height: 0;
	}
	.split-head {
		border-bottom: 1px solid var(--line);
	}
	.p-bpanel-body {
		height: 100%;
	}
	.cell {
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow: auto;
	}
	.run-log {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		height: 100%;
	}
	.none {
		margin: 0;
		padding: var(--s2) var(--s3);
	}
</style>
