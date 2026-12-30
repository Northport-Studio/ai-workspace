<script lang="ts" module>
	import type { StatusTone } from "./Status.svelte";

	/** Yard's status tones and Pane's own names for them (`StatusDot`): `success` is `ok`, `warning` is `warn`; `accent` and `idle` (an empty ring) are Pane's. */
	export type DotTone = StatusTone | "success" | "warning" | "accent" | "idle";

	/** The `.p-status` modifier for a tone. */
	export const DOT_CLASS: Record<DotTone, string> = { ok: "success", success: "success", warn: "warning", warning: "warning", danger: "danger", info: "info", accent: "accent", idle: "idle", neutral: "" };
</script>

<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "./cx.ts";

	interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class" | "children"> {
		/** The status it marks, in that tone's fill (Pane's `.p-status`; neutral is the muted text colour). */
		tone?: DotTone;
		/** The word a screen reader hears. Without one the dot is decoration: the word must be beside it, or in its button's label. */
		label?: string;
		/** 6, 8 (Pane's) or 10px. */
		size?: 6 | 8 | 10;
		/** A live state (working, connecting): Pane's slow pulse ring. */
		pulse?: boolean;
		/** Placement (`absolute right-1 top-1`) or a ring that cuts it from an avatar. Not a colour: the tone is the colour. */
		class?: string;
	}

	let { tone = "neutral", label, size = 8, pulse = false, class: klass = "", ...rest }: Props = $props();
</script>

<!-- A status dot (`StatusDot`): never the only sign of the state, so it carries a word or sits beside one. -->
<span
	{...rest}
	class={cx("p-status", DOT_CLASS[tone], pulse && "pulse", klass)}
	style={size === 8 ? undefined : `width:${size}px;height:${size}px`}
	role={label ? "img" : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : "true"}
	data-dot={tone}
></span>
