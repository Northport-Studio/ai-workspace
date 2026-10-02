<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		value: string;
		label?: string;
		placeholder?: string;
		rows?: number;
		disabled?: boolean;
		/** No border or background: for use inside a composed field. */
		bare?: boolean;
		class?: string;
		oninput?: (value: string) => void;
		onkeydown?: (event: KeyboardEvent) => void;
		onpaste?: (event: ClipboardEvent) => void;
	}

	let { value, label, placeholder, rows = 3, disabled = false, bare = false, class: klass = "", oninput, onkeydown, onpaste }: Props = $props();
</script>

<label class="flex flex-col gap-[7px] text-[12.5px] text-fg-3">
	{#if label}<span>{label}</span>{/if}
	<textarea
		{rows}
		{placeholder}
		{disabled}
		{value}
		oninput={(e) => oninput?.(e.currentTarget.value)}
		{onkeydown}
		{onpaste}
		class={cx(
			"w-full resize-none text-fg outline-none",
			bare ? "border-none bg-transparent p-0" : "rounded-[9px] border border-line-3 bg-input p-[11px] text-[13.5px] leading-[1.6] focus:border-accent/70",
			klass,
		)}
	></textarea>
</label>
