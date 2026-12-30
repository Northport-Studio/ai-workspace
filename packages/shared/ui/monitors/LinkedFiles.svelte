<script lang="ts" module>
	/** A repository file a monitor was written from, as the list shows it. */
	export interface LinkedFile {
		id: string;
		path: string;
		/** `owner/name`. */
		repo: string;
		changed: boolean;
		/** Deleted or moved. */
		gone?: boolean;
		/** Who changed it and in which commit, after the repository: "by Sam in 4f2a91c". */
		by?: string;
		/** "2 days ago". */
		when?: string;
		commitUrl?: string | null;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		files: LinkedFile[];
		/** After the heading: "3 in 2 repositories". */
		summary?: string;
		/** Why the files could not be checked just now (the runner is offline). */
		note?: string | null;
		loading?: boolean;
		error?: string | null;
		canEdit?: boolean;
		/** A file being unlinked, by id. */
		busyId?: string | null;
		/** "Link a file" was pressed; `anchor` is the button, for a picker that hangs from it. */
		onlink?: (anchor: HTMLElement) => void;
		onunlink?: (id: string) => void;
		/** Under the heading while a file is picked: the repository file picker. */
		picker?: Snippet;
	}

	let { files, summary, note = null, loading = false, error = null, canEdit = false, busyId = null, onlink, onunlink, picker }: Props = $props();
	const uid = $props.id();
</script>

<!-- "Linked files": the repository files a monitor was written from. One that changed says so, in the information colour. -->
<section class="flex min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)" aria-labelledby="{uid}-title" data-linked-files={files.length}>
	<header class="flex min-h-12 items-center gap-2 border-b border-line bg-(--panel) px-3 py-1.5">
		<h2 id="{uid}-title" class="m-0 flex min-w-0 flex-1 items-baseline gap-2 text-(length:--text-md)/(--lh) font-semibold"><span class="flex-none">Linked files</span>{#if summary}<span class="truncate font-normal text-(--text-2)">{summary}</span>{/if}</h2>
		{#if canEdit && onlink}<Button variant="secondary" size="sm" onclick={(event) => onlink(event.currentTarget as HTMLElement)}><Icon name="plus" size={16} />Link a file</Button>{/if}
	</header>
	{#if picker}<div class="border-b border-line" data-linked-picker>{@render picker()}</div>{/if}
	{#if loading}
		<p class="m-0 px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status">Loading the linked files.</p>
	{:else if error}
		<p class="m-0 px-3 py-3 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">The linked files could not be read: {error}</p>
	{:else if files.length === 0}
		<p class="m-0 px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)" data-linked-empty>No file is linked. Link the files this was written from, and you are told when one changes.</p>
	{:else}
		<ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
			{#each files as file (file.id)}
				<li class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5" data-linked-file={file.path} data-linked-state={file.gone ? "gone" : file.changed ? "changed" : "unchanged"}>
					<Icon name="file" size={16} class="flex-none text-(--text-2)" />
					<span class="flex min-w-[16ch] flex-1 flex-col gap-0.5">
						<span class="min-w-0 break-all font-mono text-(length:--text-sm)/(--lh) font-medium text-fg">{file.path}</span>
						<span class="min-w-0 break-all text-(length:--text-sm)/(--lh) text-(--text-2)"><span class="font-mono">{file.repo}</span>{#if file.by}, {file.by}{/if}</span>
					</span>
					{#if file.changed || file.gone}
						{@const words = `${file.gone ? "Deleted or moved" : "Changed"}${file.when ? ` ${file.when}` : ""}`}
						{#if file.commitUrl}
							<a href={file.commitUrl} target="_blank" rel="noopener noreferrer" class="flex-none text-(length:--text-sm)/(--lh) text-info-text underline" data-linked-commit>{words}</a>
						{:else}
							<span class="flex-none text-(length:--text-sm)/(--lh) text-info-text">{words}</span>
						{/if}
					{:else}
						<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">Unchanged</span>
					{/if}
					{#if canEdit && onunlink}<IconButton label="Unlink {file.path}" variant="bare" disabled={busyId === file.id} onclick={() => onunlink(file.id)}><Icon name="x" size={16} /></IconButton>{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if note}<p class="m-0 border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-linked-note>{note}</p>{/if}
</section>
