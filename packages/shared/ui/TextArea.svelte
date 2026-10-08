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

<label class="flex flex-col gap-[7px] text-small text-fg-muted">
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
			bare ? "border-none bg-transparent p-0" : "rounded-panel border border-line-strong bg-bg p-[11px] text-small focus:border-accent",
			klass,
		)}
	></textarea>
</label>
