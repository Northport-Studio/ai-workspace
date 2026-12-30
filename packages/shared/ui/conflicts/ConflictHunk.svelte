<script lang="ts" module>
	/** How one clash is settled: one side, both (current first), written by hand, or not yet. */
	export type HunkPick = "ours" | "theirs" | "both" | "custom" | null;

	export interface HunkSide {
		/** Who made it: `The workspace`, `Project "Grid dates"`, `Alex Kim`. */
		label: string;
		/** Its lines against the version both started from: what it removed (`del`) and added (`add`). */
		lines: import("../container/DiffLines.svelte").DiffLine[];
	}
</script>

<script lang="ts">
	/*
	 * One clash of a hand merge, on Pane's conflict pieces (F27): `.p-conflict-head`, a `.p-conflict-hunk` per side
	 * (ours, theirs; green once kept) drawn with the Pane DiffLines, and `.p-conflict-accept` picks.
	 */
	import DiffLines from "../diff/DiffLines.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		/** 1-based, for "Conflict 2 of 3". */
		number: number;
		total: number;
		/** What is in the file now. */
		ours: HunkSide;
		/** The version that arrived. */
		theirs: HunkSide;
		pick: HunkPick;
		/** The hand-written text, while `pick` is `custom`. */
		text?: string;
		/** The text area is open. */
		editing?: boolean;
		disabled?: boolean;
		onpick: (pick: "ours" | "theirs" | "both") => void;
		/** "Edit result" for this clash: the text area opens with what is picked now. */
		onedit: () => void;
		ontext: (text: string) => void;
	}

	let { number, total, ours, theirs, pick, text = "", editing = false, disabled = false, onpick, onedit, ontext }: Props = $props();

	const CHOICES = [
		{ value: "theirs", label: "Keep theirs" },
		{ value: "ours", label: "Keep yours" },
		{ value: "both", label: "Keep both" },
	] as const;
	const PICKED = { ours: "Kept yours", theirs: "Kept theirs", both: "Kept both", custom: "Written by hand" } as const;

	const changes = (side: HunkSide) => {
		const added = side.lines.filter((l) => l.type === "add").length;
		const removed = side.lines.filter((l) => l.type === "del").length;
		return { added, removed };
	};
</script>

<section class="flex flex-col overflow-hidden rounded-(--r-3)" style:box-shadow="0 0 0 1px var({pick ? '--line' : '--danger'})" data-conflict-hunk={number} data-pick={pick ?? "none"} aria-label="Conflict {number} of {total}">
	<header class="p-conflict-head h-auto! flex-wrap py-1">
		<span>Conflict {number} of {total}</span>
		<Status variant="plain" tone={pick ? "ok" : "danger"} label={pick ? PICKED[pick] : "Not settled"} />
		<div class="p-conflict-accept ml-auto p-0!" role="group" aria-label="Settle conflict {number}">
			{#each CHOICES as choice (choice.value)}
				<button type="button" {disabled} aria-pressed={pick === choice.value} data-hunk-pick={choice.value} class={[pick === choice.value && "bg-(--select-soft)"]} onclick={() => onpick(choice.value)}>{choice.label}</button>
			{/each}
			<button type="button" {disabled} aria-pressed={pick === "custom"} data-hunk-pick="custom" class={[pick === "custom" && "bg-(--select-soft)"]} onclick={onedit}>Edit result</button>
		</div>
	</header>
	<div class="grid grid-cols-1 gap-px bg-(--line) min-[900px]:grid-cols-2">
		{#each [{ side: ours, tag: "Yours", key: "ours" }, { side: theirs, tag: "Theirs", key: "theirs" }] as column (column.key)}
			{@const count = changes(column.side)}
			<div class="p-conflict-hunk flex min-w-0 flex-col {column.key}" class:is-resolved={pick === column.key || pick === "both"} data-hunk-side={column.key}>
				<div class="flex items-center gap-2 px-3 pt-2 pb-1">
					<Tag>{column.tag}</Tag>
					<span class="p-ell min-w-0 flex-1 text-(length:--text-sm)/(--lh)">{column.side.label}</span>
					<span class="p-diffstat flex-none">
						{#if count.added || count.removed}<span class="add">+{count.added}</span> <span class="del">−{count.removed}</span>{:else}<span class="p-c3">No change</span>{/if}
					</span>
				</div>
				{#if column.side.lines.length}
					<DiffLines lines={column.side.lines} maxHeight={260} wrap />
				{:else}
					<p class="p-c3 m-0 px-3 pb-2.5 text-(length:--text-sm)/(--lh)">Removed these lines.</p>
				{/if}
			</div>
		{/each}
	</div>
	{#if editing}
		<label class="flex flex-col gap-1.5 px-3 py-2.5" style:box-shadow="inset 0 1px 0 var(--line)">
			<span class="text-(length:--text-sm)/(--lh) font-medium">Result for this conflict</span>
			<span class="p-input h-auto! py-2">
				<textarea class="min-h-24 w-full resize-y font-mono text-(length:--text-sm)/(--lh)" value={text} {disabled} spellcheck="false" data-hunk-text oninput={(event) => ontext(event.currentTarget.value)}></textarea>
			</span>
		</label>
	{/if}
</section>
