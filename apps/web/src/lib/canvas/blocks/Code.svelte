<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { FileBlock, type FileBlockPreview } from "@yard/shared/ui";
	import { highlightFences, renderMarkdown } from "#lib/chat/markdown.ts";
	import { excerpt, fileCache } from "#lib/code/file-cache.svelte.ts";
	import "#lib/code/highlight.css";
	import { splitLines } from "#lib/code/highlight.ts";
	import { excerptSource } from "#lib/code/excerpt-source.ts";
	import { rangeText, type CodeRoot } from "#lib/code/roots.ts";
	import { previewKind } from "#lib/files/preview-kind.ts";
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
	// One picked from a project's worktree or at another branch reads from there (`excerptSource`).
	const source = $derived(!slug ? null : excerptSource(block, slug, repo?.type !== "repo" && canvas.host.container ? { scope: "worktree", container: canvas.host.container, repo: slug } : { scope: "repo", repo: slug }, canvas.host.worktree));
	const root = $derived<CodeRoot | null>(source && !source.gone ? source.root : null);
	const range = $derived(block.from === undefined ? undefined : `:${rangeText(block.from, block.to)}`);
	// The runner serves the file; while it is offline (a snapshot is on screen) there is nothing to ask.
	const file = $derived(root && !canvas.host.snapshot ? fileCache.get(canvas.host.workspaceId, root, block.path) : null);
	const ready = $derived(file?.status === "ready" && !file.binary ? file : null);
	const fill = $derived(canvas.fixedHeight(block) !== undefined);
	const html = $derived(ready ? excerpt(ready, block.from, block.to, fill ? RESIZED_LINES : PREVIEW_LINES).join("\n") : undefined);
	const message = $derived(source?.gone ? source.gone : !file ? "" : file.status === "loading" ? "Loading…" : file.status === "error" ? (file.error ?? "Could not load the file.") : file.binary ? "Binary file" : "");

	// Markdown is read as a page, the lines of an excerpt as well as a whole file.
	const markdown = $derived.by(() => {
		if (!ready || previewKind(block.path) !== "markdown") return null;
		const lines = splitLines(ready.text);
		const from = Math.max(1, block.from ?? 1);
		return lines.slice(from - 1, block.to ?? (block.from === undefined ? lines.length : from)).join("\n");
	});
	/** Bumped when the fenced code of the Markdown has been highlighted: it is rendered again with it. */
	let fences = $state(0);
	$effect(() => {
		const text = markdown;
		if (text) void highlightFences(text).then((fresh) => fresh && fences++);
	});
	// JSON is a tree when it is a whole file that parses; lines of one, a cut-off file or JSON with comments stay text.
	const json = $derived.by((): { value: unknown } | null => {
		if (!ready || ready.truncated || block.from !== undefined || !/\.(json|webmanifest|ipynb)$/i.test(block.path)) return null;
		try {
			return { value: JSON.parse(ready.text) };
		} catch {
			return null;
		}
	});
	const preview = $derived.by((): FileBlockPreview | undefined => {
		if (markdown !== null) return void fences, { kind: "markdown", html: renderMarkdown(markdown) };
		return json ? { kind: "json", value: json.value } : undefined;
	});
</script>

<!-- Double-click opens the repository explorer on this file (see `CanvasState.activate`). -->
<FileBlock
	path={block.path}
	repo={[repo?.type === "repo" ? repo.title : (slug ?? "repo"), source?.where].filter(Boolean).join(" ")}
	lines={message ? [message] : []}
	{html}
	{range}
	{preview}
	view={canvas.codeView(block)}
	onview={(view) => canvas.setCodeView(block.id, view)}
	{fill}
/>
