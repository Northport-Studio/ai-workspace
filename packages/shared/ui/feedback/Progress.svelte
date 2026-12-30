<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class"> {
		/** Done, 0 to 100. Leave it out for a bar that runs without an end (`indeterminate`). */
		value?: number;
		tone?: "accent" | "success" | "warning" | "danger";
		/** The bar's name for screen readers ("Uploading report.pdf"). */
		label?: string;
		/** Pane's 6px bar instead of 4px. */
		large?: boolean;
		class?: string;
	}

	let { value, tone = "accent", label, large = false, class: klass = "", ...rest }: Props = $props();

	const v = $derived(value === undefined ? undefined : Math.max(0, Math.min(100, value)));
</script>

<div
	{...rest}
	class={cx("p-progress", tone !== "accent" && tone, v === undefined && "indeterminate", large && "lg", klass)}
	style:--v={v === undefined ? undefined : `${v}%`}
	role="progressbar"
	aria-valuemin={0}
	aria-valuemax={100}
	aria-valuenow={v}
	aria-label={label}
>
	<span></span>
</div>
