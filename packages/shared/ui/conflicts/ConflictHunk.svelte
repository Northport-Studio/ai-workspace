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
		{ value: "ours", label: "Keep current" },
		{ value: "theirs", label: "Keep incoming" },
		{ value: "both", label: "Keep both" },
	] as const;

	const changes = (side: HunkSide) => {
		const added = side.lines.filter((l) => l.type === "add").length;
		const removed = side.lines.filter((l) => l.type === "del").length;
		return added || removed ? `+${added} −${removed}` : "no change";
	};
</script>

<section class={cx("flex flex-col overflow-hidden rounded-[10px] border", pick ? "border-line-2" : "border-red-tint/40")} data-conflict-hunk={number} data-pick={pick ?? "none"} aria-label="Conflict {number} of {total}">
	<header class="flex flex-wrap items-center gap-[8px] border-b border-line bg-surface-2 px-[12px] py-[8px]">
		<span class={cx("font-mono text-[10.5px] font-semibold tracking-[.04em]", pick ? "text-fg-4" : "text-red-text")}>CONFLICT {number} OF {total}</span>
		{#if pick}<span class="text-[11.5px] text-fg-4">· {pick === "custom" ? "written by hand" : CHOICES.find((c) => c.value === pick)?.label.toLowerCase()}</span>{/if}
		<span class="flex-1"></span>
		<div class="flex flex-wrap gap-[4px]" role="group" aria-label="Settle conflict {number}">
			{#each CHOICES as choice (choice.value)}
				<button
					type="button"
					{disabled}
					aria-pressed={pick === choice.value}
					data-hunk-pick={choice.value}
					class={cx(
						"rounded-[6px] border px-[9px] py-[3px] text-[11.5px] transition-colors duration-100 disabled:opacity-50",
						pick === choice.value ? "border-accent bg-accent/15 text-fg" : "border-line-2 bg-transparent text-fg-2 hover:bg-white/4",
					)}
					onclick={() => onpick(choice.value)}>{choice.label}</button
				>
			{/each}
			<button
				type="button"
				{disabled}
				aria-pressed={pick === "custom"}
				data-hunk-pick="custom"
				class={cx(
					"rounded-[6px] border px-[9px] py-[3px] text-[11.5px] transition-colors duration-100 disabled:opacity-50",
					pick === "custom" ? "border-accent bg-accent/15 text-fg" : "border-line-2 bg-transparent text-fg-2 hover:bg-white/4",
				)}
				onclick={onedit}>Edit result</button
			>
		</div>
	</header>
	<div class="grid grid-cols-1 min-[900px]:grid-cols-2">
		{#each [{ side: ours, tag: "CURRENT", key: "ours" }, { side: theirs, tag: "INCOMING", key: "theirs" }] as column (column.key)}
			<div class={cx("flex min-w-0 flex-col", column.key === "theirs" && "border-t border-line min-[900px]:border-l min-[900px]:border-t-0", (pick === column.key || pick === "both") && "bg-accent/5")} data-hunk-side={column.key}>
				<div class="flex items-baseline gap-[8px] px-[12px] pb-[4px] pt-[8px]">
					<span class="font-mono text-[10px] font-semibold tracking-[.04em] text-fg-5">{column.tag}</span>
					<span class="min-w-0 flex-1 truncate text-[12px] text-fg-2">{column.side.label}</span>
					<span class="flex-none font-mono text-[10.5px] text-fg-5">{changes(column.side)}</span>
				</div>
				{#if column.side.lines.length}
					<DiffLines lines={column.side.lines} maxHeight={260} wrap />
				{:else}
					<p class="m-0 px-[12px] pb-[10px] text-[12px] text-fg-5">Removed these lines.</p>
				{/if}
			</div>
		{/each}
	</div>
	{#if editing}
		<label class="flex flex-col gap-[4px] border-t border-line px-[12px] py-[10px]">
			<span class="font-mono text-[10px] font-semibold tracking-[.04em] text-fg-5">RESULT FOR THIS CONFLICT</span>
			<textarea
				class="min-h-[96px] w-full resize-y rounded-[7px] border border-line-2 bg-input px-[10px] py-[8px] font-mono text-[12px] leading-[1.6] text-fg outline-none focus:border-accent"
				value={text}
				{disabled}
				spellcheck="false"
				data-hunk-text
				oninput={(event) => ontext(event.currentTarget.value)}
			></textarea>
		</label>
	{/if}
</section>
