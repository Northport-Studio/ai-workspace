<script lang="ts">
	import { ICONS, type IconName } from "./icons.ts";

	interface Props {
		name: IconName;
		/** 20px is the set's size; 16px inline in small text. */
		size?: number;
		class?: string;
		/** Accessible name for an icon that carries meaning on its own (a status icon without a word next to it). */
		label?: string;
	}

	let { name, size = 20, class: klass = "", label }: Props = $props();
	// The set is drawn on a 24-unit grid; the stroke stays 1.5px whatever size the icon is drawn at.
	const stroke = $derived((1.5 * 24) / size);
</script>

<svg
	class={klass}
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={stroke}
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? "img" : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : "true"}
	focusable="false"
>
	{@html ICONS[name]}
</svg>
