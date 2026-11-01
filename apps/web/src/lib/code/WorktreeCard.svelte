<script lang="ts">
	/* One worktree in the git view: the card, its commits and the diff of what is selected. */
	import { tick, untrack } from "svelte";
	import { Button, CommitBox, CommitList, ConfirmDialog, ConflictCard, cx, DiffFileCard, DiffLines, GitActionBar, GitCard, GitOperationDialog, Select, Spinner, type DiffFileStatus } from "@yard/shared/ui";
	import { operationName } from "#lib/container/git-ladder.ts";
	import ChangedFilesTree from "./ChangedFilesTree.svelte";
	import { collapsedWorktrees } from "./collapsed.svelte.ts";
	import { WorktreeGit, type GitFileChange } from "./git.svelte.ts";
	import { filesToResolve } from "./resolve-files.ts";
	import "./highlight.css";
	import type { ContainerRepo } from "./sources.svelte.ts";

	interface Props {
		workspaceId: string;
		container: { slug: string; title: string };
		repo: ContainerRepo;
		readOnly: boolean;
		toast?: (text: string, tone?: "default" | "error") => void;
		/** The agent is resolving this worktree's conflicts right now. */
		resolving?: boolean;
		/** "Resolve with the agent": the base was fetched; the page sends the agent its instructions. Resolves to whether it was sent. */
		onresolve?: (input: { repo: ContainerRepo; files: string[]; inProgress: boolean }) => Promise<boolean>;
		/** A phone: the commit list and the changed files become two pickers above the diff, which shows only new line numbers. */
		compact?: boolean;
	}

	let { workspaceId, container, repo, readOnly, toast, resolving = false, onresolve, compact = false }: Props = $props();

	const git = untrack(() => new WorktreeGit({ workspaceId, container, repo, toast }));
	const collapseKey = $derived(collapsedWorktrees.key(workspaceId, container.slug, repo.slug));
	const collapsed = $derived(collapsedWorktrees.has(collapseKey));
	// Git is read only while the worktree is expanded; expanding it again reads it afresh.
	$effect(() => {
		if (!collapsed) return untrack(() => git.start());
	});
	const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
	/** The commit picker of the compact form: what the commit list offers. */
	const commitOptions = $derived([
		...(git.dirty ? [{ value: "uncommitted", label: `Uncommitted changes (${git.dirty})` }] : []),
		{ value: "all", label: `All changes, ${plural(git.commitItems.length, "commit")}` },
		...git.commitItems.map((commit) => ({ value: commit.sha, label: `${commit.short} ${commit.message}`, hint: commit.when })),
	]);
	// Collapsed, git is not read: the header follows what the project knows, which stays live.
	const summary = $derived([plural(repo.dirty, "changed file"), ...(repo.commits ? [plural(repo.commits, "commit")] : [])].join(", "));

	/** Below this width the commit list sits above the diff instead of beside it. */
	const NARROW = 640;
	let width = $state(0);
	let body = $state<HTMLDivElement>();
	let confirming = $state<{ kind: "merge" } | { kind: "discard"; path: string } | null>(null);
	/** The dialog for a merge or rebase left half done. */
	let finishing = $state(false);
	let sending = $state(false);

	/** Fetches the base, so the agent merges what is on GitHub now, then hands the agent its instructions. */
	async function resolve() {
		if (!onresolve || sending) return;
		sending = true;
		try {
			const inProgress = git.operation !== null;
			// The fetch may move the base: the list is read again after it, not taken from before.
			const files = await filesToResolve({ inProgress, conflicted: git.conflicted, fetch: () => git.fetch(true), conflicts: () => git.loadConflicts() });
			if (!files) return;
			if (await onresolve({ repo, files, inProgress })) finishing = false;
		} finally {
			sending = false;
		}
	}

	async function abort() {
		if (await git.abort()) finishing = false;
	}

	// The agent's turn ended: what it left behind is read again.
	let wasResolving = false;
	$effect(() => {
		if (wasResolving && !resolving) untrack(() => git.refreshSoon());
		wasResolving = resolving;
	});

	const barStatus = $derived(
		resolving ? { text: "Resolving conflicts…", tone: "accent" as const } : git.operation ? { text: `A ${operationName(git.operation)} is half done${git.conflicted.length ? `, ${git.conflicted.length} in conflict` : ""}`, tone: "amber" as const } : null,
	);

	const statusOf = (file: GitFileChange): DiffFileStatus => (file.status === "U" ? "A" : file.status);
	const uncommitted = $derived(git.selected === "uncommitted");
	const heading = $derived.by(() => {
		if (uncommitted) return "Uncommitted changes";
		if (git.selected === "all") return `All changes since ${git.base}`;
		const span = git.span;
		// A span, newest first: "3 commits · oldest..newest".
		if (span.length) return `${span.length} commits · ${span[span.length - 1]!.short}..${span[0]!.short}`;
		return git.commits.find((commit) => commit.sha === git.selected)?.message ?? "Commit";
	});

	/** Opens a file's diff from the changed-files tree and scrolls to it. */
	async function reveal(path: string) {
		if (!git.open.has(path)) git.toggleFile(path);
		await tick();
		body?.querySelector(`[data-git-diff] [data-file-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "nearest" });
	}

	async function act() {
		switch (git.action) {
			case "finish":
				finishing = true;
				return;
			case "resolve":
				return void resolve();
			case "commit":
				git.select("uncommitted");
				await tick();
				body?.querySelector("textarea")?.focus();
				return;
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
		if (what?.kind === "merge") void git.merge();
		else if (what?.kind === "discard") void git.discard(what.path);
	}
</script>

<div bind:clientWidth={width} data-worktree={repo.slug} data-git-selected={git.selected} data-collapsed={collapsed}>
	<GitCard
		repo={repo.fullName}
		branch={git.status?.branch ?? repo.branch}
		additions={collapsed ? repo.additions : (git.totals?.additions ?? repo.additions)}
		deletions={collapsed ? repo.deletions : (git.totals?.deletions ?? repo.deletions)}
		readonly={readOnly}
		actionLabel={git.actionLabel}
		actionDisabled={git.action === "none" || resolving || sending || (git.busy !== null && git.busy !== "commit")}
		pr={git.pr ? { number: git.pr.number, state: git.pr.state, url: git.pr.url } : (repo.pr ?? undefined)}
		onaction={act}
		{collapsed}
		oncollapse={() => collapsedWorktrees.toggle(collapseKey)}
		{summary}
	>
		<div data-git-step={git.step}>
			<GitActionBar
				base={git.baseLabel}
				ahead={git.aheadBase}
				behind={git.behindBase}
				changed={git.dirty}
				upstreamBehind={git.upstreamBehind}
				pr={git.pr?.state === "open" ? { number: git.pr.number, url: git.pr.url, state: git.pr.state, mergeable: git.mergeable } : null}
				status={barStatus?.text}
				statusTone={barStatus?.tone}
				busy={git.busy === "fetch" || git.busy === "pull" || git.busy === "update" ? git.busy : git.busy || resolving ? "primary" : null}
				readonly={readOnly}
				onfetch={() => void git.fetch()}
				onpull={() => void git.pull()}
				onupdate={git.operation ? undefined : () => void git.update()}
			/>
		</div>
		{#if git.conflicts && (git.conflicts.loading || git.conflicts.files.length > 0 || git.mergeable === "conflicting") && !git.operation}
			<div class="border-b border-line bg-bg-subtle px-[10px] py-[8px]">
				<ConflictCard
					title={git.pr?.state === "open" && git.mergeable === "conflicting" ? `#${git.pr.number} conflicts with ${git.baseLabel}` : `${git.baseLabel} conflicts with this branch`}
					files={git.conflicts.files}
					loading={git.conflicts.loading}
					{resolving}
					busy={sending}
					readonly={readOnly || !onresolve}
					onresolve={() => void resolve()}
				/>
			</div>
		{/if}
		<div bind:this={body} class={cx("bg-bg-subtle text-fg", width >= NARROW && !compact && "grid grid-cols-[240px_minmax(0,1fr)]")}>
			{#if compact}
				<div class="flex flex-col gap-2 border-b border-line p-[8px]" data-git-pickers>
					{#if !git.loaded}
						<div class="flex items-center gap-[8px] px-[10px] py-[7px] text-small text-fg-muted"><Spinner />Reading the worktree…</div>
					{:else}
						<Select label="Commit" hideLabel full value={git.selected.startsWith("range:") ? "all" : git.selected} options={commitOptions} onchange={(value) => git.select(value)} />
						{#if git.files.length}
							<Select label="Changed file" hideLabel full placeholder={plural(git.files.length, "changed file")} value="" options={git.files.map((file) => ({ value: file.path, label: file.path }))} onchange={(path) => void reveal(path)} />
						{/if}
					{/if}
				</div>
			{:else}
			<div class={cx("max-h-[480px] overflow-auto border-line p-[8px]", width >= NARROW ? "border-r" : "border-b")}>
				{#if !git.loaded}
					<div class="flex items-center gap-[8px] px-[10px] py-[7px] text-small text-fg-muted"><Spinner />Reading the worktree…</div>
				{:else}
					<CommitList repoId={repo.repoId} commits={git.commitItems} selected={git.selected} dirtyCount={git.dirty} onselect={(value, extend) => git.select(value, extend)} />
					{#if git.files.length}
						<div class="mt-[8px] border-t border-line pt-[8px]" data-changed-files>
							<span class="block px-[6px] pb-[4px] text-small font-medium text-fg-muted">{plural(git.files.length, "changed file")}</span>
							<ChangedFilesTree fileRef={(path) => ({ kind: "file", id: `${repo.repoId}:${path}`, label: path.split("/").pop() ?? path, repo: { repoId: repo.repoId, path } })} files={git.files} onselect={(path) => void reveal(path)} />
						</div>
					{/if}
				{/if}
			</div>
			{/if}
			<div class="flex min-w-0 flex-col gap-[8px] p-[10px]" data-git-diff>
				<span class="truncate text-small font-medium text-fg-muted">{heading}</span>
				{#if git.error}
					<p class="m-0 text-small text-danger-text">{git.error}</p>
				{/if}
				{#if uncommitted && !readOnly}
					<CommitBox message={git.message} busy={git.busy === "commit"} disabled={git.dirty === 0} oninput={(value) => (git.message = value)} oncommit={() => void git.commit()} />
				{/if}
				{#each git.files as file (file.path)}
					{@const diff = git.diffs.get(file.path)}
					<div data-file-path={file.path}>
					<DiffFileCard
						path={file.path}
						status={statusOf(file)}
						additions={file.additions}
						deletions={file.deletions}
						open={git.open.has(file.path)}
						loading={diff?.loading ?? false}
						ontoggle={() => git.toggleFile(file.path)}
						ondiscard={uncommitted && !readOnly ? () => (confirming = { kind: "discard", path: file.path }) : undefined}
					>
						{#if diff?.error}
							<p class="m-0 px-[12px] py-[10px] text-small text-danger-text">{diff.error}</p>
						{:else if file.binary}
							<p class="m-0 px-[12px] py-[10px] text-small text-fg-muted">Binary file</p>
						{:else if diff && !diff.loading}
							{#if diff.lines.length}
								{@const rows = git.rowsOf(file.path, diff.lines)}
								<DiffLines lines={rows} numbers newOnly={compact} maxHeight={420} />
								{#if rows.length < diff.lines.length}
									<div class="flex items-center gap-[10px] border-t border-line px-[12px] py-[8px] text-small text-fg-muted" data-diff-budget>
										<span class="flex-1">Showing {rows.length} of {diff.lines.length} lines.</span>
										<Button size="sm" variant="secondary" onclick={() => git.showAll(file.path)}>Show the remaining {diff.lines.length - rows.length}</Button>
									</div>
								{/if}
							{:else}
								<p class="m-0 px-[12px] py-[10px] text-small text-fg-muted">No text changes.</p>
							{/if}
							{#if diff.truncated}
								<p class="m-0 border-t border-line px-[12px] py-[8px] text-small text-fg-muted">Large diff: only its first part is shown.</p>
							{/if}
						{/if}
					</DiffFileCard>
					</div>
				{:else}
					{#if git.filesLoading || !git.loaded}
						<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Loading changes…</div>
					{:else}
						<span class="text-small text-fg-muted">{git.selected === "all" ? "No changes on this branch yet." : "No changes."}</span>
					{/if}
				{/each}
			</div>
		</div>
	</GitCard>
</div>

{#if finishing && git.operation}
	<GitOperationDialog repo={repo.slug} operation={operationName(git.operation)} files={git.conflicted} busy={sending ? "resolve" : git.busy === "abort" ? "abort" : null} onresolve={() => void resolve()} onabort={() => void abort()} onclose={() => (finishing = false)} />
{/if}

{#if confirming?.kind === "merge"}
	<ConfirmDialog
		title={`Merge pull request #${git.pr?.number ?? ""}?`}
		body={`Squashes ${repo.branch} into ${repo.base.replace(/^origin\//, "")} on ${repo.fullName}, as you.`}
		confirmLabel="Merge pull request"
		onconfirm={confirm}
		oncancel={() => (confirming = null)}
	/>
{:else if confirming?.kind === "discard"}
	<ConfirmDialog
		title="Discard this change?"
		body={`${confirming.path} goes back to the last commit. This cannot be undone.`}
		confirmLabel="Discard"
		tone="danger"
		onconfirm={confirm}
		oncancel={() => (confirming = null)}
	/>
{/if}
