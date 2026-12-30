<script lang="ts">
	import { noteFragmentName, type Block } from "@yard/shared/canvas";
	import { Button, ExpandShell, Icon, ImageViewer, Status, Tag, WebFrame, ZoomButtons } from "@yard/shared/ui";
	import RepoExplorer from "#lib/code/RepoExplorer.svelte";
	import type { default as RichEditor, AppendKind } from "#lib/editor/RichEditor.svelte";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	import type { CanvasState } from "./canvas.svelte.ts";
	import { repoBlocksOf } from "./repo-blocks.svelte.ts";
	import FilePreviewPane from "#lib/library/FilePreviewPane.svelte";
	
	import { NOTE_PLACEHOLDERS, noteDnd, noteFiles } from "./note-dnd.ts";

	interface Props {
		canvas: CanvasState;
		/** `overlay`: a panel over the canvas on a wide screen. `full`: the whole canvas on a narrow one. */
		variant?: "overlay" | "full";
		/** `overlay`: the canvas area the window opens inside, clear of the page's head. */
		within?: HTMLElement | null;
	}

	let { canvas, variant = "overlay", within }: Props = $props();

	// A linked item of the workspace shows what is in the library: its text is written there, for every canvas and doc that has it.
	const item = $derived(canvas.expandedItem);
	const block = $derived(item?.block ?? null);
	// Block objects are replaced on every document change; the text they point at is not. Deriving it keeps the editors mounted.
	const noteId = $derived(block?.type === "note" ? block.id : null);
	const fragment = $derived(noteId && item ? (item.linked ? item.doc.getXmlFragment(noteFragmentName(noteId)) : canvas.noteFragment(noteId)) : null);
	/** The expanded block on the canvas: the link, for a linked item. */
	const shownId = $derived(canvas.expanded?.id ?? null);
	/** The expanded repository's explorer, kept with the canvas's repo blocks. */
	const explorer = $derived(repoBlocksOf(canvas).explorer);
	

	let editor = $state<RichEditor>(); // ui-state: the editor component bound in the markup

	const APPEND: { kind: AppendKind; label: string }[] = [
		{ kind: "text", label: "Add text" },
		{ kind: "heading", label: "Add heading" },
		{ kind: "list", label: "Add list" },
		{ kind: "todo", label: "Add to-do" },
	];

	const KIND: Partial<Record<Block["type"], string>> = { note: "Note", image: "Image", link: "Link", file: "File", repo: "Repository", code: "File" };
	const kindOf = (type: Block["type"]): string => KIND[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
	/** The status a block's badge stands for, in the tone `Status` takes; the neutral usage badge is a tag. */
	const STATUS_TONE = { amber: "warn", red: "danger", green: "ok" } as const;
</script>


{#if block}
	<ExpandShell kind={kindOf(block.type)} title={canvas.titleOf(canvas.expanded ?? block)} {variant} {within} oncollapse={() => canvas.collapse()} data-expand-pane={variant === "overlay" ? "overlay" : undefined}>
		{#snippet tools()}
			{@const usage = canvas.expanded ? canvas.badgeFor(canvas.expanded) : undefined}
			{@const tone = canvas.expanded ? canvas.badgeTone(canvas.expanded) : "accent"}
			{#if usage}<span class="flex flex-none" title={canvas.expanded ? canvas.badgeTitle(canvas.expanded) : undefined} data-expand-badge>{#if tone === "accent"}<Tag>{usage}</Tag>{:else}<Status label={usage} tone={STATUS_TONE[tone]} />{/if}</span>{/if}
			{#if block.type === "image"}
				<ZoomButtons zoom={canvas.expandZoom} onzoomin={() => canvas.zoomExpanded(0.25)} onzoomout={() => canvas.zoomExpanded(-0.25)} />
			{:else if block.type === "repo"}
				<span class={["hidden text-(length:--text-sm)/(--lh) text-(--text-2)", variant === "full" ? "" : "2xl:inline"]}>Highlight files or lines with notes, and extract any file as its own read-only block</span>
			{/if}
		{/snippet}

		{#if block.type === "note"}
			<div class="paper min-h-0 flex-1 overflow-auto bg-(--panel) text-fg">
				<!-- The left padding is the margin the block handles (and the "+") sit in. -->
				<div class="expand-note mx-auto box-content flex max-w-[680px] flex-col gap-2 py-[30px] pl-[48px] pr-5 sm:pr-[48px]">
					{#if fragment}
						{#if LoadedEditor}<LoadedEditor
							label="Note"
							bind:this={editor}
							{fragment}
							provider={item?.provider ?? canvas.provider}
							user={canvas.user}
							editable={!!item?.editable}
							files={item?.linked ? undefined : noteFiles(canvas)}
							dnd={item?.linked ? undefined : noteDnd(canvas)}
							plus
							placeholders={item?.editable ? NOTE_PLACEHOLDERS : null}
							autofocus={canvas.focusTitle === shownId}
						/>{/if}
					{/if}
					{#if item?.editable}
						<div class="mt-2 flex flex-wrap gap-1.5">
							{#each APPEND as item (item.kind)}
								<Button variant="secondary" size="sm" onclick={() => editor?.append(item.kind)}><Icon name="plus" size={16} class="text-(--text-2)" />{item.label}</Button>
							{/each}
							{#if !item.linked}<Button variant="secondary" size="sm" onclick={() => editor?.attach()}><Icon name="plus" size={16} class="text-(--text-2)" />Add image or file</Button>{/if}
						</div>
					{/if}
				</div>
			</div>
		{:else if block.type === "image"}
			<ImageViewer src={block.file && !block.uploading ? canvas.host.fileUrl(block.file) : undefined} name={block.title} zoom={canvas.expandZoom} />
		{:else if block.type === "link" && block.view === "web"}
			{@const frame = canvas.frameOf(block)}
			<!-- The page, larger: its address in a bar above it, to open in a tab of its own or load again. -->
			<div class="flex flex-none items-center gap-2 border-b border-line bg-(--panel) px-3 py-2" data-web-urlbar>
				<span class="min-w-0 flex-1 truncate rounded-(--r-2) border border-line-strong bg-bg px-2.5 py-1 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={block.url}>{block.url}</span>
				{#if frame.src}
					<Button variant="secondary" size="sm" onclick={() => canvas.frameReload++}>Reload</Button>
				{/if}
				<Button variant="secondary" size="sm" onclick={() => canvas.openLink(block.url)}>Open<Icon name="external-link" size={16} class="text-(--text-2)" /></Button>
			</div>
			<div class="min-h-0 flex-1">
				<WebFrame src={frame.src} notice={frame.notice} title={block.title} interactive reload={canvas.frameReload} onopen={() => canvas.openLink(block.url)} />
			</div>
		{:else if block.type === "link"}
			<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto bg-bg p-6 text-center">
				{#if block.site}<span class="max-w-[560px] truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{block.site}</span>{/if}
				<span class="max-w-[560px] break-words text-h3 font-semibold">{block.title}</span>
				{#if block.description}<span class="max-w-[560px] break-words text-(length:--text-md)/(--lh) text-(--text-2)">{block.description}</span>{/if}
				<span class="max-w-[560px] break-all font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{block.url}</span>
				<Button variant="secondary" size="md" onclick={() => canvas.openLink(block.url)}>Open link<Icon name="external-link" size={16} class="text-(--text-2)" /></Button>
			</div>
		{:else if block.type === "file"}
			<!-- Keyed by the block: its object is replaced on every document change, the preview must stay. -->
			{#key block.id}<FilePreviewPane {canvas} {block} fileUrl={(file) => canvas.host.fileUrl(file)} kindLabel="File" readOnly={canvas.readOnly} ondownload={() => canvas.download(block)} />{/key}
		{:else if block.type === "repo"}
			<!-- Keyed by the block: its object is replaced on every document change, the explorer must stay. -->
			{#key block.id}
				<!-- Keyed by the branch: when another one is checked out, the explorer starts over on its files. -->
				{#key block.branch}
					{#if explorer}
					<RepoExplorer
						{explorer}
						repo={{ slug: block.slug, title: block.title, branch: block.branch }}
						readOnly={canvas.readOnly}
						onextract={(excerpt) => {
							if (canvas.extractCode(block.id, excerpt)) canvas.collapse();
						}}
						onclose={() => canvas.collapse()}
					/>
					{/if}
				{/key}
			{/key}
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
