<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		/** Pane's sizes (`sm` 12, `md` 16, `lg` 24, ring included), or the inner diameter in px with the 2px ring outside it. */
		size?: "sm" | "md" | "lg" | number;
		/** `accent` Pane's accent arc; `current` follows the text colour (inside buttons). */
		tone?: "accent" | "current";
		/** What a screen reader hears. */
		label?: string;
		class?: string;
	}

	let { size = "md", tone = "accent", label = "Working", class: klass = "" }: Props = $props();
	const px = $derived(typeof size === "number" ? size + 4 : null);
</script>

<span
	class={cx("p-spinner", typeof size === "string" && size !== "md" && size, tone === "current" && "p-spinner-current", klass)}
	style={px ? `width:${px}px;height:${px}px` : undefined}
	role="status"
	aria-label={label}
></span>

<style>
	:global(.p-spinner.p-spinner-current) {
		border-color: color-mix(in srgb, currentColor 30%, transparent);
		border-top-color: currentColor;
	}
</style>
