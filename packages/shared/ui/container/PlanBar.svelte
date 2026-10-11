<script lang="ts" module>
	export { progressShares, progressText, type ProgressCount, type ProgressShares } from "./plan-bar.ts";
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import { progressShares, progressText } from "./plan-bar.ts";

	interface Props {
		done: number;
		/** Being worked on right now: the blue part after the green one. */
		active?: number;
		total: number;
		/** What is counted, plural: it names the bar for a screen reader ("5 of 12 steps done, 3 in progress"). */
		unit?: string;
		/** `sm` a hairline for a row, `md` for a card. */
		size?: "sm" | "md";
		/** The work waits on a person (a question, criteria still open): the filled part turns yellow. */
		warn?: boolean;
		/** Under the bar, what its parts are: "5 done, 42%", "3 in progress, 25%", "4 left". */
		legend?: boolean;
	}

	let { done, active = 0, total, unit = "steps", size = "md", warn = false, legend = false }: Props = $props();

	const shares = $derived(progressShares({ done, active, total }));
	const width = (n: number) => (shares.total > 0 ? (n / shares.total) * 100 : 0);
</script>

<!-- Spans throughout: a project's row is a button, which holds no block elements. -->
<span class={cx("flex overflow-hidden rounded-control", size === "sm" ? "h-[3px] bg-line" : "h-2 bg-surface-active")} role="img" aria-label={progressText(shares, unit)} data-progress-bar data-blocked={warn || undefined}>
	<span class={cx("block h-full", warn ? "bg-warn" : "bg-ok")} style="width:{width(shares.done)}%" data-progress-part="done"></span>
	<span class={cx("block h-full", warn ? "bg-warn" : "bg-info")} style="width:{width(shares.active)}%" data-progress-part="active"></span>
</span>
{#if legend}
	<span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-fg-muted" data-progress-legend>
		<span class="inline-flex items-center gap-1.5"><span class={cx("size-2 rounded-full", warn ? "bg-warn" : "bg-ok")} aria-hidden="true"></span>{shares.done} done, {shares.donePercent}%</span>
		{#if shares.active > 0}
			<span class="inline-flex items-center gap-1.5"><span class={cx("size-2 rounded-full", warn ? "bg-warn" : "bg-info")} aria-hidden="true"></span>{shares.active} in progress, {shares.activePercent}%</span>
		{/if}
		{#if shares.left > 0}
			<span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-surface-active" aria-hidden="true"></span>{shares.left} left</span>
		{/if}
	</span>
{/if}
