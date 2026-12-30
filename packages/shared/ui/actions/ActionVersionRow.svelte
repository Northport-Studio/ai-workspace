<script lang="ts">
	/*
	 * A version of an action, or a change proposed for it: "v4" or "Proposed", its branch, who made it and when, the
	 * files it changed with lines added and removed, and the problems of its action.yaml in red (a version with any
	 * cannot be applied). View diff unfolds the diff under it; a proposal has Test run, Apply and Discard.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		/** Applied: its number. Proposed: null. */
		number: number | null;
		status: "proposed" | "applied" | "discarded";
		/** The version runs start on now. */
		current?: boolean;
		branch: string;
		summary?: string | null;
		by: string;
		when: string;
		files: { path: string; added: number; removed: number }[];
		problems?: string[];
		/** The diff, once read: shown under the row. */
		diff?: string | null;
		busy?: boolean;
		canEdit?: boolean;
		onviewdiff: () => void;
		onapply?: () => void;
		ondiscard?: () => void;
		ontest?: () => void;
	}

	let { number, status, current = false, branch, summary = null, by, when, files, problems = [], diff = null, busy = false, canEdit = true, onviewdiff, onapply, ondiscard, ontest }: Props = $props();
</script>

<div class="flex min-w-0 flex-col gap-2 px-4 py-3" data-action-version={number ?? "proposed"} data-action-version-status={status}>
	<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
		<span class="text-(length:--text-md)/(--lh) font-semibold">{number !== null ? `v${number}` : status === "discarded" ? "Discarded" : "Proposed"}</span>
		{#if current}<Status label="Current" tone="ok" />{:else if status === "proposed"}<Status label="Proposed" tone="info" />{:else if status === "discarded"}<Status label="Discarded" tone="neutral" />{/if}
		<span class="flex min-w-0 items-center gap-1 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)"><Icon name="git-branch" size={12} class="flex-none" /><span class="truncate">{branch}</span></span>
		<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">{by} · {when}</span>
	</div>
	{#if summary}<p class="m-0 min-w-0 text-(length:--text-md)/(--lh)">{summary}</p>{/if}
	{#if files.length}
		<ul class="m-0 flex min-w-0 list-none flex-col gap-0.5 p-0">
			{#each files as file (file.path)}
				<li class="flex min-w-0 items-center gap-2 font-mono text-(length:--text-sm)/(--lh)">
					<Icon name="file" size={12} class="flex-none text-(--text-2)" /><span class="min-w-0 flex-1 truncate" title={file.path}>{file.path}</span>
					<span class="flex-none text-ok-text" aria-label={`${file.added} lines added`}>+{file.added}</span><span class="flex-none text-danger-text" aria-label={`${file.removed} lines removed`}>−{file.removed}</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if problems.length}
		<ul class="m-0 flex min-w-0 list-none flex-col gap-0.5 p-0 text-(length:--text-sm)/(--lh) text-danger-text" data-action-version-problems>
			{#each problems as problem (problem)}<li class="flex items-start gap-1.5"><Icon name="circle-alert" size={12} class="mt-1 flex-none" /><span class="min-w-0 break-words">{problem}</span></li>{/each}
		</ul>
	{/if}
	<div class="flex min-w-0 flex-wrap gap-2">
		<Button variant="secondary" size="sm" onclick={onviewdiff}>{diff !== null ? "Hide diff" : "View diff"}</Button>
		{#if status === "proposed"}
			{#if ontest}<Button variant="secondary" size="sm" disabled={!canEdit || busy} onclick={ontest}><Icon name="play" size={14} />Test run</Button>{/if}
			{#if onapply}<Button variant="primary" size="sm" loading={busy} disabled={!canEdit || problems.length > 0} title={problems.length ? "Fix the problems first" : undefined} onclick={onapply}><Icon name="check" size={14} />Apply</Button>{/if}
			{#if ondiscard}<Button variant="ghost" size="sm" disabled={!canEdit || busy} onclick={ondiscard}>Discard</Button>{/if}
		{/if}
	</div>
	{#if diff !== null}
		<pre class="m-0 max-h-[420px] min-w-0 overflow-auto rounded-(--r-2) border border-line bg-bg-subtle p-3 font-mono text-(length:--text-sm)/(--lh) leading-relaxed" data-action-diff>{#each diff.split("\n") as row, i (i)}<span class={row.startsWith("+") && !row.startsWith("+++") ? "text-ok-text" : row.startsWith("-") && !row.startsWith("---") ? "text-danger-text" : row.startsWith("@@") ? "text-info-text" : ""}>{row}</span>{"\n"}{/each}</pre>
	{/if}
</div>
