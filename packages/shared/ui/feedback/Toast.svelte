<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export type ToastTone = "neutral" | "info" | "success" | "warning" | "danger";

	export const TOAST_ICON: Record<ToastTone, IconName> = {
		neutral: "info",
		info: "info",
		success: "circle-check",
		warning: "triangle-alert",
		danger: "octagon-alert",
	};
</script>

<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class" | "title"> {
		/** Pane's `.p-toast`: one short sentence about what just happened. `danger` is announced at once. */
		tone?: ToastTone;
		title: string;
		/** Instead of the tone's icon. */
		icon?: IconName;
		/** One action in the toast (Undo, Open), with the keys that press it too ("⌘Z"). */
		action?: { label: string; keys?: string; onpress: () => void };
		ondismiss?: () => void;
		class?: string;
	}

	let { tone = "neutral", title, icon, action, ondismiss, class: klass = "", ...rest }: Props = $props();
</script>

<div {...rest} class={cx("p-toast", tone !== "neutral" && tone, klass)} role={tone === "danger" ? "alert" : "status"}>
	<Icon name={icon ?? TOAST_ICON[tone]} class="p-i" />
	<span class="p-toast-text">{title}</span>
	{#if action}
		{#if action.keys}<span class="p-shortcut" aria-hidden="true">{action.keys}</span>{/if}
		<button type="button" class="p-toast-action" data-toast-action onclick={action.onpress}>{action.label}</button>
	{/if}
	{#if ondismiss}<button type="button" class="p-toast-close" aria-label="Dismiss" onclick={ondismiss}><Icon name="x" class="p-i" /></button>{/if}
</div>
