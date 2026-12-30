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
	import { PANE_TONE } from "./tone.ts";

	interface Props {
		/** The word, in sentence case: "Running", "Needs input", "Failed", "Draft", "Merged". */
		label: string;
		tone?: StatusTone;
		/** `chip` Pane's `.p-badge` with the tone's icon, `plain` the icon and word on the row's background, `icon` the icon alone (rails), named by the label, `banner` Pane's `.p-alert` at the top of a page, with `children` under it. */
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

	/** Pane's icon language: success `circle-check`, warning `triangle-alert`, danger `circle-x`, info a turning loader. */
	const ICON: Record<StatusTone, IconName> = { ok: "circle-check", warn: "triangle-alert", danger: "circle-x", info: "loader-circle", neutral: "circle" };
	const BANNER_ICON: Record<StatusTone, IconName> = { ...ICON, info: "info", danger: "octagon-alert" };
	const pane = $derived(PANE_TONE[tone]);
</script>

{#if variant === "banner"}
	<!-- A word with its tone, never a colour alone. -->
	<div class={cx("p-alert", pane, "y-status-banner", klass)} role="status" data-status={tone}>
		<Icon name={icon ?? BANNER_ICON[tone]} class="p-i lg" />
		<div class="p-alert-body">
			<div class="p-alert-title">{label}</div>
			{#if children}<div class="p-alert-text">{@render children()}</div>{/if}
		</div>
	</div>
{:else if variant === "icon"}
	<span class={cx("y-status-icon", pane, klass)} role="img" aria-label={title && title !== label ? `${label}: ${title}` : label} data-tip={title ?? label} data-status={tone}>
		<Icon name={icon ?? ICON[tone]} class={cx("p-i", spin && "spin")} />
	</span>
{:else}
	<span class={cx(variant === "chip" ? "p-badge" : "y-status-plain", pane, "min-w-0", klass)} {title} data-status={tone}>
		<!-- The word is cut with an ellipsis only where a caller lets the status shrink (`min-w-0 shrink`).
		     `leading-normal`: the badge's line-height 1 under `truncate`'s overflow cut the descenders (g, y). -->
		<Icon name={icon ?? ICON[tone]} class="p-i xs" /><span class="min-w-0 truncate leading-normal">{label}</span>
	</span>
{/if}

<style>
	.y-status-icon {
		display: inline-grid;
		flex: none;
		place-items: center;
		color: var(--_c, var(--text-2));
	}
	.y-status-plain {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: var(--s1);
		white-space: nowrap;
		font-size: var(--text-sm);
		font-weight: var(--w-medium);
		color: var(--_c, var(--text-2));
	}
	:is(.y-status-icon, .y-status-plain).success {
		--_c: var(--success-text);
	}
	:is(.y-status-icon, .y-status-plain).warning {
		--_c: var(--warning-text);
	}
	:is(.y-status-icon, .y-status-plain).danger {
		--_c: var(--danger-text);
	}
	:is(.y-status-icon, .y-status-plain).info {
		--_c: var(--info-text);
	}
	.y-status-banner {
		padding: var(--s3) var(--s4);
	}
	.y-status-banner .p-alert-title {
		font-size: var(--text-lg);
	}
</style>
