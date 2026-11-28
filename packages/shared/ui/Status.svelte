<script lang="ts" module>
	/**
	 * `ok` running well or done, `warn` waiting or needs input, `danger` failed or conflict, `info` working,
	 * `neutral` draft, stopped, closed.
	 */
	export type StatusTone = "ok" | "warn" | "danger" | "info" | "neutral";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "./cx.ts";
	import Icon from "./Icon.svelte";
	import type { IconName } from "./icons.ts";

	interface Props {
		/** The word, in sentence case: "Running", "Needs input", "Failed", "Draft", "Merged". */
		label: string;
		tone?: StatusTone;
		/** `chip` a filled chip, `plain` the icon and word on the row's background, `icon` the icon alone (rails), named by the label, `banner` the sentence at the top of a page, with `children` under it. */
		variant?: "chip" | "plain" | "icon" | "banner";
		/** `banner`: under the sentence. */
		children?: Snippet;
		/** Overrides the tone's icon. */
		icon?: IconName;
		/** `icon`: it turns, for something at work. */
		spin?: boolean;
		/** The longer explanation, in the tooltip. */
		title?: string;
		class?: string;
	}

	let { label, tone = "neutral", variant = "chip", icon, spin = false, title, children, class: klass = "" }: Props = $props();

	const ICON: Record<StatusTone, IconName> = { ok: "check-circle", warn: "alert", danger: "x-circle", info: "loader", neutral: "circle" };
	const BANNER_ICON: Record<StatusTone, IconName> = { ...ICON, info: "info" };
	const CHIP: Record<StatusTone, string> = {
		ok: "bg-ok-bg text-ok-text",
		warn: "bg-warn-bg text-warn-text",
		danger: "bg-danger-bg text-danger-text",
		info: "bg-info-bg text-info-text",
		neutral: "bg-surface-hover text-fg-muted",
	};
	const TEXT: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-fg-muted" };
</script>

{#if variant === "banner"}
	<!-- A word with its tone, never a colour alone. -->
	<div class={cx("flex flex-col gap-1 rounded-panel px-5 py-4", CHIP[tone], klass)} role="status" data-status={tone}>
		<strong class="flex items-center gap-2.5 text-body font-semibold sm:text-h3"><Icon name={icon ?? BANNER_ICON[tone]} size={22} />{label}</strong>
		{#if children}<span class="text-small">{@render children()}</span>{/if}
	</div>
{:else if variant === "icon"}
	<span class={cx("inline-grid flex-none place-items-center", TEXT[tone], klass)} role="img" aria-label={title && title !== label ? `${label}: ${title}` : label} data-tip={title ?? label} data-status={tone}>
		<Icon name={icon ?? ICON[tone]} size={16} class={spin ? "animate-spin" : ""} />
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
