<script lang="ts" module>
	/** Pane's badge tones; `outline` is a neutral kind label on the row's background. */
	export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info" | "outline";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class" | "children"> {
		/** Pane's `.p-badge`: a short word with a tone ("Draft", "Beta", "3 failing"). */
		tone?: BadgeTone;
		/** A filled badge in the tone's colour. */
		solid?: boolean;
		icon?: IconName;
		class?: string;
		children: Snippet;
	}

	let { tone = "neutral", solid = false, icon, class: klass = "", children, ...rest }: Props = $props();
</script>

<span {...rest} class={cx("p-badge", tone !== "neutral" && tone, solid && "solid", klass)}>
	{#if icon}<Icon name={icon} class="p-i" />{/if}{@render children()}
</span>
