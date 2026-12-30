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
	import { cx } from "../cx.ts";
	import DiffLines from "../container/DiffLines.svelte";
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

	const CHOICE = "h-8 rounded-control border px-3 text-small font-medium transition-colors duration-150 disabled:opacity-50";
	const choiceTone = (on: boolean) => (on ? "border-accent-text bg-accent-subtle text-fg" : "border-line-strong bg-surface text-fg hover:bg-surface-hover");
</script>

<section class={cx("flex flex-col overflow-hidden rounded-panel border", pick ? "border-line" : "border-danger")} data-conflict-hunk={number} data-pick={pick ?? "none"} aria-label="Conflict {number} of {total}">
	<header class="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
		<span class="text-small font-medium text-fg">Conflict {number} of {total}</span>
		<Status variant="plain" tone={pick ? "ok" : "danger"} label={pick ? PICKED[pick] : "Not settled"} />
		<span class="flex-1"></span>
		<div class="flex flex-wrap gap-1" role="group" aria-label="Settle conflict {number}">
			{#each CHOICES as choice (choice.value)}
				<button type="button" {disabled} aria-pressed={pick === choice.value} data-hunk-pick={choice.value} class={cx(CHOICE, choiceTone(pick === choice.value))} onclick={() => onpick(choice.value)}>{choice.label}</button>
			{/each}
			<button type="button" {disabled} aria-pressed={pick === "custom"} data-hunk-pick="custom" class={cx(CHOICE, choiceTone(pick === "custom"))} onclick={onedit}>Edit result</button>
		</div>
	</header>
	<div class="grid grid-cols-1 min-[900px]:grid-cols-2">
		{#each [{ side: ours, tag: "Yours", key: "ours" }, { side: theirs, tag: "Theirs", key: "theirs" }] as column (column.key)}
			{@const count = changes(column.side)}
			<div class={cx("flex min-w-0 flex-col", column.key === "theirs" && "border-t border-line min-[900px]:border-l min-[900px]:border-t-0", (pick === column.key || pick === "both") && "bg-ok-bg")} data-hunk-side={column.key}>
				<div class="flex items-center gap-2 px-3 pt-2 pb-1">
					<Tag>{column.tag}</Tag>
					<span class="min-w-0 flex-1 truncate text-small text-fg">{column.side.label}</span>
					<span class="flex-none text-small tabular-nums text-fg-muted">
						{#if count.added || count.removed}<span class="text-ok-text">+{count.added}</span> <span class="text-danger-text">−{count.removed}</span>{:else}No change{/if}
					</span>
				</div>
				{#if column.side.lines.length}
					<DiffLines lines={column.side.lines} maxHeight={260} wrap />
				{:else}
					<p class="m-0 px-3 pb-2.5 text-small text-fg-muted">Removed these lines.</p>
				{/if}
			</div>
		{/each}
	</div>
	{#if editing}
		<label class="flex flex-col gap-1.5 border-t border-line px-3 py-2.5">
			<span class="text-small font-medium text-fg">Result for this conflict</span>
			<textarea
				class="min-h-24 w-full resize-y rounded-control border border-gray-9 bg-surface px-3 py-2 font-mono text-small text-fg focus:border-accent"
				value={text}
				{disabled}
				spellcheck="false"
				data-hunk-text
				oninput={(event) => ontext(event.currentTarget.value)}
			></textarea>
		</label>
	{/if}
</section>
