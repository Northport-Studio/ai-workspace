<script lang="ts">
	import DiffFile, { type DiffFileStatus } from "#lib/code/DiffFile.svelte";
	import { plural } from "@yard/shared";
	import ConflictNotice from "./ConflictNotice.svelte";
	import PushToMain from "./PushToMain.svelte";

	/*
	 * Changes, only git (the report and pictures are on Overview): the numbered repositories, the branches of a stack, then
	 * the checks, how much changed on which branch and which changes show (Uncommitted, Last commit, Branch), how many are
	 * viewed, Fold all and Next file (J), and the files' diffs, each with Viewed. "Commits and files" opens the picker of
	 * every commit and the file list (Changed or All files) beside them. Offline it says why nothing loads and what to do.
	 * Everything comes from `ChangesSystem` and `WorktreeGit`.
	 */
	import { tick } from "svelte";
	import { BranchesPanel, Button, CommitBox, CommitPicker, ConfirmDialog, DiffLines, DiffThread, GitActionBar, GitOperationDialog, Icon, ProofChecks, RepoCards, ReviewerStatus, Segmented, Select, Spinner, ViewState } from "@yard/shared/ui";
	import ChangedFilesTree from "#lib/code/ChangedFilesTree.svelte";
	import ConflictEditor from "#lib/code/ConflictEditor.svelte";
	import { hunkOf } from "#lib/code/diff.ts";
	import type { DiffAnchor } from "./diff-review.svelte.ts";
	import type { CommentThread as Thread } from "#lib/comments/comments.svelte.ts";
	import type { GitFileChange } from "#lib/code/git.svelte.ts";
	import { filesToResolve } from "#lib/code/resolve-files.ts";
	import { operationName } from "#lib/container/git-ladder.ts";
	import type { Hotkey } from "#lib/hotkeys.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { ProjectPage } from "./project.svelte.ts";

	interface Props {
		project: ProjectPage;
		/** Adds the tab's keys to the app's hotkeys; returns what takes them away. */
		register: (rows: Hotkey[]) => () => void;
	}

	let { project, register }: Props = $props();
	// svelte-ignore state_referenced_locally
	project.changes.follow();
	const changes = $derived(project.changes);
	const container = $derived(project.container!);
	const git = $derived(changes.git);
	const repo = $derived(changes.current);
	const uncommitted = $derived(git?.selected === "uncommitted");
	const readOnly = $derived(!project.canEdit || project.offline);
	const statusOf = (file: GitFileChange): DiffFileStatus => (file.status === "U" ? "A" : file.status);
	/** A merge half done with conflicts: the editor that resolves them by hand takes the place of the diff. */
	const byHand = $derived(!!git && !readOnly && git.canResolveByHand);
	$effect(() => {
		if (git && byHand) git.manual.sync(git.conflicted);
	});
	/** "Resolve manually": the base is merged in with its conflicts kept, and the editor opens on them. */
	async function resolveByHand() {
		if (!git) return;
		finishing = false;
		await git.resolveByHand();
	}

	const commitOptions = $derived(
		git
			? [
					...(git.dirty ? [{ value: "uncommitted", label: `Uncommitted (${git.dirty})` }] : []),
					{ value: "all", label: `All changes, ${plural(git.commitItems.length, "commit")}` },
					...git.commitItems.map((commit) => ({ value: commit.sha, label: `${commit.short} ${commit.message}`, hint: commit.when })),
				]
			: [],
	);
	const heading = $derived.by(() => {
		if (!git) return "";
		if (uncommitted) return "Uncommitted";
		if (git.selected === "all") return `All changes committed since ${git.baseLabel}`;
		const span = git.span;
		if (span.length) return `${span.length} commits · ${span[span.length - 1]!.short}..${span[0]!.short}`;
		return git.commits.find((commit) => commit.sha === git.selected)?.message ?? "Commit";
	});

	// The checks, and the pull request with them.
	const checks = $derived.by(() => {
		const pr = git?.pr ?? repo?.pr;
		if (!pr) return changes.checks;
		const conflicting = git?.mergeable === "conflicting";
		const word = pr.state === "merged" ? "merged" : pr.state === "closed" ? "closed" : conflicting ? "conflicts" : git?.mergeable === "mergeable" ? "no conflicts" : "open";
		return [...changes.checks, { id: "pr", label: "Pull request", state: conflicting || pr.state === "closed" ? ("failed" as const) : ("passed" as const), note: `#${pr.number}, ${word}`, href: pr.url }];
	});
	const added = $derived((git?.files ?? []).reduce((sum, file) => sum + file.additions, 0));
	const removed = $derived((git?.files ?? []).reduce((sum, file) => sum + file.deletions, 0));
	// What the diff shows: what is not committed yet, the last commit, or the whole branch; another commit picked from the list.
	const scope = $derived(git ? (git.selected.startsWith("range:") ? "all" : git.selected) : "all");
	const scopes = $derived.by(() => {
		if (!git) return [];
		const last = git.commitItems[0];
		const items = [...(git.dirty ? [{ value: "uncommitted", label: `Uncommitted ${git.dirty}` }] : []), ...(last ? [{ value: last.sha, label: "Last commit" }] : []), { value: "all", label: "Branch" }];
		const picked = git.commitItems.find((commit) => commit.sha === scope);
		return picked && !items.some((item) => item.value === scope) ? [...items, { value: picked.sha, label: picked.short }] : items;
	});

	/** The file last opened: Next file goes on from it. */
	let current = $state<string | null>(null); // ui-state: the file last opened here
	async function showNext() {
		const next = changes.nextFile(current);
		if (!next) return;
		current = next;
		await tick();
		body?.querySelector(`[data-git-diff] [data-file-path="${CSS.escape(next)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
	}
	$effect(() =>
		register([
			{ keys: "J", label: "Next file", group: "Changes", when: () => (git?.files.length ?? 0) > 1, run: () => void showNext() },
			{ keys: "V", label: "Mark the file viewed", group: "Changes", when: () => !!current, run: () => void (current && changes.toggleViewed(current)) },
		]),
	);

	// Comments on diff lines, and Send to the agent.
	const review = $derived(project.diffReview);
	$effect(() => review?.start());
	const toSend = $derived(review && repo && git ? review.toSendIn(repo.slug, git.files.map((file) => file.path)) : []);
	// Open threads already with the agent and not answered since: left out of Send N, and said so.
	const sentBefore = $derived(review && repo && git ? review.sentIn(repo.slug, git.files.map((file) => file.path)).length : 0);

	let body = $state<HTMLDivElement>(); // ui-state: the body's element
	let confirming = $state<{ kind: "merge" } | { kind: "discard"; path: string } | { kind: "hunk"; path: string; hunk: number; row: number; lines: string } | null>(null); // ui-state: the confirmation that is open
	/** The hunk band whose revert runs: its button spins. */
	let revertRow = $state<{ path: string; row: number } | null>(null); // ui-state: a revert is under way
	let finishing = $state(false); // ui-state: a merge is under way
	let sending = $state(false); // ui-state: a send is under way

	async function reveal(path: string) {
		if (!git) return;
		if (changes.filesMode === "all" && !git.files.some((file) => file.path === path)) return void project.openFile(path, repo?.slug);
		if (!git.open.has(path)) git.toggleFile(path);
		await tick();
		body?.querySelector(`[data-git-diff] [data-file-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "nearest" });
	}

	const resolving = $derived(!!repo && project.containers.resolving[container.id] === repo.slug);
	async function resolve() {
		if (!git || !repo || sending) return;
		sending = true;
		// The chat shown now is where the agent is asked, even if another tab is opened while the base is fetched.
		const chatId = project.session.chatToAsk(container.id);
		try {
			const inProgress = git.operation !== null;
			const files = await filesToResolve({ inProgress, conflicted: git.conflicted, fetch: () => git.fetch(true), conflicts: () => git.loadConflicts() });
			if (!files) return;
			if (await project.session.resolveWithAgent(container.id, repo, files, inProgress, { workspaceId: container.workspaceId, container: container.slug }, chatId)) finishing = false;
		} finally {
			sending = false;
		}
	}

	/** The worktree's own next step, for a project not done yet: done projects have it in the next-step bar too. */
	function act() {
		switch (git?.action) {
			case "finish":
				finishing = true;
				return;
			case "resolve":
				return void resolve();
			case "push":
				return void git.push();
			case "pr":
				return void git.openPr();
			case "merge":
				confirming = { kind: "merge" };
		}
	}

	function confirm() {
		const what = confirming;
		confirming = null;
		if (what?.kind === "merge") void git?.merge();
		else if (what?.kind === "discard") void git?.discard(what.path);
		else if (what?.kind === "hunk" && git) {
			revertRow = { path: what.path, row: what.row };
			void git.revertHunk(what.path, what.hunk).finally(() => (revertRow = null));
		}
	}
	/** "Revert this change" on the band at `row` of a file's diff: asked first, as Discard is. */
	function askRevert(path: string, lines: { type: string; text?: string }[], row: number) {
		const words = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(lines[row]?.text ?? "");
		const start = Number(words?.[1] ?? 0);
		const count = words?.[2] === undefined ? 1 : Number(words[2]);
		confirming = { kind: "hunk", path, hunk: hunkOf(lines as never, row), row, lines: count <= 1 ? `line ${start}` : `lines ${start} to ${start + count - 1}` };
	}

	/*
	 * Push for this worktree alone, in its bar: a done project's header pushes every repository at once, and the toolbar
	 * below offers Push only as the next step of a project still working. Left out where the toolbar already has it.
	 */
	const barPush = $derived(!!git && !readOnly && !resolving && !git.operation && git.unpushed > 0 && !(git.action === "push" && container.status !== "done"));
	const barStatus = $derived(resolving ? { text: "Resolving conflicts…", tone: "accent" as const } : git?.operation ? { text: `A ${operationName(git.operation)} is half done${git.conflicted.length ? `, ${git.conflicted.length} in conflict` : ""}`, tone: "amber" as const } : null);
	const repoFileRef = (path: string) => ({ kind: "file" as const, id: `${repo?.repoId}:${path}`, label: path.split("/").pop() ?? path, repo: { repoId: repo?.repoId ?? "", path } });
</script>

<div class="flex min-w-0 flex-col" data-changes-selected={repo?.slug}>
	{#if changes.cards.length > 1}
		<RepoCards items={changes.cards} selected={repo?.linkId ?? null} readonly={readOnly} onselect={(id) => (changes.picked = id)} onreorder={(ids) => void changes.reorder(ids)} />
	{/if}

	{#if changes.branches.length > 1 && repo}
		<BranchesPanel repo={changes.chain[0]!.repoSlug} rows={changes.branches} autoRebase={changes.autoRebase} readonly={readOnly} ontoggle={(on) => void changes.setAutoRebase(on)} />
	{/if}

	{#if changes.removed.length && !project.offline}
		<ul class="m-0 flex list-none flex-col border-b border-line px-5 py-2 max-sm:px-4" data-changes-removed>
			{#each changes.removed as gone (gone.linkId)}
				<li class="flex min-h-9 flex-wrap items-center gap-x-2 text-(length:--text-sm)/(--lh)" data-worktree={gone.slug}>
					<Icon name="git-branch" size={14} class="text-(--text-2)" />
					<span class="min-w-0 flex-1 truncate"><span class="font-mono">{gone.branch}</span>, worktree removed</span>
					{#if gone.additions || gone.deletions}<span class="font-mono"><span class="text-ok-text">+{gone.additions}</span> <span class="text-danger-text">-{gone.deletions}</span></span>{/if}
					{#if gone.pr}<a href={gone.pr.url} target="_blank" rel="noopener noreferrer" class="text-accent-text underline underline-offset-2" data-git-pr={gone.pr.state}>PR #{gone.pr.number} {gone.pr.state === "merged" ? "Merged" : gone.pr.state === "closed" ? "Closed" : "Open"}</a>{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if changes.pushToMain.repos.length && !project.offline}
		{@const push = changes.pushToMain}
		<PushToMain repos={push.repos} commits={push.commits} errors={push.errors} refused={push.refused} pushing={push.pushing} moving={push.moving} readonly={readOnly} onpush={(one) => void push.push(one)} onmove={(one) => void push.move(one)} />
	{/if}

	<!-- Offline it is "ready": the card below says why nothing loads, so there is no second banner. -->
	<ViewState viewState={project.offline ? "ready" : !repo && !changes.removed.length && !changes.pushToMain.repos.length ? "empty" : "ready"} size="sm" emptyTitle="No worktree" emptyText="Nothing here changes code: this project has no repository of its own." offlineText="The computer is offline. This is the project as it was last known; worktrees can be read again when it is back." runnerName={project.session.workspace?.runner?.name}>
		{#snippet children()}
			{#if project.offline}
				{@const saved = container.repos.filter((one) => one.mode === "worktree")}
				{@const runner = project.session.workspace?.runner?.name ?? "the computer"}
				<div class="flex min-w-0 flex-col gap-3 px-6 py-4 max-sm:px-4">
					<ProofChecks checks={changes.checks} />
					<section class="flex flex-col gap-3 rounded-(--r-3) border border-line bg-(--panel) p-4" aria-labelledby="changes-offline" data-changes-offline>
						<h3 id="changes-offline" class="m-0 text-(length:--text-md)/(--lh) font-bold">Changes can't load while the computer is offline</h3>
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{saved.length === 1 ? `The branch has ${plural(saved[0]!.commits, "commit")}, +${saved[0]!.additions} −${saved[0]!.deletions}.` : `The ${saved.length} branches keep their changes.`} They show here again when <span class="font-mono">{runner}</span> is back, or when you move the project to another computer.</p>
						<div class="flex flex-wrap items-center gap-2">
							{#if project.session.isOwner}<Button variant="secondary" onclick={() => void openSettings("runner")}>Move to another computer</Button>{/if}
							{#if saved[0]}{@const first = saved[0]}<Button variant="ghost" href={first.pr?.url ?? `https://github.com/${first.fullName}/tree/${first.branch}`} external>Open the branch on GitHub</Button>{/if}
						</div>
						<ul class="m-0 flex list-none flex-col p-0" data-changes-saved>
							{#each saved as one (one.linkId)}
								<li class="flex min-h-9 items-center gap-2 text-(length:--text-sm)/(--lh)" data-changes-saved-repo={one.slug}><Icon name="git-branch" size={14} class="text-(--text-2)" /><span class="min-w-0 flex-1 truncate font-mono">{one.branch}</span><span class="font-mono"><span class="text-ok-text">+{one.additions}</span> <span class="text-danger-text">−{one.deletions}</span></span><span class="text-(--text-2)">{plural(one.commits, "commit")}</span></li>
							{/each}
						</ul>
					</section>
				</div>
			{:else if git && repo}
				<div data-worktree={repo.slug} data-git-selected={git.selected} data-git-step={git.step}>
					<GitActionBar
						base={git.baseLabel}
						ahead={git.aheadBase}
						behind={git.behindBase}
						changed={git.dirty}
						upstreamBehind={git.upstreamBehind}
						pr={git.pr?.state === "open" ? { number: git.pr.number, url: git.pr.url, state: git.pr.state, mergeable: git.mergeable } : null}
						status={barStatus?.text}
						statusTone={barStatus?.tone}
						busy={git.busy === "fetch" || git.busy === "pull" || git.busy === "update" || (git.busy === "push" && barPush) ? git.busy : git.busy || resolving ? "primary" : null}
						readonly={readOnly}
						onfetch={() => void git.fetch()}
						onpull={() => void git.pull()}
						onupdate={git.operation ? undefined : () => void git.update()}
						onpush={barPush ? () => void git.push() : undefined}
						unpushed={git.unpushed}
					/>
					{#if git.operation}
						<div class="flex flex-wrap items-center gap-2 border-b border-line bg-warn-bg px-5 py-2 text-(length:--text-sm)/(--lh) max-sm:px-4" data-git-operation={git.operation}>
							<span class="min-w-0 flex-1">{git.commitRefused}</span>
							{#if !readOnly}<Button size="sm" variant="secondary" onclick={() => (finishing = true)}>Finish or abort…</Button>{/if}
						</div>
					{/if}
					{#if git.conflicts && (git.conflicts.loading || git.conflicts.files.length > 0 || git.mergeable === "conflicting") && !git.operation && container.status !== "done"}
						<div class="border-b border-line bg-bg-subtle px-5 py-2 max-sm:px-4">
							<ConflictNotice title={git.pr?.state === "open" && git.mergeable === "conflicting" ? `#${git.pr.number} conflicts with ${git.baseLabel}` : `${git.baseLabel} conflicts with this branch`} files={git.conflicts.files} loading={git.conflicts.loading} {resolving} busy={sending} manualBusy={git.busy === "manual"} readonly={readOnly} onresolve={() => void resolve()} onmanual={() => void resolveByHand()} />
						</div>
					{/if}
					{#if byHand}
						<ConflictEditor merge={git.manual} branch={repo.branch} base={git.baseLabel} aborting={git.busy === "abort"} onabort={() => void git.abort()} phone={project.phone} />
					{:else}
					<div bind:this={body} class={["grid min-w-0", changes.listOpen && !project.phone ? "grid-cols-[256px_minmax(0,1fr)]" : "grid-cols-1"]}>
						{#if project.phone && changes.listOpen}
							<div class="flex flex-col gap-2 border-b border-line p-3" data-git-pickers>
								{#if !git.loaded}
									<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Reading the worktree…</div>
								{:else}
									<Select label="Commit" hideLabel full value={git.selected.startsWith("range:") ? "all" : git.selected} options={commitOptions} onchange={(value) => git.select(value)} />
									{#if git.files.length}
										<Select label="Changed file" hideLabel full placeholder={plural(git.files.length, "changed file")} value="" options={git.files.map((file) => ({ value: file.path, label: file.path }))} onchange={(path) => void reveal(path)} />
									{/if}
								{/if}
							</div>
						{:else if changes.listOpen}
							<div class="min-w-0 border-r border-line p-2" data-changes-side>
								{#if !git.loaded}
									<div class="flex items-center gap-2 px-2 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Reading the worktree…</div>
								{:else}
									<h3 class="m-0 px-2 pb-1 pt-1 text-(length:--text-sm)/(--lh) font-bold text-fg">Changes</h3>
									<CommitPicker repoId={repo.repoId} commits={git.commitItems} selected={git.selected} dirtyCount={git.dirty} onselect={(value, extend) => git.select(value, extend)} />
									<div class="mt-3 flex items-center gap-2 px-2 pb-1" data-changes-files-head>
										<h3 class="m-0 min-w-0 flex-1 text-(length:--text-sm)/(--lh) font-bold text-fg">Files</h3>
										<Segmented label="Which files" items={[{ value: "changed", label: "Changed" }, { value: "all", label: "All files" }]} value={changes.filesMode} onchange={(value) => changes.setFilesMode(value as "changed" | "all")} />
									</div>
									<div data-changed-files={changes.filesMode}>
										{#if changes.filesMode === "all"}
											{#if changes.allFilesError}
												<p class="m-0 px-2 text-(length:--text-sm)/(--lh) text-danger-text">{changes.allFilesError}</p>
											{:else if changes.allFiles}
												<ChangedFilesTree fileRef={repoFileRef} files={changes.allFiles as GitFileChange[]} onselect={(path) => void reveal(path)} />
											{:else}
												<div class="flex items-center gap-2 px-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Listing the files…</div>
											{/if}
										{:else if git.files.length}
											<ChangedFilesTree fileRef={repoFileRef} files={git.files} onselect={(path) => void reveal(path)} />
										{:else}
											<p class="m-0 px-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{git.filesLoading ? "Loading…" : "No changed files here."}</p>
										{/if}
									</div>
								{/if}
							</div>
						{/if}
						<div class="flex min-w-0 flex-col gap-3 px-6 py-4 max-sm:px-4" data-git-diff>
							<ProofChecks checks={checks} />
							<div class="flex min-w-0 flex-wrap items-center gap-2" data-changes-summary>
								<span class="flex min-w-[min(100%,232px)] flex-1 flex-col">
									<b class="truncate text-(length:--text-md)/(--lh) font-bold">{plural(git.files.length, "file")} changed <span class="font-mono text-(length:--text-sm)/(--lh) font-normal"><span class="text-ok-text">+{added}</span> <span class="text-danger-text">−{removed}</span></span></b>
									<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">on <span class="font-mono">{repo.branch}</span></span>
								</span>
								{#if scopes.length > 1}<Segmented label="Which changes" items={scopes} value={scope} onchange={(value) => git.select(value)} />{/if}
							</div>
							<div class="flex min-h-8 min-w-0 flex-wrap items-center gap-2" data-changes-toolbar>
								{#if git.files.length}<span class="text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden" data-changes-viewed>{changes.viewedCount} of {git.files.length} viewed</span>{/if}
								{#if container.review}<ReviewerStatus state={container.review.state} agent={container.review.agent} comments={container.review.comments} summary={container.review.summary} error={container.review.error} />{/if}
								{#if review && toSend.length && !readOnly}
									<span class="flex" data-diff-send-all><Button size="xs" variant="secondary" loading={review.sending === `all:${repo.slug}`} onclick={() => void review.sendAll(repo.slug, git.files.map((file) => file.path))}><Icon name="message-square" size={14} />Send {plural(toSend.length, "comment")} to {review.agent}</Button></span>
								{/if}
								{#if review && sentBefore}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-diff-sent-before>{sentBefore} sent to {review.agent}, not answered yet</span>{/if}
								<span class={["min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)", !changes.selectedCommit && "sr-only"]} data-git-heading>{heading}</span>
								{#if changes.selectedCommit && !readOnly}
									<span class="flex" data-commit-revert><Button size="sm" variant="secondary" loading={git.busy === "revert"} onclick={() => { const commit = changes.selectedCommit!; changes.reverting = { sha: commit.sha, short: commit.short, message: commit.message }; }}>Revert commit</Button></span>
								{/if}
								{#if (git.pr ?? repo.pr)}{@const pr = git.pr ?? repo.pr!}<a href={pr.url} target="_blank" rel="noopener noreferrer" class="text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2" data-git-pr={pr.state}>PR #{pr.number} {pr.state === "merged" ? "Merged" : pr.state === "closed" ? "Closed" : "Open"}</a>{/if}
								<!-- A done project's header carries its next step (Push branch, Open PRs, Merge): it is not offered twice. -->
								{#if !readOnly && !resolving && (git.action === "finish" || git.action === "resolve" || ((git.action === "push" || git.action === "pr" || git.action === "merge") && container.status !== "done"))}
									<span class="flex" data-git-action={git.action}><Button size="sm" variant="secondary" loading={git.busy === git.action || (git.action === "resolve" && sending)} disabled={git.busy !== null || sending} onclick={() => void act()}>{git.action === "resolve" && sending ? "Resolving…" : git.actionLabel}</Button></span>
									{#if git.action === "resolve" && !git.operation}<span class="flex" data-git-resolve-manual><Button size="sm" variant="ghost" loading={git.busy === "manual"} disabled={git.busy !== null || sending} onclick={() => void resolveByHand()}>Resolve manually</Button></span>{/if}
								{/if}
								<span class="flex-1"></span>
								<span class="flex" data-changes-list-toggle><Button variant="ghost" size="sm" expanded={changes.listOpen} haspopup="listbox" onclick={() => (changes.listOpen = !changes.listOpen)}>{changes.listOpen ? "Hide" : "Show"} commits and files</Button></span>
								{#if git.open.size}<span class="flex max-sm:hidden"><Button variant="ghost" size="sm" onclick={changes.foldAll}>Fold all</Button></span>{/if}
								{#if git.files.length > 1}<Button variant="ghost" size="sm" label="Next file (J)" onclick={() => void showNext()}>Next file<kbd class="ml-1 rounded-(--r-2) border border-line-strong px-1 font-sans text-(length:--text-sm)/(--lh) max-sm:hidden">J</kbd></Button>{/if}
							</div>
							{#if git.error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text">{git.error}</p>{/if}
							{#if uncommitted && !readOnly}
								<CommitBox message={git.message} busy={git.busy === "commit"} disabled={git.dirty === 0 || !!git.operation} oninput={(value) => (git.message = value)} oncommit={() => void git.commit()} />
							{/if}
							{#each git.files as file (file.path)}
								{@const diff = git.diffs.get(file.path)}
								<div data-file-path={file.path}>
									<DiffFile path={file.path} status={statusOf(file)} additions={file.additions} deletions={file.deletions} open={git.open.has(file.path)} loading={diff?.loading ?? false} viewed={changes.isViewed(file.path)} onviewed={() => changes.toggleViewed(file.path)} ontoggle={() => ((current = file.path), git.toggleFile(file.path))} ondiscard={uncommitted && !readOnly && !git.operation ? () => (confirming = { kind: "discard", path: file.path }) : undefined} comments={review?.openCount(repo.slug, file.path) ?? 0}>
										{#if diff?.error}
											<p class="m-0 px-3 py-2.5 text-(length:--text-sm)/(--lh) text-danger-text">{diff.error}</p>
										{:else if file.binary}
											<p class="m-0 px-3 py-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)">Binary file</p>
										{:else if diff && !diff.loading}
											{#if diff.lines.length}
												{@const rows = git.rowsOf(file.path, diff.lines)}
												{@const placed = review?.place(repo.slug, file.path, diff.lines)}
												<!-- Each line stays one row, on a phone too, so the code keeps its shape: a long one scrolls sideways within the block. -->
												<DiffLines
													lines={rows}
													numbers
													newOnly={project.phone}
													maxHeight={420}
													oncomment={review && !readOnly ? (i) => review.compose(repo.slug, file.path, rows[i]!) : undefined}
													onrevert={!readOnly && !git.operation && !file.binary ? (i) => askRevert(file.path, diff.lines, i) : undefined}
													reverting={revertRow?.path === file.path ? revertRow.row : revertRow ? -1 : null}
												>
													{#snippet below(i)}
														{#each placed?.at.get(i) ?? [] as thread (thread.id)}{@render lineThread(thread, false)}{/each}
														{#if review?.composingAt(repo.slug, file.path, rows[i]!)}{@render newThread(review.composing!)}{/if}
													{/snippet}
												</DiffLines>
												{#if placed?.outdated.length}
													<div class="flex flex-col border-t border-line pt-2" data-diff-outdated>
														<span class="px-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{plural(placed.outdated.length, "comment")} on lines no longer in this diff</span>
														{#each placed.outdated as thread (thread.id)}{@render lineThread(thread, true)}{/each}
													</div>
												{/if}
												{#if rows.length < diff.lines.length}
													<div class="flex items-center gap-2.5 border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-diff-budget>
														<span class="flex-1">Showing {rows.length} of {diff.lines.length} lines.</span>
														<Button size="sm" variant="secondary" onclick={() => git.showAll(file.path)}>Show the remaining {diff.lines.length - rows.length}</Button>
													</div>
												{/if}
											{:else}
												<p class="m-0 px-3 py-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)">No text changes.</p>
											{/if}
											{#if diff.truncated}<p class="m-0 border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Large diff: only its first part is shown.</p>{/if}
										{/if}
									</DiffFile>
								</div>
							{:else}
								{#if git.filesLoading || !git.loaded}
									<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Loading changes…</div>
								{:else}
									<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-git-nothing>{git.selected === "all" ? (git.dirty ? "Nothing committed yet: what changed is under Uncommitted." : "No changes on this branch yet.") : "No changes."}</span>
								{/if}
							{/each}
						</div>
					</div>
					{/if}
				</div>
			{/if}
		{/snippet}
	</ViewState>
</div>

{#snippet lineThread(thread: Thread, outdated: boolean)}
	{#if review}
		{@const anchor = thread.anchor as DiffAnchor}
		<DiffThread
			title={review.titleOf(thread as never)}
			comments={review.items(thread)}
			resolved={thread.resolved}
			{outdated}
			quote={anchor.quote}
			canWrite={!readOnly}
			agent={review.agent}
			onsend={readOnly ? undefined : () => void review.send(thread as never)}
			sending={review.sending === thread.id}
			sent={review.sentLabel(thread)}
			resolvedLabel={review.resolvedLabel(thread)}
			onresolve={(resolved) => void review.resolve(thread.id, resolved)}
			replying={review.replying === thread.id}
			onreplying={(open) => (review.replying = open ? thread.id : null)}
			draft={review.comments.drafts[thread.id] ?? ""}
			busy={review.comments.busy?.endsWith(thread.id) ?? false}
			ondraft={(text) => (review.comments.drafts = { ...review.comments.drafts, [thread.id]: text })}
			onreply={() => void review.answer(thread.id)}
			ondelete={(id) => void review.remove(id)}
			mentions={review.mentions}
		/>
	{/if}
{/snippet}

{#snippet newThread(anchor: DiffAnchor)}
	{#if review}
		{@const key = review.composeKey}
		<DiffThread
			title={`Comment on ${anchor.side === "old" ? "removed " : ""}line ${anchor.line}`}
			comments={[]}
			canWrite
			replying
			onreplying={() => (review.composing = null)}
			draft={review.comments.drafts[key] ?? ""}
			busy={review.comments.busy === `start:${key}`}
			ondraft={(text) => (review.comments.drafts = { ...review.comments.drafts, [key]: text })}
			onreply={() => void review.submit()}
			mentions={review.mentions}
		/>
	{/if}
{/snippet}

{#if finishing && git?.operation}
	<GitOperationDialog repo={repo?.slug ?? ""} operation={operationName(git.operation)} files={git.conflicted} busy={sending ? "resolve" : git.busy === "abort" ? "abort" : null} onresolve={() => void resolve()} onmanual={git.canResolveByHand ? () => (finishing = false) : undefined} onabort={() => void git.abort().then((ok) => { if (ok) finishing = false; })} onclose={() => (finishing = false)} />
{/if}
{#if confirming?.kind === "merge"}
	<ConfirmDialog title={`Merge pull request #${git?.pr?.number ?? ""}?`} body={`Squashes ${repo?.branch} into ${repo?.base.replace(/^origin\//, "")} on ${repo?.fullName}, as you.`} confirmLabel="Merge pull request" onconfirm={confirm} oncancel={() => (confirming = null)} />
{:else if confirming?.kind === "hunk"}
	<ConfirmDialog title="Revert this change?" body={uncommitted ? `Takes ${confirming.lines} of ${confirming.path} back to how they were. The change was not committed, so this cannot be undone.` : `Takes ${confirming.lines} of ${confirming.path} back to how they were before this change, in the worktree. Nothing is committed: commit it, or discard it to bring the change back.`} confirmLabel="Revert this change" tone="danger" onconfirm={confirm} oncancel={() => (confirming = null)} />
{:else if confirming?.kind === "discard"}
	<ConfirmDialog title="Discard this change?" body={`${confirming.path} goes back to the last commit. This cannot be undone.`} confirmLabel="Discard" tone="danger" onconfirm={confirm} oncancel={() => (confirming = null)} />
{/if}
{#if changes.pushToMain.asking}
	{@const asked = changes.pushToMain.asking}
	<ConfirmDialog title={`Push to ${asked.branch}?`} body={`This workspace asks before merging to main. The commits listed go to ${asked.branch} on GitHub, as you, without a pull request.`} confirmLabel={`Push to ${asked.branch}`} onconfirm={changes.pushToMain.confirm} oncancel={changes.pushToMain.cancel} />
{/if}
{#if changes.reverting}
	<ConfirmDialog title={`Revert ${changes.reverting.short}?`} body={`Adds a commit that undoes “${changes.reverting.message}”. Nothing is rewritten.`} confirmLabel="Revert commit" onconfirm={() => void changes.confirmRevert()} oncancel={() => (changes.reverting = null)} />
{/if}
