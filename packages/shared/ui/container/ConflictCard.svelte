<script lang="ts">
	import Button from "../Button.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		/** What conflicts with what: "atlas #7 conflicts with main". */
		title: string;
		/** The files that conflict. Empty while they are not known. */
		files: string[];
		/** The files are being worked out. */
		loading?: boolean;
		/** The agent is at it: the button gives way to "Resolving conflicts…". */
		resolving?: boolean;
		/** A request is in flight. */
		busy?: boolean;
		/** Nothing can be started from here (a viewer). */
		readonly?: boolean;
		/** The file list and the hint show. Collapsed, only the headline, the file count and the button. */
		expanded?: boolean;
		/** Offers "Show files" / "Hide files"; without it the card has no toggle. */
		ontoggle?: (expanded: boolean) => void;
		onresolve: () => void;
	}

	let { title, files, loading = false, resolving = false, busy = false, readonly = false, expanded = true, ontoggle, onresolve }: Props = $props();

	/** More than this many are folded into "and N more". */
	const SHOWN = 8;
</script>

<!-- A branch that cannot be merged into its base as it is: which files, and the way out. -->
<div class="flex flex-col gap-[8px] rounded-[10px] border border-amber-tint/35 bg-paper-panel px-[12px] py-[10px] text-fg" data-conflict-card data-expanded={expanded}>
	<div class="flex flex-wrap items-center gap-[10px]">
		<span class="min-w-[160px] flex-1 text-[12.5px] leading-[1.45] text-fg-2"><b class="font-semibold text-amber">Merge conflict</b> · {title}</span>
		{#if resolving}
			<span class="flex flex-none items-center gap-[7px] text-[12px] text-accent-text" role="status"><Spinner size={9} />Resolving conflicts…</span>
		{:else if !readonly}
			<Button variant="amber" size="xs" loading={busy} onclick={() => onresolve()}>Resolve with the agent</Button>
		{/if}
	</div>
	{#if loading}
		<span class="flex items-center gap-[7px] text-[11.5px] text-fg-4"><Spinner size={8} />Working out which files conflict…</span>
	{:else if ontoggle && files.length > 0}
		<span class="flex flex-wrap items-center gap-x-[8px] text-[11.5px] text-fg-4">
			{files.length} {files.length === 1 ? "file" : "files"} ·
			<button type="button" class="border-none bg-transparent p-0 text-fg-3 underline decoration-fg-5 underline-offset-2 hover:text-fg" aria-expanded={expanded} data-card-toggle onclick={() => ontoggle(!expanded)}>{expanded ? "Hide files" : "Show files"}</button>
		</span>
	{/if}
	{#if !loading && expanded && files.length > 0}
		<ul class="m-0 flex list-none flex-col gap-[2px] p-0 font-mono text-[11.5px] text-fg-3" data-conflict-files>
			{#each files.slice(0, SHOWN) as file (file)}<li class="truncate" title={file}>{file}</li>{/each}
			{#if files.length > SHOWN}<li class="text-fg-5">and {files.length - SHOWN} more</li>{/if}
		</ul>
	{/if}
	{#if expanded && !resolving && !readonly}
		<span class="text-[11.5px] leading-[1.45] text-fg-4">The agent merges the base in, resolves each file and commits. You push when it is done; GitHub then checks the pull request again.</span>
	{/if}
</div>
