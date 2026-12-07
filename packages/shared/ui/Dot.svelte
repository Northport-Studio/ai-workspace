<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "./cx.ts";
	import type { StatusTone } from "./Status.svelte";
	import { TONE_BG } from "./tone.ts";

	interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class" | "children"> {
		/** The status it marks, in that tone's fill (`--ok`, `--warn`, `--danger`, `--info`; neutral is the muted text colour). */
		tone: StatusTone;
		/** The word a screen reader hears. Without one the dot is decoration: the word must be beside it, or in its button's label. */
		label?: string;
		/** 6, 8 or 10px. */
		size?: 6 | 8 | 10;
		/** Placement (`absolute right-1 top-1`) or a ring that cuts it from an avatar (`ring-2 ring-surface`). Not a colour: the tone is the colour. */
		class?: string;
	}

	let { tone, label, size = 8, class: klass = "", ...rest }: Props = $props();

	const SIZE = { 6: "size-1.5", 8: "size-2", 10: "size-2.5" } as const;
</script>

<!-- A status dot: never the only sign of the state (docs/design/README.md), so it carries a word or sits beside one. -->
<span {...rest} class={cx("inline-block flex-none rounded-full", SIZE[size], TONE_BG[tone], klass)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"} data-dot={tone}></span>
