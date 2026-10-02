<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		tone?: "green" | "red" | "amber" | "accent" | "muted";
		size?: number;
		/** Soft ring around the dot: an agent is running. */
		halo?: boolean;
		label?: string;
	}

	let { tone = "green", size = 8, halo = false, label }: Props = $props();

	const TONES = { green: "bg-green", red: "bg-red", amber: "bg-amber", accent: "bg-accent", muted: "bg-fg-7" };
</script>

<span
	class={cx("inline-block flex-none rounded-full", TONES[tone], halo && "shadow-[0_0_0_3px_rgba(157,124,255,.25)]")}
	style="width:{size}px;height:{size}px"
	role={label ? "img" : undefined}
	aria-label={label}
></span>
