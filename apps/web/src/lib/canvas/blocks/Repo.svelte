<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { RepoBlock, type RepoBlockRow } from "@yard/shared/ui";
	import { repoTrees } from "#lib/code/repo-tree.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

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
	{rows}
	{rowsNote}
	onexplore={() => canvas.openRepo(block.id)}
/>
