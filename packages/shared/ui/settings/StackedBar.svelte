<script lang="ts" module>
	/** Fixed hues, in this order; `muted` is for what is set aside (archived, free). */
	export type StackedTone = "violet" | "orange" | "blue" | "muted";

	export interface StackedSegment {
		id: string;
		/** Whose share this is: "Workspace files", a project's title. */
		label: string;
		/** The amount, in any unit: widths are shares of the sum (or of `total`). */
		value: number;
		/** The amount in words: "1.2 GB". */
		text: string;
		tone: StackedTone;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		segments: StackedSegment[];
		/** What the bar shows as a whole, for assistive technology: "Storage by owner". */
		label: string;
		/** What the full width stands for. Omit to use the sum of the segments. */
		total?: number;
		/** The numbers are old: the fills go grey. */
		stale?: boolean;
	}

	let { segments, label, total, stale = false }: Props = $props();

	const TONES: Record<StackedTone, string> = { violet: "bg-accent-hover", orange: "bg-surface-active", blue: "bg-surface-active", muted: "bg-fg-muted" };
	const shown = $derived(segments.filter((segment) => segment.value > 0));
	const whole = $derived(Math.max(total ?? 0, shown.reduce((sum, segment) => sum + segment.value, 0)));
	/** The segment under the pointer (or focused in the legend): the others step back. */
	let active = $state<string | null>(null);
	const share = (value: number) => (whole > 0 ? `${((value / whole) * 100).toFixed(value / whole < 0.1 ? 1 : 0)}%` : "0%");
</script>

<div class="flex min-w-0 flex-col gap-[9px]" data-stacked-bar={label}>
	<!-- The 2px gaps between the fills are the surface showing through: no borders around the segments. -->
	<div role="img" aria-label={`${label}: ${shown.map((segment) => `${segment.label} ${segment.text}`).join(", ") || "nothing"}`} class="flex h-[10px] w-full gap-[2px] overflow-hidden rounded-control bg-line">
		{#each shown as segment (segment.id)}
			<span
				role="presentation"
				class={cx("h-full min-w-[3px] transition-opacity duration-100", stale ? "bg-fg-muted" : TONES[segment.tone], active && active !== segment.id && "opacity-35")}
				style="flex:{segment.value} 1 0"
				title={`${segment.label} · ${segment.text} · ${share(segment.value)}`}
				data-segment={segment.id}
				onpointerenter={() => (active = segment.id)}
				onpointerleave={() => (active = null)}
			></span>
		{/each}
	</div>
	<ul class="m-0 flex list-none flex-wrap gap-x-[16px] gap-y-[5px] p-0">
		{#each shown as segment (segment.id)}
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<li class={cx("flex min-w-0 items-center gap-[6px] text-small transition-opacity duration-100", active && active !== segment.id && "opacity-50")} data-legend={segment.id} onpointerenter={() => (active = segment.id)} onpointerleave={() => (active = null)}>
				<span class={cx("h-[8px] w-[8px] flex-none rounded-control", stale ? "bg-fg-muted" : TONES[segment.tone])}></span>
				<span class="min-w-0 max-w-[180px] truncate text-fg-muted" title={segment.label}>{segment.label}</span>
				<span class="flex-none font-mono text-small tabular-nums text-fg-muted">{segment.text}</span>
			</li>
		{:else}
			<li class="text-small text-fg-muted">Nothing measured yet.</li>
		{/each}
	</ul>
</div>
