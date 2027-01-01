<script module lang="ts">
	import sprite from "@yard/pane/icons.svg?url";
	import { iconHref, iconPx, iconStroke, setIconSprite, type IconName, type IconSize } from "./icons.ts";

	setIconSprite(sprite);
</script>

<script lang="ts">
	interface Props {
		/** A Lucide id from Pane's sprite (an older Yard name still resolves, through `ICON_MAP`). */
		name: IconName;
		/** Pane's sizes (xs 12, sm 14, md 16, lg 20, xl 32) or pixels. 20px unless said. */
		size?: IconSize | number;
		class?: string;
		/** Accessible name for an icon that carries meaning on its own (a status icon without a word next to it). */
		label?: string;
	}

	let { name, size = 20, class: klass = "", label }: Props = $props();
	const px = $derived(iconPx(size));
</script>

<svg
	class={klass}
	width={px}
	height={px}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={iconStroke(px)}
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? "img" : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : "true"}
	focusable="false"
>
	<use href={iconHref(name)} />
</svg>
