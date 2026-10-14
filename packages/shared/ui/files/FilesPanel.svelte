<script lang="ts">
	/*
	 * The workspace's files beside the sidebar: "Files" with upload and close, a filter, one tree (each board's folder
	 * with its docs, prototypes and research; uploads; the repositories, read-only; monitors; sources) and a note that
	 * projects keep their own files. The page stays open beside it. A row is opened with a click, previewed on hover
	 * and dragged as context; what that does is the caller's.
	 */
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import FileTree, { type FileTreeNode } from "./FileTree.svelte";

	interface Props {
		nodes: FileTreeNode[];
		/** The row of the file open in the dialog, if one is. */
		selected?: string;
		/** The filter's text. */
		query: string;
		onquery: (value: string) => void;
		onselect: (path: string) => void;
		ontoggle: (path: string) => void;
		onhover?: (node: FileTreeNode, row: HTMLElement | null) => void;
		ondragrow?: (node: FileTreeNode, event: DragEvent) => void;
		/** Pins or unpins a file (a pin button on its row). */
		onpin?: (node: FileTreeNode) => void;
		/** Files picked with "+": they are uploaded. Absent: read-only, no "+". */
		onupload?: (files: File[]) => void;
		/** An upload is under way: "+" spins. */
		uploading?: boolean;
		onclose: () => void;
		/** Said in place of the tree while there is nothing to list ("Listing files…", "No file matches."). */
		empty?: string;
		/** `panel` beside the sidebar, or a phone's `sheet` (no border, its own close). */
		variant?: "panel" | "sheet";
	}

	let { nodes, selected = "", query, onquery, onselect, ontoggle, onhover, ondragrow, onpin, onupload, uploading = false, onclose, empty, variant = "panel" }: Props = $props();

	let picker = $state<HTMLInputElement>();
	function picked(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		input.value = "";
		if (files.length) onupload?.(files);
	}
</script>

<aside class={["flex min-h-0 min-w-0 flex-1 flex-col bg-bg", variant === "panel" && "border-r border-line"]} aria-label="Files of the workspace" data-files-panel-body={variant}>
	<div class="flex h-12 flex-none items-center gap-1 pl-3 pr-1">
		<h2 class="m-0 min-w-0 flex-1 truncate text-body font-semibold" data-files-title>Files</h2>
		{#if onupload}
			<span class="flex" data-files-upload><IconButton label="Upload files" size={28} disabled={uploading} onclick={() => picker?.click()}><Icon name={uploading ? "loader" : "plus"} size={16} /></IconButton></span>
			<input bind:this={picker} type="file" multiple hidden aria-hidden="true" tabindex="-1" onchange={picked} data-files-upload-input />
		{/if}
		<span class="flex" data-files-close><IconButton label="Close Files" size={28} onclick={onclose}><Icon name="close" size={16} /></IconButton></span>
	</div>

	<div class="flex-none px-2 pb-1">
		<label class="flex h-8 min-w-0 items-center gap-2 rounded-control border border-line-strong bg-surface px-3">
			<Icon name="search" size={14} class="flex-none text-fg-muted" />
			<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted" placeholder="Filter files" aria-label="Filter files" value={query} oninput={(event) => onquery(event.currentTarget.value)} data-files-filter />
		</label>
	</div>

	<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2" data-files-tree>
		{#if nodes.length}
			<FileTree icons label="Files" {nodes} {selected} {onselect} {ontoggle} {onhover} {ondragrow} {onpin} />
		{:else}
			<p class="m-0 px-2 py-1.5 text-small text-fg-muted" data-files-empty>{empty ?? "No files yet."}</p>
		{/if}
	</div>

	<p class="m-0 flex flex-none items-center gap-2 border-t border-line px-3 py-2.5 text-small text-fg-muted" data-files-note>
		<Icon name="layers" size={14} class="flex-none" />Projects keep their own files, under each project
	</p>
</aside>
