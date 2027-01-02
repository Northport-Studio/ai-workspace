<script lang="ts">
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

	// ui-state: the bound text box, read by the autosize and focus effects and handed to `onfield`.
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

{#snippet box()}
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
		class={[bare && "bare", klass]}
	></textarea>
{/snippet}

<label class="p-field">
	{#if label}<span class="p-field-label">{label}</span>{/if}
	{#if bare}
		{@render box()}
	{:else}
		<span class={["p-input", "area", disabled && "is-disabled"]}>{@render box()}</span>
	{/if}
</label>

<style>
	/* `rows` sets the height, not Pane's 60px floor (a one-row composer stays one row). */
	.p-input.area textarea {
		min-height: 0;
	}
	.p-input.area:focus-within,
	textarea.bare:focus-visible {
		outline: none;
	}
	/* The box around a bare one draws the ring; a second one inside it would be two. */
	textarea.bare:focus-visible {
		box-shadow: none;
	}
	textarea.bare {
		width: 100%;
		resize: none;
		border: 0;
		padding: 0;
		background: transparent;
		color: var(--text);
		font: inherit;
		line-height: var(--lh);
	}
	textarea.bare::placeholder {
		color: var(--text-3);
		opacity: 1;
	}
</style>
