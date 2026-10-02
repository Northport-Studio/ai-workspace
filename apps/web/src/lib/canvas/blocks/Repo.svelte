<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { RepoBlock } from "@horus/shared/ui";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"repo">;
	}

	let { canvas, block }: Props = $props();

	// The workspace's mounted repos and containers: clone status and the worktree count come from there.
	const sources = $derived(sourcesOf(canvas.host.workspaceId));
	// Not while the runner is offline (a snapshot is on screen): nothing would answer.
	$effect(() => (canvas.host.snapshot ? undefined : sources.use()));

	const mounted = $derived(sources.repo(block.repoId));
</script>

<RepoBlock
	name={block.title}
	branch={block.branch}
	highlights={block.highlights.length}
	worktrees={sources.worktreesOf(block.repoId)}
	syncing={mounted?.status === "cloning"}
	error={mounted?.status === "error" ? (mounted.error ?? "The repository could not be cloned.") : null}
	onexplore={() => canvas.openRepo(block.id)}
/>
