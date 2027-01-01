<script lang="ts" module>
	/** One linked file that changed, as the notice names it. */
	export interface ChangedFile {
		id: string;
		path: string;
		/** `owner/name`. */
		repo: string;
		/** Who changed it, when that is known. */
		author?: string | null;
		/** "2 days ago". */
		when?: string;
		/** The commit, short, and where it opens. */
		sha?: string;
		commitUrl?: string | null;
		/** Deleted or moved. */
		gone?: boolean;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** How many linked files changed. Nothing is drawn for none. */
		count: number;
		/** `chip`: one small line on a row. `block`: the same with "Review", on a board block. `page`: the sentence, the files and the two actions. */
		variant?: "chip" | "block" | "page";
		/** `page`: the files, with who changed them and the commit. */
		files?: ChangedFile[];
		/** `page`: said after the sentence, e.g. "It still passes, so it may need no change." */
		still?: string;
		/** `page`: the person may answer it. */
		canEdit?: boolean;
		/** "Still correct" is being saved. */
		busy?: boolean;
		/** "Ask the agent to check". */
		onask?: () => void;
		/** "Still correct". */
		onconfirm?: () => void;
		/** `block`: "Review" opens the monitor's page. */
		onreview?: () => void;
		class?: string;
	}

	let { count, variant = "chip", files = [], still, canEdit = false, busy = false, onask, onconfirm, onreview, class: klass = "" }: Props = $props();

	const words = $derived(`${count} linked ${count === 1 ? "file" : "files"} changed`);
</script>

<!-- Code a monitor was written from changed. A notice in the information colour: it is never a warning or an error, and never a status. -->
{#if count > 0}
	{#if variant === "chip"}
		<span class={["inline-flex h-6 min-w-0 flex-none items-center gap-1.5 rounded-(--r-2) bg-info-bg px-2 text-(length:--text-sm)/(--lh) text-info-text", klass]} data-changed-files={count}>
			<Icon name="info" size={14} class="flex-none" /><span class="truncate">{words}</span>
		</span>
	{:else if variant === "block"}
		<div class={["flex min-w-0 items-center gap-2 rounded-(--r-2) bg-info-bg px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-info-text", klass]} data-changed-files={count} data-nodrag>
			<Icon name="info" size={16} class="flex-none" />
			<span class="min-w-0 flex-1">{words}</span>
			{#if onreview}<button type="button" class="flex-none rounded-(--r-2) border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) font-medium text-info-text underline" onclick={() => onreview()}>Review</button>{/if}
		</div>
	{:else}
		<section class={["flex min-w-0 flex-col gap-3 rounded-(--r-3) bg-info-bg p-4 text-info-text", klass]} aria-label="Linked files changed" data-changed-files={count}>
			<p class="m-0 flex min-w-0 items-start gap-2.5 text-(length:--text-md)/(--lh)">
				<Icon name="info" size={18} class="mt-0.5 flex-none" />
				<span class="min-w-0"><b class="font-semibold">{words} since this was written.</b>{#if still}{" "}{still}{/if}</span>
			</p>
			{#if files.length}
				<ul class="m-0 flex list-none flex-col gap-1 p-0 pl-7 text-(length:--text-sm)/(--lh)" data-changed-list>
					{#each files as file (file.id)}
						<li class="flex min-w-0 flex-wrap items-baseline gap-x-2" data-changed-file={file.path}>
							<span class="min-w-0 break-all font-mono">{file.path}</span>
							<span class="min-w-0">
								{file.gone ? "deleted or moved" : "changed"}{file.author ? ` by ${file.author}` : ""}{file.when ? `, ${file.when}` : ""}, in <span class="font-mono">{file.repo}</span>{#if file.sha}{" "}{#if file.commitUrl}<a href={file.commitUrl} target="_blank" rel="noopener noreferrer" class="font-mono text-info-text underline">{file.sha}</a>{:else}<span class="font-mono">{file.sha}</span>{/if}{/if}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if canEdit}
				<div class="flex flex-wrap gap-2 pl-7">
					<Button variant="secondary" size="sm" onclick={() => onask?.()}>Ask the agent to check</Button>
					<Button variant="secondary" size="sm" loading={busy} disabled={busy} onclick={() => onconfirm?.()}>Still correct</Button>
				</div>
			{/if}
		</section>
	{/if}
{/if}
