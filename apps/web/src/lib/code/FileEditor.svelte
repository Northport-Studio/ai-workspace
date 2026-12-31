<script lang="ts">
	/*
	 * The open file of a workbench (`WorkbenchState`), shown: a Markdown file rendered (`view` "preview") or in the
	 * Monaco editor, a picture, or why there is nothing to edit. The Files page shows it beside its tree; the file dialog
	 * shows it alone. Edits go to the workbench, which saves them.
	 */
	import { FilePreview, ImageViewer, Skeleton, type FileView } from "@yard/shared/ui";
	import MarkdownPictures from "#lib/chat/MarkdownPictures.svelte";
	import { highlightFences, renderMarkdown } from "#lib/chat/markdown.ts";
	import { useFiles } from "#lib/files/context.ts";
	import { markdownPath, workspaceUrlFor } from "#lib/files/preview-kind.ts";
	import CodeEditor, { type EditorMarker, type LineRange } from "./CodeEditor.svelte";
	import { rawFileUrl, type CodeRoot } from "./roots.ts";
	import { formatBytes } from "@yard/shared";
	import { isMarkdownPath, type WorkbenchState } from "./workbench.svelte.ts";

	interface Props {
		bench: WorkbenchState;
		workspaceId: string;
		root: CodeRoot;
		/** Nothing is typed into it: a reference clone, a viewer, an offline runner, or the dialog's Preview. */
		locked: boolean;
		/** How a Markdown file is shown: rendered, or its source in the editor. Other files are always in the editor. */
		view: FileView;
		/** What to say while no file is open. */
		idle?: string;
		onquickopen?: () => void;
		onsearch?: (selected: string) => void;
		/** The open file's Monaco markers, for the Problems panel. */
		onmarkers?: (path: string, markers: EditorMarker[]) => void;
		/** The Code app opts in: the minimap, where the caret is, the lines picked, and ⌘/Ctrl+J. */
		minimap?: boolean;
		oncursor?: (at: { line: number; col: number }) => void;
		onselectionchange?: (range: LineRange | null) => void;
		onask?: (picked: LineRange & { text: string }) => void;
	}

	let { bench, workspaceId, root, locked, view, idle = "Nothing to open.", onquickopen, onsearch, onmarkers, minimap = false, oncursor, onselectionchange, onask }: Props = $props();

	const files = useFiles();
	const file = $derived(bench.file);
	const markdown = $derived(file?.kind === "text" && isMarkdownPath(file.path) ? file.path : null);

	/** Bumped when fenced code was highlighted: the preview is rendered again with it. */
	let fenced = $state(0); // ui-state: bumped to draw the preview again
	const mdHtml = $derived.by(() => {
		if (!markdown || view !== "preview") return "";
		void fenced;
		// Pictures and links are read from the file's folder, or the task directory (`markdownPath`); a link to a file of
		// this root opens it in Files.
		const listed = new Set(bench.files);
		const exists = (path: string) => listed.has(path);
		const open = markdown;
		const fileHref = files ? (text: string) => ((path) => (path && exists(path) ? files.fileHref(root, path) : null))(markdownPath(open, text, exists)) : undefined;
		return renderMarkdown(bench.draft, { workspaceUrl: workspaceUrlFor(rawFileUrl(workspaceId, root, markdown), exists), fileHref });
	});
	$effect(() => {
		const text = markdown && view === "preview" ? bench.draft : null;
		if (text) void highlightFences(text).then((fresh) => fresh && (fenced += 1));
	});
</script>

<div class="relative flex min-h-0 flex-1 flex-col bg-(--panel)" data-file-editor>
	{#if bench.fileError}
		<p class="m-0 px-[14px] py-[12px] text-(length:--text-sm)/(--lh) text-danger-text">{bench.fileError}</p>
	{:else if !file}
		{#if bench.loading || bench.listing}
			<div class="flex flex-col gap-[9px] px-[14px] py-[14px]" aria-busy="true">
				{#each [58, 44, 67, 36] as size (size)}<Skeleton tone="paper" width="{size}%" />{/each}
			</div>
		{:else}
			<p class="m-0 px-[14px] py-[12px] text-(length:--text-sm)/(--lh) text-(--text-2)">{idle}</p>
		{/if}
	{:else if file.kind === "text" && markdown && view === "preview"}
		<div class="flex min-h-0 flex-1 flex-col overflow-auto" data-workbench-md-preview>
			<MarkdownPictures><FilePreview kind="markdown" name={file.path} mode="full" text={{ status: "ready", text: bench.draft, truncated: false, html: mdHtml }} /></MarkdownPictures>
		</div>
	{:else if file.kind === "text"}
		{@const opened = file.path}
		<CodeEditor
			value={bench.draft}
			path={opened}
			reveal={bench.reveal?.path === opened ? bench.reveal : null}
			readOnly={locked}
			onchange={(text) => bench.edit(text)}
			onsave={() => !locked && void bench.save()}
			onnavigate={(found) => void bench.navigate(found, opened)}
			{onquickopen}
			{onsearch}
			onmarkers={onmarkers ? (found) => onmarkers(opened, found) : undefined}
			{minimap}
			{oncursor}
			{onselectionchange}
			{onask}
		/>
	{:else if file.kind === "image"}
		<ImageViewer src={rawFileUrl(workspaceId, root, file.path)} name={file.path.split("/").pop() ?? file.path} zoom={1} />
	{:else}
		<div class="px-[14px] py-[12px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-workbench-notice={file.kind}>
			{#if file.kind === "binary"}
				This is a binary file ({formatBytes(file.size)}). There is no text to edit.
			{:else}
				This file is too large to edit here ({formatBytes(file.size)}). Open a terminal to work with it.
			{/if}
		</div>
	{/if}
</div>
