<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		checked: boolean;
		label: string;
		disabled?: boolean;
		onchange?: (checked: boolean) => void;
	}

	let { checked, label, disabled = false, onchange }: Props = $props();
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	{disabled}
	onclick={() => onchange?.(!checked)}
	class={cx("relative h-[22px] w-[38px] flex-none rounded-full border-none p-0 transition-colors duration-150", checked ? "bg-accent" : "bg-line-strong", disabled && "opacity-50")}
>
	<span class="absolute top-[3px] h-[16px] w-[16px] rounded-full bg-white transition-[left] duration-150" style="left:{checked ? 19 : 3}px"></span>
</button>
