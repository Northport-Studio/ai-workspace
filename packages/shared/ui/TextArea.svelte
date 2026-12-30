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
		/** Grows with its text from `rows` up to `maxRows` (then scrolls), instead of keeping its height. */
		autosize?: boolean;
		/** The most rows an `autosize` field grows to. */
		maxRows?: number;
		/** Its accessible name when there is no visible `label`. */
		ariaLabel?: string;
		autofocus?: boolean;
		class?: string;
		oninput?: (value: string) => void;
		onkeydown?: (event: KeyboardEvent) => void;
		onpaste?: (event: ClipboardEvent) => void;
		onkeyup?: (event: KeyboardEvent) => void;
		onclick?: (event: MouseEvent) => void;
		onfocus?: (event: FocusEvent) => void;
		onblur?: (event: FocusEvent) => void;
		/** Receives the text box, to focus it or read its caret from outside. */
		onfield?: (field: HTMLTextAreaElement) => void;
		/** Set on the text box itself, for tests and callers that look it up. */
		data?: Record<string, string | boolean | undefined>;
	}

	let { value, label, placeholder, rows = 3, disabled = false, bare = false, autosize = false, maxRows = 10, ariaLabel, autofocus = false, class: klass = "", oninput, onkeydown, onpaste, onkeyup, onclick, onfocus, onblur, onfield, data = {} }: Props = $props();

	let field = $state<HTMLTextAreaElement>();

	$effect(() => {
		if (field) onfield?.(field);
	});

	$effect(() => {
		if (field && autofocus) field.focus();
	});

	// Grow with the content, from `rows` to `maxRows`: the line height, padding and border are read from the field itself.
	function size(el: HTMLTextAreaElement) {
		const style = getComputedStyle(el);
		const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
		const line = px("line-height") || 24;
		const border = px("border-top-width") + px("border-bottom-width");
		const edge = px("padding-top") + px("padding-bottom") + border;
		el.style.height = "auto";
		const max = Math.max(rows, maxRows) * line + edge;
		el.style.height = `${Math.min(Math.max(el.scrollHeight + border, rows * line + edge), max)}px`;
		el.style.overflowY = el.scrollHeight + border > max ? "auto" : "hidden";
	}

	$effect(() => {
		void value;
		if (autosize && field) size(field);
	});

	// Its width settles after it is drawn (fonts, a popover placed): the height follows it.
	$effect(() => {
		const el = field;
		if (!autosize || !el || typeof ResizeObserver === "undefined") return;
		let width = el.clientWidth;
		const watch = new ResizeObserver(() => {
			if (el.clientWidth === width) return;
			width = el.clientWidth;
			size(el);
		});
		watch.observe(el);
		let live = true;
		void document.fonts?.ready.then(() => live && size(el));
		return () => {
			live = false;
			watch.disconnect();
		};
	});
</script>

<label class="flex flex-col gap-1.5 text-small text-fg">
	{#if label}<span class="font-medium">{label}</span>{/if}
	<textarea
		bind:this={field}
		{rows}
		{placeholder}
		{disabled}
		{value}
		aria-label={label ? undefined : ariaLabel}
		{...data}
		oninput={(e) => oninput?.(e.currentTarget.value)}
		{onkeydown}
		{onpaste}
		{onkeyup}
		{onclick}
		{onfocus}
		{onblur}
		class={cx(
			"w-full resize-none text-fg placeholder:text-fg-muted",
			bare
				? "border-none bg-transparent p-0 outline-none"
				: "rounded-control border border-gray-9 bg-surface px-3 py-2 text-body transition-colors duration-150 focus:border-accent",
			disabled && "opacity-60",
			klass,
		)}
	></textarea>
</label>
