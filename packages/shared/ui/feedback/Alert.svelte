<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export type AlertTone = "info" | "success" | "warning" | "danger";

	export const ALERT_ICON: Record<AlertTone, IconName> = {
		info: "info",
		success: "circle-check",
		warning: "triangle-alert",
		danger: "octagon-alert",
	};
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class" | "title" | "children"> {
		/** Pane's `.p-alert`: a notice inside a page or a dialog. `danger` is announced at once (`role="alert"`). */
		tone?: AlertTone;
		title: string;
		/** `bar`: a full-width strip with square corners, the actions at the end of the line. */
		bar?: boolean;
		/** A coloured edge on the left. */
		edge?: boolean;
		class?: string;
		children?: Snippet;
		/** Buttons under the text. */
		action?: Snippet;
	}

	let { tone = "info", title, bar = false, edge = false, class: klass = "", children, action, ...rest }: Props = $props();
</script>

<div {...rest} class={cx("p-alert", tone, bar && "bar", edge && "edge", klass)} role={tone === "danger" ? "alert" : "status"}>
	<Icon name={ALERT_ICON[tone]} class="p-i" />
	<div class="p-alert-body">
		<div class="p-alert-title">{title}</div>
		{#if children}<div class="p-alert-text">{@render children()}</div>{/if}
		{#if action}<div class="p-alert-actions">{@render action()}</div>{/if}
	</div>
</div>
