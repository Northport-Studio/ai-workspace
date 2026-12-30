<script lang="ts" module>
	/** Fixed grey fills, darkest first; `muted` is for what is set aside (archived, free). */
	export type StackedTone = "darkest" | "dark" | "mid" | "muted";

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

	const TONES: Record<StackedTone, string> = { darkest: "bg-(--text)", dark: "bg-(--text-3)", mid: "bg-(--track)", muted: "bg-(--line-strong)" };
	const shown = $derived(segments.filter((segment) => segment.value > 0));
	const whole = $derived(Math.max(total ?? 0, shown.reduce((sum, segment) => sum + segment.value, 0)));
	/** The segment under the pointer (or focused in the legend): the others step back. */
	let active = $state<string | null>(null);
	const share = (value: number) => (whole > 0 ? `${((value / whole) * 100).toFixed(value / whole < 0.1 ? 1 : 0)}%` : "0%");
</script>

<div class="flex min-w-0 flex-col gap-2" data-stacked-bar={label}>
	<!-- The 2px gaps between the fills are the surface showing through: no borders around the segments. -->
	<div role="img" aria-label={`${label}: ${shown.map((segment) => `${segment.label} ${segment.text}`).join(", ") || "nothing"}`} class="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-(--r-2) bg-(--hover)">
		{#each shown as segment (segment.id)}
			<span
				role="presentation"
				class={cx("h-full min-w-[3px] transition-opacity duration-100", stale ? "bg-fg-muted" : TONES[segment.tone], active && active !== segment.id && "opacity-35")}
				style="flex:{segment.value} 1 0"
				title={`${segment.label}: ${segment.text}, ${share(segment.value)}`}
				data-segment={segment.id}
				onpointerenter={() => (active = segment.id)}
				onpointerleave={() => (active = null)}
			></span>
		{/each}
	</div>
	<ul class="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
		{#each shown as segment (segment.id)}
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<li class={cx("flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh)", active === segment.id && "font-medium")} data-legend={segment.id} onpointerenter={() => (active = segment.id)} onpointerleave={() => (active = null)}>
				<span class={cx("h-2.5 w-2.5 flex-none rounded-(--r-2)", stale ? "bg-fg-muted" : TONES[segment.tone])}></span>
				<span class="min-w-0 max-w-[180px] truncate text-fg" title={segment.label}>{segment.label}</span>
				<span class="flex-none text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)">{segment.text}</span>
			</li>
		{:else}
			<li class="text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing measured yet.</li>
		{/each}
	</ul>
</div>
