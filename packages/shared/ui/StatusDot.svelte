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

	const TONES = { green: "bg-ok", red: "bg-danger", amber: "bg-warn", accent: "bg-accent", muted: "bg-fg-muted" };
</script>

<span
	class={cx("inline-block flex-none rounded-full", TONES[tone], halo && (tone === "amber" ? "shadow-[0_0_0_3px_color-mix(in_srgb,var(--warn)_25%,transparent)]" : "shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]"))}
	style="width:{size}px;height:{size}px"
	role={label ? "img" : undefined}
	aria-label={label}
></span>
