<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";

	interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class"> {
		/** Pane's `.p-count`: a number on a tab, a sidebar row or a toolbar button. */
		value: number | string;
		/** `accent` for unread, `muted` for a plain tally, `danger` for failures. */
		tone?: "accent" | "muted" | "danger";
		class?: string;
	}

	let { value, tone = "accent", class: klass = "", ...rest }: Props = $props();
</script>

<span {...rest} class={cx("p-count", tone !== "accent" && tone, klass)}>{value}</span>
