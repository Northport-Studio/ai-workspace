<script lang="ts">
	/*
	 * A repository's file in a tab: its path, a picker of where to read it (a branch or a worktree), its branch as a
	 * reference to drag, and Monaco, read only. What the selected lines offer comes from the caller.
	 */
	import { Button, EmptyState, Icon, Picker, ResourceChip, Skeleton, type PickerItem } from "@yard/shared/ui";
	import type { EntityRef } from "@yard/shared/entity";
	import CodeEditor, { type LineRange } from "./CodeEditor.svelte";

	interface Props {
		repo: string;
		path: string;
		status: "loading" | "ready" | "missing" | "too-large" | "error";
		error: string | null;
		text: string;
		at: string;
		placeLabel: string;
		places: PickerItem[];
		/** The branch it is read at, as a thing to drag. */
		branchRef: EntityRef | null;
		fileRef: EntityRef | null;
		reveal: { line: number } | null;
		selection: LineRange | null;
		onpick: (at: string) => void;
		onselection: (range: LineRange | null) => void;
		/** The selection is done (the button came up, or Shift was let go). */
		onselected: (event: MouseEvent | KeyboardEvent) => void;
		onask: () => void;
	}

	let { repo, path, status, error, text, at, placeLabel, places, branchRef, fileRef, reveal, selection, onpick, onselection, onselected, onask }: Props = $props();
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col bg-bg" data-view="repo-file" data-repo-file={path} data-file-at={at}>
	<div class="flex min-h-16 flex-none flex-wrap items-center gap-2 border-b border-line px-5 py-2" data-view-row>
		{#if fileRef}<ResourceChip ref={fileRef} label="{repo}/{path}" size="sm" class="min-w-0" />{/if}
		<span class="flex-1"></span>
		{#if branchRef}<span data-file-branch-chip><ResourceChip ref={branchRef} size="sm" /></span>{/if}
		<Picker items={places} value={at} label="Read at" search width={300} placement="bottom-end" onchange={(value) => onpick(value)}>
			{#snippet trigger({ toggle })}
				<span data-file-place><Button variant="secondary" onclick={toggle}><Icon name="git-branch" size={16} /><span class="max-w-[200px] truncate font-mono font-normal">{placeLabel}</span><Icon name="chevron-down" size={14} /></Button></span>
			{/snippet}
		</Picker>
		<Button variant="secondary" onclick={onask}>Ask</Button>
	</div>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="relative min-h-0 flex-1" data-file-body onkeyup={(event) => event.key === "Shift" && onselected(event)}>
		{#if status === "loading"}
			<div class="flex flex-col gap-3 p-5" data-file-loading>{#each [90, 70, 80, 50, 85, 60] as width (width)}<Skeleton width="{width}%" />{/each}</div>
		{:else if status === "ready"}
			<div class="absolute inset-0 flex"><CodeEditor value={text} {path} readOnly {reveal} {selection} onselectionchange={onselection} /></div>
		{:else}
			<div class="grid h-full place-items-center p-6" data-file-state={status}>
				<EmptyState title={status === "missing" ? `${path} is not on ${placeLabel}` : status === "too-large" ? "This file is too large or not text" : "The file could not be read"}>{status === "missing" ? "Pick another branch or worktree." : (error ?? "")}</EmptyState>
			</div>
		{/if}
	</div>
</div>
