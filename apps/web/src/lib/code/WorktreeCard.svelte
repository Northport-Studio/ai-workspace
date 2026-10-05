<script lang="ts">
	/* One worktree in the git view: the card, its commits and the diff of what is selected. */
	import { tick, untrack } from "svelte";
	import { Button, CommitBox, CommitList, ConfirmDialog, cx, DiffFileCard, DiffLines, GitCard, Spinner, type DiffFileStatus } from "@yard/shared/ui";
	import { collapsedWorktrees } from "./collapsed.svelte.ts";
	import { WorktreeGit, type GitFileChange } from "./git.svelte.ts";
	import "./highlight.css";
	import type { ContainerRepo } from "./sources.svelte.ts";

	interface Props {
		workspaceId: string;
		container: { slug: string; title: string };
		repo: ContainerRepo;
		readOnly: boolean;
		toast?: (text: string, tone?: "default" | "error") => void;
	}

	let { workspaceId, container, repo, readOnly, toast }: Props = $props();

	const git = untrack(() => new WorktreeGit({ workspaceId, container, repo, toast }));
	const collapseKey = $derived(collapsedWorktrees.key(workspaceId, container.slug, repo.slug));
	const collapsed = $derived(collapsedWorktrees.has(collapseKey));
	// Git is read only while the worktree is expanded; expanding it again reads it afresh.
	$effect(() => {
		if (!collapsed) return untrack(() => git.start());
	});
	const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
	// Collapsed, git is not read: the header follows what the project knows, which stays live.
	const summary = $derived([plural(repo.dirty, "changed file"), ...(repo.commits ? [plural(repo.commits, "commit")] : [])].join(" · "));

	/** Below this width the commit list sits above the diff instead of beside it. */
	const NARROW = 640;
	let width = $state(0);
	let body = $state<HTMLDivElement>();
	let confirming = $state<{ kind: "merge" } | { kind: "discard"; path: string } | null>(null);

	const statusOf = (file: GitFileChange): DiffFileStatus => (file.status === "U" ? "A" : file.status);
	const uncommitted = $derived(git.selected === "uncommitted");
	const heading = $derived(uncommitted ? "Uncommitted changes" : git.selected === "all" ? `All changes since ${git.base}` : (git.commits.find((commit) => commit.sha === git.selected)?.message ?? "Commit"));

	async function act() {
		switch (git.action) {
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
		actionDisabled={git.action === "none" || (git.busy !== null && git.busy !== "commit")}
		pr={git.pr ? { number: git.pr.number, state: git.pr.state, url: git.pr.url } : (repo.pr ?? undefined)}
		onaction={act}
		{collapsed}
		oncollapse={() => collapsedWorktrees.toggle(collapseKey)}
		{summary}
	>
		<div bind:this={body} class={cx("bg-paper-panel text-fg", width >= NARROW && "grid grid-cols-[240px_minmax(0,1fr)]")}>
			<div class={cx("max-h-[320px] overflow-auto border-line p-[8px]", width >= NARROW ? "border-r" : "border-b")}>
				{#if !git.loaded}
					<div class="flex items-center gap-[8px] px-[10px] py-[7px] text-[12px] text-fg-4"><Spinner />Reading the worktree…</div>
				{:else}
					<CommitList commits={git.commitItems} selected={git.selected} dirtyCount={git.dirty} onselect={(value) => git.select(value)} />
				{/if}
			</div>
			<div class="flex min-w-0 flex-col gap-[8px] p-[10px]" data-git-diff>
				<span class="truncate font-mono text-[10.5px] font-medium text-fg-4">{heading.toUpperCase()}</span>
				{#if git.error}
					<p class="m-0 text-[12px] leading-[1.45] text-red-text">{git.error}</p>
				{/if}
				{#if uncommitted && !readOnly}
					<CommitBox message={git.message} busy={git.busy === "commit"} disabled={git.dirty === 0} oninput={(value) => (git.message = value)} oncommit={() => void git.commit()} />
				{/if}
				{#each git.files as file (file.path)}
					{@const diff = git.diffs.get(file.path)}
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
							<p class="m-0 px-[12px] py-[10px] text-[12px] text-red-text">{diff.error}</p>
						{:else if file.binary}
							<p class="m-0 px-[12px] py-[10px] text-[12px] text-fg-4">Binary file</p>
						{:else if diff && !diff.loading}
							{#if diff.lines.length}
								{@const rows = git.rowsOf(file.path, diff.lines)}
								<DiffLines lines={rows} numbers maxHeight={420} />
								{#if rows.length < diff.lines.length}
									<div class="flex items-center gap-[10px] border-t border-line px-[12px] py-[8px] text-[12px] text-fg-4" data-diff-budget>
										<span class="flex-1">Showing {rows.length} of {diff.lines.length} lines.</span>
										<Button size="xs" variant="outline" onclick={() => git.showAll(file.path)}>Show the remaining {diff.lines.length - rows.length}</Button>
									</div>
								{/if}
							{:else}
								<p class="m-0 px-[12px] py-[10px] text-[12px] text-fg-4">No text changes.</p>
							{/if}
							{#if diff.truncated}
								<p class="m-0 border-t border-line px-[12px] py-[8px] text-[12px] text-fg-4">Large diff: only its first part is shown.</p>
							{/if}
						{/if}
					</DiffFileCard>
				{:else}
					{#if git.filesLoading || !git.loaded}
						<div class="flex items-center gap-[8px] text-[12px] text-fg-4"><Spinner />Loading changes…</div>
					{:else}
						<span class="text-[12px] text-fg-5">{git.selected === "all" ? "No changes on this branch yet." : "No changes."}</span>
					{/if}
				{/each}
			</div>
		</div>
	</GitCard>
</div>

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
