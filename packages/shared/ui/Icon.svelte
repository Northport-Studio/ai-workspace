<script lang="ts">
	import { ICONS, type IconName } from "./icons.ts";

	interface Props {
		name: IconName;
		size?: number;
		class?: string;
		/** Filled glyphs (e.g. the GitHub mark) instead of strokes. */
		filled?: boolean;
	}

	let { name, size = 16, class: klass = "", filled = name === "github" }: Props = $props();
</script>

<svg
	class={klass}
	width={size}
	height={size}
	viewBox="0 0 16 16"
	fill={filled ? "currentColor" : "none"}
	stroke={filled ? "none" : "currentColor"}
	stroke-width="1.5"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	<path d={ICONS[name]} />
</svg>
