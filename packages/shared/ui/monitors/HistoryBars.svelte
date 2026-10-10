<script lang="ts" module>
	/** One run or execution of a history strip, oldest first. */
	export interface HistoryBar {
		tone: "ok" | "warn" | "danger" | "info" | "neutral";
		/** What it was, in words, for its tooltip: "Passed, 212 ms, 2 min ago". */
		label: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		bars: HistoryBar[];
		/** What the strip is, for assistive technology: "Last 30 runs". */
		label: string;
		/** Room for this many bars; fewer runs leave the start empty, so strips line up in a table. */
		slots?: number;
		/** Height of a bar in px. */
		height?: number;
		class?: string;
	}

	let { bars, label, slots = bars.length, height = 20, class: klass = "" }: Props = $props();

	const TONE: Record<HistoryBar["tone"], string> = { ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", neutral: "bg-line-strong" };
	const shown = $derived(bars.slice(-Math.max(1, slots)));
	const empty = $derived(Math.max(0, slots - shown.length));
	const counts = $derived.by(() => {
		const failed = shown.filter((b) => b.tone === "danger").length;
		const warned = shown.filter((b) => b.tone === "warn").length;
		return `${shown.length} ${shown.length === 1 ? "run" : "runs"}${failed ? `, ${failed} failed` : ""}${warned ? `, ${warned} inconclusive or late` : ""}`;
	});
</script>

<!-- A run is a bar in its status colour; the words are in each bar's tooltip and in the strip's name. -->
<span class={cx("inline-flex flex-none items-end gap-[2px]", klass)} role="img" aria-label="{label}: {shown.length ? counts : 'none yet'}" data-history-bars>
	{#each { length: empty } as _, i (i)}
		<span class="w-[5px] bg-surface-hover" style="height:{height}px" aria-hidden="true"></span>
	{/each}
	{#each shown as bar, i (i)}
		<span class={cx("w-[5px]", TONE[bar.tone])} style="height:{height}px" data-tip={bar.label} data-bar={bar.tone}></span>
	{/each}
</span>
