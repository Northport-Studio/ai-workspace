<script lang="ts">
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** What it says. The spinner beside it shows the canvas is waiting for the runner to come back. */
		text?: string;
		/** A longer line for the tooltip: what is on screen meanwhile. */
		detail?: string;
		/** Positioning classes from the canvas (top centre). */
		class?: string;
	}

	let { text = "Runner offline · read-only", detail, class: klass = "" }: Props = $props();
</script>

<!-- Red, where the rest of the canvas chrome is neutral: nothing on the canvas can be changed while it shows. -->
<div
	role="status"
	title={detail}
	class={cx(
		"flex cursor-default items-center gap-[9px] whitespace-nowrap rounded-full border border-danger bg-[color-mix(in_srgb,var(--danger)_16%,var(--surface))] py-[7px] pl-[11px] pr-[14px] text-small font-semibold text-danger-text shadow-overlay",
		klass,
	)}
>
	<Spinner size={10} tone="current" class="text-danger-text" />
	{text}
</div>
