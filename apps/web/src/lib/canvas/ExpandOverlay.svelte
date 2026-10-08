<script lang="ts">
	import type { Block } from "@yard/shared/canvas";
	import { Badge, Button, ExpandShell, ImageViewer, WebFrame, ZoomButtons } from "@yard/shared/ui";
	import RepoExplorer from "#lib/code/RepoExplorer.svelte";
	import RichEditor, { type AppendKind } from "#lib/editor/RichEditor.svelte";
	import type { CanvasState } from "./canvas.svelte.ts";
	import FileExpanded from "./blocks/FileExpanded.svelte";
	import GroupCanvas from "./GroupCanvas.svelte";
	import { GroupView } from "./group-view.svelte.ts";
	import { noteDnd, noteFiles } from "./note-dnd.ts";

	interface Props {
		canvas: CanvasState;
		/** `overlay`: a panel over the canvas on a wide screen. `full`: the whole canvas on a narrow one. */
		variant?: "overlay" | "full";
	}

	let { canvas, variant = "overlay" }: Props = $props();

	const block = $derived(canvas.expanded);
	// Block objects are replaced on every document change; the text they point at is not. Deriving it keeps the editors mounted.
	const fragment = $derived(block?.type === "note" ? canvas.noteFragment(block.id) : null);
	/** A group opens as a canvas of its own. One per canvas: a page shows one canvas for as long as it lives. */
	const groupView = $derived(new GroupView(canvas));
	/** Inside the canvas's root (the window itself is moved to the page): finds the canvas the window belongs to. */
	let anchor = $state<HTMLElement>();
	const surface = () => anchor?.closest("[data-canvas]")?.querySelector<HTMLElement>("[data-canvas-surface]") ?? null;

	let editor = $state<RichEditor>();

	const APPEND: { kind: AppendKind; label: string }[] = [
		{ kind: "text", label: "Text" },
		{ kind: "heading", label: "Heading" },
		{ kind: "list", label: "List" },
		{ kind: "todo", label: "To-do" },
	];

	const KIND: Partial<Record<Block["type"], string>> = { note: "NOTE", image: "IMAGE", link: "LINK", file: "FILE", context: "GROUP", repo: "REPO", code: "FILE" };
</script>

<span bind:this={anchor} hidden></span>
{#if block}
	<ExpandShell kind={KIND[block.type] ?? block.type.toUpperCase()} title={canvas.titleOf(block)} {variant} oncollapse={() => canvas.collapse()} data-expand-pane={variant === "overlay" ? "overlay" : undefined}>
		{#snippet tools()}
			{@const usage = canvas.badgeFor(block)}
			{#if usage}<span class="flex flex-none" title={canvas.badgeTitle(block)} data-expand-badge><Badge tone="accent-solid" size="xs">{usage}</Badge></span>{/if}
			{#if block.type === "image"}
				<ZoomButtons zoom={canvas.expandZoom} onzoomin={() => canvas.zoomExpanded(0.25)} onzoomout={() => canvas.zoomExpanded(-0.25)} />
			{:else if block.type === "repo"}
				<span class={["hidden text-small text-fg-muted", variant === "full" ? "" : "2xl:inline"]}>Highlight files or lines with notes · Extract any file as its own read-only block</span>
			{:else if block.type === "context"}
				<ZoomButtons zoom={groupView.viewport.zoom} onzoomin={() => groupView.zoomIn()} onzoomout={() => groupView.zoomOut()} />
				<Button variant="secondary" size="sm" onclick={() => groupView.fit(canvas.groupLayout(block.id))}>Fit</Button>
			{/if}
		{/snippet}

		{#if block.type === "note"}
			<div class="paper min-h-0 flex-1 overflow-auto bg-surface text-fg">
				<!-- The left padding is the margin the block handles (and the "+") sit in. -->
				<div class="expand-note mx-auto box-content flex max-w-[680px] flex-col gap-[8px] py-[30px] pl-[48px] pr-[20px] sm:pr-[48px]">
					{#if fragment}
						<RichEditor
							bind:this={editor}
							{fragment}
							provider={canvas.provider}
							user={canvas.user}
							editable={!canvas.readOnly}
							files={noteFiles(canvas)}
							dnd={noteDnd(canvas)}
							plus
							placeholder={canvas.readOnly ? undefined : "Write something…"}
						/>
					{/if}
					{#if !canvas.readOnly}
						<div class="mt-[8px] flex flex-wrap gap-[6px]">
							{#each APPEND as item (item.kind)}
								<button type="button" class="rounded-control border border-line-strong bg-surface px-[10px] py-[5px] text-small text-fg-muted hover:border-line-strong" onclick={() => editor?.append(item.kind)}>
									+ {item.label}
								</button>
							{/each}
							<button type="button" class="rounded-control border border-line-strong bg-surface px-[10px] py-[5px] text-small text-fg-muted hover:border-line-strong" onclick={() => editor?.attach()}>+ Image or file</button>
						</div>
					{/if}
				</div>
			</div>
		{:else if block.type === "image"}
			<ImageViewer src={block.file && !block.uploading ? canvas.host.fileUrl(block.file) : undefined} name={block.title} zoom={canvas.expandZoom} />
		{:else if block.type === "link" && block.view === "web"}
			{@const frame = canvas.frameOf(block)}
			<!-- The page, larger: its address in a bar above it, to open in a tab of its own or load again. -->
			<div class="flex flex-none items-center gap-[8px] border-b border-line bg-surface px-[12px] py-[8px]" data-web-urlbar>
				<span class="min-w-0 flex-1 truncate rounded-control border border-line-strong bg-bg px-[10px] py-[5px] font-mono text-small text-fg-muted" title={block.url}>{block.url}</span>
				{#if frame.src}
					<Button variant="secondary" size="sm" onclick={() => canvas.frameReload++}>Reload</Button>
				{/if}
				<Button variant="secondary" size="sm" onclick={() => canvas.openLink(block.url)}>Open ↗</Button>
			</div>
			<div class="min-h-0 flex-1">
				<WebFrame src={frame.src} notice={frame.notice} title={block.title} interactive reload={canvas.frameReload} onopen={() => canvas.openLink(block.url)} />
			</div>
		{:else if block.type === "link"}
			<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-[12px] overflow-auto bg-bg p-[24px] text-center">
				{#if block.site}<span class="max-w-[560px] truncate text-small text-fg-muted">{block.site}</span>{/if}
				<span class="max-w-[560px] break-words text-h3 font-semibold">{block.title}</span>
				{#if block.description}<span class="max-w-[560px] break-words text-small text-fg-muted">{block.description}</span>{/if}
				<span class="max-w-[560px] break-all font-mono text-small text-fg-muted">{block.url}</span>
				<Button variant="secondary" size="sm" onclick={() => canvas.openLink(block.url)}>Open link ↗</Button>
			</div>
		{:else if block.type === "file"}
			<!-- Keyed by the block: its object is replaced on every document change, the preview must stay. -->
			{#key block.id}<FileExpanded {canvas} {block} />{/key}
		{:else if block.type === "repo"}
			<!-- Keyed by the block: its object is replaced on every document change, the explorer must stay. -->
			{#key block.id}
				<!-- Keyed by the branch: when another one is checked out, the explorer starts over on its files. -->
				{#key block.branch}
					<RepoExplorer
						workspaceId={canvas.host.workspaceId}
						repo={{ slug: block.slug, title: block.title, branch: block.branch }}
						highlights={block.highlights}
						readOnly={canvas.readOnly}
						initial={canvas.expandedFocus}
						onhighlightschange={(next) => canvas.setHighlights(block.id, next)}
						onextract={(excerpt) => {
							if (canvas.extractCode(block.id, excerpt)) canvas.collapse();
						}}
						onclose={() => canvas.collapse()}
					/>
				{/key}
			{/key}
		{:else if block.type === "context"}
			<GroupCanvas {canvas} group={block} view={groupView} {surface} />
		{/if}
	</ExpandShell>
{/if}

<style>
	/* The expanded note reads as a page: larger type than the same text on the canvas. */
	:global(.expand-note .paper-doc) {
		font-size: 1rem;
		line-height: 1.65;
	}

	:global(.expand-note .paper-doc h1),
	:global(.expand-note .paper-doc h2) {
		font-size: 1.5rem;
		line-height: 1.3;
	}

	:global(.expand-note .paper-doc h3) {
		font-size: 1.125rem;
	}

	/* A note is rows of text: headings sit as close to their neighbours as paragraphs do. */
	:global(.expand-note .paper-doc :is(h1, h2, h3)) {
		margin: 0;
	}

	:global(.expand-note .paper-doc ul[data-type="taskList"] > li) {
		line-height: inherit;
	}
</style>
