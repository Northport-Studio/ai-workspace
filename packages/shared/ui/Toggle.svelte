<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		checked: boolean;
		/** Accessible name; callers render the visible label next to the switch. */
		label: string;
		disabled?: boolean;
		onchange?: (checked: boolean) => void;
	}

	let { checked, label, disabled = false, onchange }: Props = $props();
</script>

<!-- 24px tall. Off: a white knob on gray-9; on: a page-coloured knob on the olive accent text (white on olive in
     light, near-black on bright lichen in dark), so the knob reads in both themes. The track is drawn inside the button:
     where a phone's sheet makes every control at least 44px, the button grows around it and the switch keeps its shape. -->
<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	{disabled}
	onclick={() => onchange?.(!checked)}
	class={cx("relative grid h-6 w-10 flex-none place-items-center border-none bg-transparent p-0", disabled && "opacity-50")}
>
	<span class={cx("relative block h-6 w-10 rounded-full transition-colors duration-150", checked ? "bg-accent-text" : "bg-gray-9")}>
		<span
			class={cx("absolute top-[3px] h-[18px] w-[18px] rounded-full transition-[left] duration-150", checked ? "bg-bg" : "bg-white")}
			style="left:{checked ? 19 : 3}px"
		></span>
	</span>
</button>
