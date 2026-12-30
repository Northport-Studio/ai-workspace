<script lang="ts">
	/* A branch that cannot be merged into its base as it is, on `Card`: which files, and the way out. */
	import { Button, Card, Spinner, Status } from "@yard/shared/ui";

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
		/** "Resolve manually" is under way. */
		manualBusy?: boolean;
		/** Nothing can be started from here (a viewer). */
		readonly?: boolean;
		/** The file list and the hint show. Collapsed, only the headline, the file count and the button. */
		expanded?: boolean;
		/** Offers "Show files" / "Hide files"; without it the card has no toggle. */
		ontoggle?: (expanded: boolean) => void;
		onresolve: () => void;
		/** Offers "Resolve manually": the conflicts are opened in the editor of the Changes tab. */
		onmanual?: () => void;
	}

	let { title, files, loading = false, resolving = false, busy = false, manualBusy = false, readonly = false, expanded = true, ontoggle, onresolve, onmanual }: Props = $props();

	/** More than this many are folded into "and N more". */
	const SHOWN = 8;
</script>

<Card layout="item" data={{ "data-conflict-card": "", "data-expanded": String(expanded) }}>
	{#snippet details()}<span class="flex min-w-[160px] flex-1 flex-wrap items-center gap-2 text-(length:--text-md)/(--lh) text-fg"><Status tone="danger" label="Merge conflict" />{title}</span>{/snippet}
	{#snippet actions()}
		{#if resolving}
			<span class="flex flex-none" role="status"><Status variant="plain" tone="info" label="Resolving conflicts…" /></span>
		{:else if !readonly}
			{#if onmanual}<Button variant="ghost" size="md" loading={manualBusy} disabled={busy} onclick={() => onmanual()}>Resolve manually</Button>{/if}
			<Button variant="secondary" size="md" loading={busy} disabled={manualBusy} onclick={() => onresolve()}>Resolve with the agent</Button>
		{/if}
	{/snippet}
	{#if loading}
		<span class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={12} />Working out which files conflict…</span>
	{:else if ontoggle && files.length > 0}
		<span class="flex flex-wrap items-center gap-x-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
			{files.length} {files.length === 1 ? "file" : "files"}
			<button type="button" class="min-h-6 rounded-(--r-2) border-none bg-transparent px-1.5 font-medium text-accent-text hover:bg-(--hover)" aria-expanded={expanded} data-card-toggle onclick={() => ontoggle(!expanded)}>{expanded ? "Hide files" : "Show files"}</button>
		</span>
	{/if}
	{#if !loading && expanded && files.length > 0}
		<ul class="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-conflict-files>
			{#each files.slice(0, SHOWN) as file (file)}<li class="truncate" title={file}>{file}</li>{/each}
			{#if files.length > SHOWN}<li class="font-sans text-(--text-2)">and {files.length - SHOWN} more</li>{/if}
		</ul>
	{/if}
	{#if expanded && !resolving && !readonly}
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The agent merges the base in, resolves each file and commits. You push when it is done; GitHub then checks the pull request again.</span>
	{/if}
</Card>
