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

<label class="flex flex-col gap-1.5 text-small text-fg">
	{#if label}<span class="font-medium">{label}</span>{/if}
	<textarea
		{rows}
		{placeholder}
		{disabled}
		{value}
		oninput={(e) => oninput?.(e.currentTarget.value)}
		{onkeydown}
		{onpaste}
		class={cx(
			"w-full resize-none text-fg placeholder:text-fg-muted",
			bare
				? "border-none bg-transparent p-0 outline-none"
				: "rounded-control border border-gray-9 bg-surface px-3 py-2 text-body transition-colors duration-150 focus:border-focus",
			disabled && "opacity-60",
			klass,
		)}
	></textarea>
</label>
