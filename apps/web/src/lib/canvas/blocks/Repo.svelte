<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { untrack } from "svelte";
	import { BranchPicker, Popover, RepoBlock, type RepoBlockRow } from "@yard/shared/ui";
	import { repoTrees } from "#lib/code/repo-tree.svelte.ts";
	import { repoUpdates } from "#lib/code/repo-updates.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { CanvasState } from "../canvas.svelte.ts";
	import { RepoBranchState } from "../repo-branch.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"repo">;
	}

	let { canvas, block }: Props = $props();

	/** How often a clone in progress is looked at again. */
	const CLONE_POLL_MS = 1500;

	// The workspace's mounted repos and containers: clone status and the worktree count come from there.
	const sources = $derived(sourcesOf(canvas.host.workspaceId));
	// Not while the runner is offline (a snapshot is on screen): nothing would answer.
	$effect(() => (canvas.host.snapshot ? undefined : sources.use()));

	const mounted = $derived(sources.repo(block.repoId));
	const cloning = $derived(mounted?.status === "cloning");
	const failed = $derived(mounted?.status === "error");
	const ready = $derived(mounted?.status === "ready");

	/** Asked once for a repository the loaded list does not have: every answer replaces the list, so asking again each time would never end. */
	let asked = false;

	// The block goes on the canvas as soon as the runner starts cloning; nothing announces the end of a clone, so it is asked.
	$effect(() => {
		if (canvas.host.snapshot) return;
		// A repository added a moment ago may not be in the list that was loaded before it.
		if (sources.loaded && !mounted && !asked) {
			asked = true;
			sources.refresh();
		}
		if (!cloning) return;
		const timer = setInterval(() => sources.refresh(), CLONE_POLL_MS);
		return () => clearInterval(timer);
	});

	// A ready copy is fetched now and then while the block is on screen, so pushes made elsewhere show up.
	$effect(() => (canvas.host.snapshot || canvas.readOnly || !ready ? undefined : repoUpdates.use(canvas.host.workspaceId, block.repoId)));

	/** On a project's canvas: how that project has the repository checked out, if at all. */
	const projectNote = $derived.by(() => {
		const slug = canvas.host.container;
		if (!slug) return undefined;
		const project = sources.containers.find((c) => c.slug === slug);
		// Not loaded yet: nothing rather than a guess.
		if (!project) return "";
		const own = project.repos.find((r) => r.repoId === block.repoId && !r.worktreeRemoved);
		return !own ? "not checked out in this project" : own.mode === "worktree" ? "worktree in this project" : "read-only in this project";
	});

	// ── Branch ──────────────────────────────────────────────────────────
	// svelte-ignore state_referenced_locally
	const branches = new RepoBranchState(canvas, () => block);
	/** The branch button, which the list hangs from. */
	let branchAnchor = $state<HTMLElement | null>(null);

	// The list belongs to someone who can switch: it goes when the canvas turns read-only under it.
	$effect(() => {
		if (canvas.readOnly && branches.open) branches.close();
	});

	// Someone else switched the branch (the block says so): what this tab has read of the repository is the old branch's.
	let seenBranch = untrack(() => block.branch);
	$effect(() => {
		const branch = block.branch;
		if (branch === seenBranch) return;
		seenBranch = branch;
		untrack(() => branches.reread());
	});

	// A block someone made taller has room for the top of the file tree; one that sizes itself stays the short card.
	const tall = $derived(canvas.fixedHeight(block) !== undefined);
	const top = $derived(tall && !canvas.host.snapshot && mounted?.status === "ready" ? repoTrees.get(canvas.host.workspaceId, block.slug) : null);
	const starred = $derived(new Set(block.highlights.map((highlight) => highlight.path.split("/")[0]!)));
	const rows = $derived<RepoBlockRow[] | undefined>(tall ? (top?.rows ?? []).map((row) => ({ ...row, highlighted: starred.has(row.path) })) : undefined);
	const rowsNote = $derived(cloning ? "The files show once the clone is done." : failed ? "No files: the clone failed." : top?.status === "error" ? (top.error ?? "Could not list the files.") : top?.status === "ready" ? "This repository is empty." : "Loading files…");
</script>

<RepoBlock
	name={block.title}
	branch={block.branch}
	highlights={block.highlights.length}
	worktrees={sources.worktreesOf(block.repoId)}
	syncing={cloning}
	error={failed ? (mounted?.error ?? "The repository could not be cloned.") : null}
	onbranch={branches.available && !canvas.host.snapshot
		? (anchor) => {
				branchAnchor = anchor;
				branches.toggle();
			}
		: undefined}
	branchDisabled={branches.disabled}
	branchOpen={branches.open}
	switching={branches.switching}
	{rows}
	{rowsNote}
	note={projectNote}
	locked={!!mounted?.readOnly}
	onexplore={() => canvas.openRepo(block.id)}
/>

{#if branches.open}
	<Popover anchor={branchAnchor} placement="bottom-start" width={248} padding={0} gap={6} label="Branch of {block.title}" onclose={() => branches.close()}>
		<BranchPicker
			branches={branches.branches}
			current={branches.current}
			loading={branches.loading}
			searchable={branches.searchable}
			query={branches.query}
			error={branches.error}
			onquery={(value) => (branches.query = value)}
			onpick={(branch) => void branches.pick(branch)}
		/>
	</Popover>
{/if}
