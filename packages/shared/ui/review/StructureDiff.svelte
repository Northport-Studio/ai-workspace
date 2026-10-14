<script lang="ts" module>
	export type StructureMode = "structure" | "lines" | "side";
</script>

<script lang="ts">
	import type { ReviewHunk, ReviewHunkLine } from "../../src/contract/review.ts";
	import Segmented from "../controls/Segmented.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		hunks: ReviewHunk[];
		mode: StructureMode;
		onmode: (mode: StructureMode) => void;
		/** The hunks were dropped to keep the digest small: the plain diff has the lines. */
		onplain?: () => void;
	}

	let { hunks, mode, onmode, onplain }: Props = $props();

	const counts = $derived.by(() => {
		const all = hunks.flatMap((h) => h.lines);
		const n = (k: ReviewHunkLine["kind"]) => all.filter((l) => l.kind === k).length;
		const collapsed = all.filter((l) => l.kind === "collapsed").reduce((s, l) => s + (Number(/^(\d+)/.exec(l.text)?.[1]) || 0), 0);
		return { add: n("add"), del: n("del"), rename: n("rename"), collapsed };
	});
	const ROW: Record<ReviewHunkLine["kind"], string> = {
		add: "bg-ok-bg text-fg",
		del: "bg-danger-bg text-fg",
		rename: "bg-info-bg text-fg",
		context: "text-fg",
		collapsed: "bg-surface-hover text-fg-muted",
	};
	const SIGN: Record<ReviewHunkLine["kind"], string> = { add: "+", del: "−", rename: "~", context: " ", collapsed: "" };
	const GUTTER = "w-8 flex-none select-none text-right text-fg-muted";
	/** Lines mode shows every line as git would: a collapsed run is not opened here, the plain diff has it. */
	const shown = (lines: ReviewHunkLine[]) => (mode === "lines" ? lines.map((l) => (l.kind === "rename" ? { ...l, kind: "add" as const } : l)) : lines);
	/** Side by side: removed lines on the left, added on the right, paired in order. */
	function sides(lines: ReviewHunkLine[]): { left: ReviewHunkLine | null; right: ReviewHunkLine | null }[] {
		const rows: { left: ReviewHunkLine | null; right: ReviewHunkLine | null }[] = [];
		let dels: ReviewHunkLine[] = [];
		let adds: ReviewHunkLine[] = [];
		const flush = () => {
			for (let i = 0; i < Math.max(dels.length, adds.length); i++) rows.push({ left: dels[i] ?? null, right: adds[i] ?? null });
			dels = [];
			adds = [];
		};
		for (const l of lines) {
			if (l.kind === "del") dels.push(l);
			else if (l.kind === "add" || l.kind === "rename") adds.push(l);
			else {
				flush();
				rows.push({ left: l, right: l });
			}
		}
		flush();
		return rows;
	}
</script>

<div class="flex min-w-0 flex-col gap-2" data-structure-diff={mode}>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
		<Segmented label="How to show the change" value={mode} onchange={(v) => onmode(v as StructureMode)} items={[{ value: "structure", label: "Structure" }, { value: "lines", label: "Lines" }, { value: "side", label: "Side by side" }]} />
		<span class="text-small text-fg-muted">{[counts.collapsed && `${counts.collapsed} unchanged or moved`, counts.rename && `${counts.rename} renamed`, counts.add && `${counts.add} added`, counts.del && `${counts.del} removed`].filter(Boolean).join(", ")}</span>
	</div>
	{#if hunks.length === 0}
		<p class="m-0 text-small text-fg-muted">The lines of this change are not kept in the digest (it is large).{#if onplain} <button type="button" class="min-h-6 border-none bg-transparent p-0 text-accent-text underline underline-offset-2" onclick={() => onplain()}>Open it in the plain diff</button>{/if}</p>
	{/if}
	{#each hunks as hunk, h (h)}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label={hunk.header} tabindex="0" class="overflow-x-auto rounded-control border border-line bg-bg-subtle font-mono text-small" data-structure-hunk={hunk.path}>
			<div class="border-b border-line px-3 py-1.5 text-fg-muted">{hunk.header}</div>
			{#if mode === "side"}
				<div class="min-w-max py-1">
					{#each sides(hunk.lines) as row, i (i)}
						{#if row.left?.kind === "collapsed"}
							<div class={cx("flex gap-2 px-3", ROW.collapsed)}><Icon name="chevron-right" size={12} class="mt-1 flex-none" /><span>{row.left.text}</span></div>
						{:else}
							<div class="grid grid-cols-2">
								{#each [row.left, row.right] as cell, side (side)}
									<div class={cx("flex gap-2 px-3", cell ? ROW[cell.kind] : "")}>
										<span class={GUTTER}>{cell ? ((side === 0 ? cell.oldLine : cell.newLine) ?? "") : ""}</span>
										<span class="whitespace-pre">{cell?.text ?? ""}</span>
									</div>
								{/each}
							</div>
						{/if}
					{/each}
				</div>
			{:else}
				<div class="min-w-max py-1">
					{#each shown(hunk.lines) as line, i (i)}
						{#if line.kind === "collapsed"}
							<div class={cx("flex gap-2 px-3", ROW.collapsed)} data-hunk-line="collapsed"><span class="w-[4.5rem] flex-none"></span><Icon name="chevron-right" size={12} class="mt-1 flex-none" /><span>{line.text}</span></div>
						{:else}
							<div class={cx("flex gap-2 px-3", ROW[line.kind])} data-hunk-line={line.kind}>
								<span class={GUTTER}>{line.oldLine ?? ""}</span>
								<span class={GUTTER}>{line.newLine ?? ""}</span>
								<span class="w-2.5 flex-none select-none text-fg-muted">{SIGN[line.kind]}</span>
								<span class="whitespace-pre">{line.text}</span>
							</div>
						{/if}
					{/each}
				</div>
			{/if}
			{#if hunk.omitted}<div class="border-t border-line px-3 py-1.5 text-fg-muted">{hunk.omitted} more lines: the plain diff has them.</div>{/if}
		</div>
	{/each}
	{#if hunks.length}
		<p class="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-muted" data-structure-legend>
			<span class="rounded-control bg-ok-bg px-1.5 text-fg">+ added</span>
			<span class="rounded-control bg-danger-bg px-1.5 text-fg">− removed</span>
			{#if mode === "structure"}<span class="rounded-control bg-info-bg px-1.5 text-fg">~ renamed</span>{/if}
			<span class="rounded-control bg-surface-hover px-1.5">grey: moved or unchanged, folded</span>
		</p>
	{/if}
</div>
