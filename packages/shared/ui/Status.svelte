<script lang="ts" module>
	/**
	 * `ok` running well or done, `warn` waiting or needs input, `danger` failed or conflict, `info` working,
	 * `neutral` draft, stopped, closed.
	 */
	export type StatusTone = "ok" | "warn" | "danger" | "info" | "neutral";
</script>

<script lang="ts">
	import { cx } from "./cx.ts";
	import Icon from "./Icon.svelte";
	import type { IconName } from "./icons.ts";

	interface Props {
		/** The word, in sentence case: "Running", "Needs input", "Failed", "Draft", "Merged". */
		label: string;
		tone?: StatusTone;
		/** `chip` a filled chip, `plain` the icon and word on the row's background, `icon` the icon alone (rails), named by the label. */
		variant?: "chip" | "plain" | "icon";
		/** Overrides the tone's icon. */
		icon?: IconName;
		/** The longer explanation, in the tooltip. */
		title?: string;
		class?: string;
	}

	let { label, tone = "neutral", variant = "chip", icon, title, class: klass = "" }: Props = $props();

	const ICON: Record<StatusTone, IconName> = { ok: "check-circle", warn: "alert", danger: "x-circle", info: "loader", neutral: "circle" };
	const CHIP: Record<StatusTone, string> = {
		ok: "bg-ok-bg text-ok-text",
		warn: "bg-warn-bg text-warn-text",
		danger: "bg-danger-bg text-danger-text",
		info: "bg-info-bg text-info-text",
		neutral: "bg-surface-hover text-fg-muted",
	};
	const TEXT: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg-muted" };
</script>

{#if variant === "icon"}
	<span class={cx("inline-grid flex-none place-items-center", TEXT[tone], klass)} role="img" aria-label={label} data-tip={title ?? label} data-status={tone}>
		<Icon name={icon ?? ICON[tone]} size={16} />
	</span>
{:else}
	<span
		class={cx(
			"inline-flex flex-none items-center gap-1.5 whitespace-nowrap text-small font-medium",
			variant === "chip" ? cx("h-6 rounded-control px-2", CHIP[tone]) : TEXT[tone],
			klass,
		)}
		{title}
		data-status={tone}
	>
		<!-- The word is cut with an ellipsis only where a caller lets the status shrink (`min-w-0 shrink`). -->
		<Icon name={icon ?? ICON[tone]} size={14} class="flex-none" /><span class="min-w-0 truncate">{label}</span>
	</span>
{/if}
