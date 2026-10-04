<script lang="ts">
	import type { Block } from "@yard/shared/canvas";
	import { Badge, Button, cx, ExpandShell, ImageViewer, WebFrame, ZoomButtons } from "@yard/shared/ui";
	import RepoExplorer from "#lib/code/RepoExplorer.svelte";
	import RichEditor, { type AppendKind } from "#lib/editor/RichEditor.svelte";
	import { displayUrl, type CanvasState } from "./canvas.svelte.ts";
	import FileExpanded from "./blocks/FileExpanded.svelte";
	import { noteDnd, noteFiles } from "./note-dnd.ts";

	interface Props {
		canvas: CanvasState;
		/** `overlay`: a panel over the canvas on a wide screen. `full`: the whole canvas on a narrow one. */
		variant?: "overlay" | "full";
	}

	let { canvas, variant = "overlay" }: Props = $props();

	const block = $derived(canvas.expanded);
	const children = $derived(block?.type === "context" ? canvas.childrenOf(block.id) : []);
	const pickedId = $derived(canvas.expandedChildId);
	// Block objects are replaced on every document change; the text they point at is not. Deriving it keeps the editors mounted.
	const fragment = $derived(block?.type === "note" ? canvas.noteFragment(block.id) : null);
	const pickedNote = $derived(children.find((child) => child.id === pickedId && child.type === "note")?.id ?? null);
	const pickedFragment = $derived(pickedNote ? canvas.noteFragment(pickedNote) : null);

	let editor = $state<RichEditor>();

	const APPEND: { kind: AppendKind; label: string }[] = [
		{ kind: "text", label: "Text" },
		{ kind: "heading", label: "Heading" },
		{ kind: "list", label: "List" },
		{ kind: "todo", label: "To-do" },
	];

	const KIND: Partial<Record<Block["type"], string>> = { note: "NOTE", image: "IMAGE", link: "LINK", file: "FILE", context: "GROUP", repo: "REPO", code: "FILE" };
	const preview = (child: Block) => {
		if (child.type === "context") {
			const inside = canvas.childrenOf(child.id).length;
			return `${inside} ${inside === 1 ? "block" : "blocks"} inside`;
		}
		return child.type === "note" ? canvas.notePreview(child.id).text : child.type === "link" ? displayUrl(child.url) : child.type === "code" ? child.path : "";
	};
</script>

{#if block}
	<ExpandShell kind={KIND[block.type] ?? block.type.toUpperCase()} title={canvas.titleOf(block)} {variant} oncollapse={() => canvas.collapse()}>
		{#snippet tools()}
			{#if block.type === "image"}
				<ZoomButtons zoom={canvas.expandZoom} onzoomin={() => canvas.zoomExpanded(0.25)} onzoomout={() => canvas.zoomExpanded(-0.25)} />
			{:else if block.type === "repo"}
				<span class={["hidden text-[12px] text-fg-4", variant === "full" ? "" : "2xl:inline"]}>Highlight files or lines with notes · Extract any file as its own read-only block</span>
			{/if}
		{/snippet}

		{#if block.type === "note"}
			<div class="paper min-h-0 flex-1 overflow-auto bg-paper text-ink">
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
								<button type="button" class="rounded-[6px] border border-paper-line-3 bg-paper-white px-[10px] py-[5px] text-[12px] text-ink-3 hover:border-paper-check" onclick={() => editor?.append(item.kind)}>
									+ {item.label}
								</button>
							{/each}
							<button type="button" class="rounded-[6px] border border-paper-line-3 bg-paper-white px-[10px] py-[5px] text-[12px] text-ink-3 hover:border-paper-check" onclick={() => editor?.attach()}>+ Image or file</button>
						</div>
					{/if}
				</div>
			</div>
		{:else if block.type === "image"}
			<ImageViewer src={block.file && !block.uploading ? canvas.host.fileUrl(block.file) : undefined} name={block.title} zoom={canvas.expandZoom} />
		{:else if block.type === "link" && block.view === "web"}
			{@const frame = canvas.frameOf(block)}
			<!-- The page, larger: its address in a bar above it, to open in a tab of its own or load again. -->
			<div class="flex flex-none items-center gap-[8px] border-b border-line bg-surface-2 px-[12px] py-[8px]" data-web-urlbar>
				<span class="min-w-0 flex-1 truncate rounded-[7px] border border-line-2 bg-input px-[10px] py-[5px] font-mono text-[12px] text-fg-3" title={block.url}>{block.url}</span>
				{#if frame.src}
					<Button variant="outline" size="xs" onclick={() => canvas.frameReload++}>Reload</Button>
				{/if}
				<Button variant="soft" size="xs" onclick={() => canvas.openLink(block.url)}>Open ↗</Button>
			</div>
			<div class="min-h-0 flex-1">
				<WebFrame src={frame.src} notice={frame.notice} title={block.title} interactive reload={canvas.frameReload} onopen={() => canvas.openLink(block.url)} />
			</div>
		{:else if block.type === "link"}
			<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-[12px] overflow-auto bg-input p-[24px] text-center">
				{#if block.site}<span class="max-w-[560px] truncate text-[12.5px] text-fg-3">{block.site}</span>{/if}
				<span class="max-w-[560px] break-words text-[20px] font-semibold">{block.title}</span>
				{#if block.description}<span class="max-w-[560px] break-words text-[13.5px] leading-[1.5] text-fg-3">{block.description}</span>{/if}
				<span class="max-w-[560px] break-all font-mono text-[12.5px] text-fg-4">{block.url}</span>
				<Button variant="soft" size="sm" onclick={() => canvas.openLink(block.url)}>Open link ↗</Button>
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
			<div class="flex min-h-0 flex-1 flex-col gap-[8px] overflow-auto bg-input p-[16px]">
				{#each children as child (child.id)}
					{@const picked = pickedId === child.id}
					<div class={cx("flex flex-col rounded-[10px] border bg-surface-3", picked ? "border-accent/60" : "border-line")}>
						<div class="flex items-center gap-[10px] px-[12px] py-[10px]">
							<button type="button" class="flex min-w-0 flex-1 items-center gap-[10px] border-none bg-transparent p-0 text-left text-fg" aria-expanded={picked} onclick={() => (canvas.expandedChildId = picked ? null : child.id)}>
								<Badge tone="muted" size="xs">{KIND[child.type] ?? child.type.toUpperCase()}</Badge>
								<span class="flex min-w-0 flex-1 flex-col gap-[2px]">
									<span class="truncate text-[13px] font-medium">{canvas.titleOf(child)}</span>
									{#if preview(child)}<span class="truncate text-[11.5px] text-fg-4">{preview(child)}</span>{/if}
								</span>
							</button>
							{#if !canvas.readOnly}
								<Button variant="outline" size="xs" onclick={() => canvas.moveOut(child.id)}>Move out to canvas</Button>
							{/if}
						</div>
						{#if picked && child.type === "note" && pickedFragment}
							<div class="paper rounded-b-[10px] bg-paper py-[14px] pl-[26px] pr-[16px] text-ink">
								<RichEditor
									fragment={pickedFragment}
									provider={canvas.provider}
									user={canvas.user}
									editable={!canvas.readOnly}
									files={noteFiles(canvas)}
									dnd={noteDnd(canvas)}
									placeholder={canvas.readOnly ? undefined : "Write something…"}
								/>
							</div>
						{:else if picked && child.type === "image" && child.file}
							<img src={canvas.host.fileUrl(child.file)} alt={child.title} class="max-h-[360px] w-full rounded-b-[10px] object-contain" />
						{:else if picked && child.type === "context"}
							<!-- A group inside the group: what it holds, one line each. Opening it goes one level in. -->
							<div class="flex flex-col gap-[4px] rounded-b-[10px] border-t border-line-dim bg-input px-[12px] py-[10px]" data-nested-group={child.id}>
								{#each canvas.childrenOf(child.id) as inner (inner.id)}
									<span class="flex min-w-0 items-center gap-[8px] text-[12px] text-fg-2">
										<Badge tone="muted" size="xs">{KIND[inner.type] ?? inner.type.toUpperCase()}</Badge>
										<span class="min-w-0 flex-1 truncate">{canvas.titleOf(inner)}</span>
									</span>
								{:else}
									<span class="text-[12px] text-fg-4">Nothing in this group yet.</span>
								{/each}
								<div class="mt-[4px]"><Button variant="outline" size="xs" onclick={() => canvas.expand(child.id)}>Open this group</Button></div>
							</div>
						{/if}
					</div>
				{:else}
					<span class="p-[8px] text-[12.5px] text-fg-4">Nothing in this group yet. Drop blocks on it to group them.</span>
				{/each}
			</div>
		{/if}
	</ExpandShell>
{/if}

<style>
	/* The expanded note reads as a page: larger type than the same text on the canvas. */
	:global(.expand-note .paper-doc) {
		font-size: 16px;
		line-height: 1.65;
	}

	:global(.expand-note .paper-doc h1),
	:global(.expand-note .paper-doc h2) {
		font-size: 24px;
		line-height: 1.3;
	}

	:global(.expand-note .paper-doc h3) {
		font-size: 18px;
	}

	/* A note is rows of text: headings sit as close to their neighbours as paragraphs do. */
	:global(.expand-note .paper-doc :is(h1, h2, h3)) {
		margin: 0;
	}

	:global(.expand-note .paper-doc ul[data-type="taskList"] > li) {
		line-height: inherit;
	}
</style>
