<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Number of segments (3 in the sidebar: draft, working, done). */
		total: number;
		/** 1-based segment in progress: earlier ones are done, 0 means none has started. */
		current: number;
		label?: string;
	}

	let { total, current, label = "Progress" }: Props = $props();
</script>

<div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(total, Math.max(0, current))} class="flex gap-0.5">
	{#each { length: total }, i (i)}
		<span class={cx("h-1 flex-1 rounded-full", i + 1 < current ? "bg-accent-text" : i + 1 === current ? "bg-fg-muted" : "bg-line-strong")}></span>
	{/each}
</div>
