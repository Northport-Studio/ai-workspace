<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { FileBlock } from "@yard/shared/ui";
	import { excerpt, fileCache } from "#lib/code/file-cache.svelte.ts";
	import "#lib/code/highlight.css";
	import { rangeText, type CodeRoot } from "#lib/code/roots.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"code">;
	}

	let { canvas, block }: Props = $props();

	/** Lines of the excerpt shown on the canvas; the explorer shows the rest. */
	const PREVIEW_LINES = 8;
	/** A block someone gave a height shows as much of the excerpt as it has, and scrolls. */
	const RESIZED_LINES = 400;

	const repo = $derived(canvas.byId.get(block.repoBlockId));
	// An excerpt made in a project names its repository itself: it reads from that project's checkout of it.
	const slug = $derived(repo?.type === "repo" ? repo.slug : (block.repo ?? null));
	const root = $derived<CodeRoot | null>(!slug ? null : repo?.type !== "repo" && canvas.host.container ? { scope: "worktree", container: canvas.host.container, repo: slug } : { scope: "repo", repo: slug });
	const range = $derived(block.from === undefined ? undefined : `:${rangeText(block.from, block.to)}`);
	// The runner serves the file; while it is offline (a snapshot is on screen) there is nothing to ask.
	const file = $derived(root && !canvas.host.snapshot ? fileCache.get(canvas.host.workspaceId, root, block.path) : null);
	const html = $derived(file?.status === "ready" && !file.binary ? excerpt(file, block.from, block.to, canvas.fixedHeight(block) === undefined ? PREVIEW_LINES : RESIZED_LINES).join("\n") : undefined);
	const message = $derived(!file ? "" : file.status === "loading" ? "Loading…" : file.status === "error" ? (file.error ?? "Could not load the file.") : file.binary ? "Binary file" : "");
</script>

<!-- Double-click opens the repository explorer on this file (see `CanvasState.activate`). -->
<FileBlock path={block.path} repo={repo?.type === "repo" ? repo.title : (slug ?? "repo")} lines={message ? [message] : []} {html} {range} />
