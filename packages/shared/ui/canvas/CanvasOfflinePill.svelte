<script lang="ts">
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** What it says. The spinner beside it shows the canvas is waiting for the runner to come back. */
		text?: string;
		/** A longer line for the tooltip: what is on screen meanwhile. */
		detail?: string;
		/** Red while the runner is away; yellow while only the connection lags (it usually clears by itself). */
		tone?: "danger" | "warn";
		/** Positioning classes from the canvas (top centre). */
		class?: string;
	}

	let { text = "Computer offline, read-only", detail, tone = "danger", class: klass = "" }: Props = $props();
</script>

<!-- Coloured, where the rest of the canvas chrome is neutral: nothing on the canvas can be changed while it shows. -->
<div
	role="status"
	title={detail}
	class={cx(
		"flex h-8 cursor-default items-center gap-2 whitespace-nowrap rounded-(--r-2) border px-3 text-(length:--text-sm)/(--lh) font-medium shadow-overlay",
		tone === "warn" ? "border-warn bg-warn-bg text-warn-text" : "border-danger bg-danger-bg text-danger-text",
		klass,
	)}
>
	<Spinner size={14} tone="current" />
	{text}
</div>
