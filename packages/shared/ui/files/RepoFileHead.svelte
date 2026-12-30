<script lang="ts">
	/*
	 * The line over a repository file that is being read on the Files page:
	 * which repository and file, the branch it is read at, that it cannot be
	 * changed here, and what can be done with it instead.
	 */
	import Button from "../Button.svelte";
	import ExportMenu from "../controls/ExportMenu.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		/** The repository's name, then the folders and the file: `["atlas", "docs", "design", "README.md"]`. */
		crumbs: string[];
		branch: string;
		/** Where the file is on GitHub, at that branch. */
		href?: string;
		/** "Add to canvas": a read-only block of the file, linked to the repository. Left out, nothing can be added. */
		onadd?: () => void;
		adding?: boolean;
		/** Where the tree is a drawer (a narrow window): the button that opens it. */
		onfiles?: () => void;
		/** A Markdown file: "Export" as `.md` or PDF. Left out, there is no Export. */
		onexport?: (as: "markdown" | "pdf") => void;
	}

	let { crumbs, branch, href, onadd, adding = false, onfiles, onexport }: Props = $props();
</script>

<div class="flex min-h-12 flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-1.5" data-repo-file-head>
	<div class="flex min-w-0 flex-1 basis-[260px] items-center gap-2">
		{#if onfiles}<Button variant="secondary" size="sm" class="flex-none" onclick={onfiles}>Files</Button>{/if}
		<Icon name="book-marked" size={16} class="flex-none text-(--text-2)" />
		<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-fg" title={crumbs.join("/")}>{crumbs.join(" / ")}</span>
		<Tag>{branch}</Tag>
		<Status variant="plain" tone="neutral" icon="lock" label="Read-only" title="Repository files are read here. Changes are made in a project, on its branch." />
	</div>
	<div class="flex flex-none items-center gap-2">
		{#if onexport}<ExportMenu onmarkdown={() => onexport("markdown")} onpdf={() => onexport("pdf")} />{/if}
		{#if href}
			<Button variant="ghost" size="sm" {href} external><Icon name="external-link" size={16} class="flex-none text-(--text-2)" />Open on GitHub</Button>
		{/if}
		{#if onadd}
			<Button variant="secondary" size="sm" loading={adding} onclick={onadd}>{#if !adding}<Icon name="plus" size={16} class="flex-none text-(--text-2)" />{/if}Add to canvas</Button>
		{/if}
	</div>
</div>
