<script lang="ts">
	/*
	 * A text box whose references read as mentions, the way Discord draws them: the text it holds and sends (`value`)
	 * keeps each reference as markdown, `[[doc:doc_k2m9xq]](Design 2)`, so agents and the feed know what it points at,
	 * while the box shows `@Design 2` as one chip. Hovering a chip says what it is (its kind, name and id).
	 *
	 * It stays a plain `<textarea>`, so the caret, undo, paste, drag and the tests that fill it work as before: the box
	 * holds the shown text, and a backdrop behind it draws the same text with the chips coloured in. Every edit is
	 * turned back into an edit of the markup (`editShown`): a chip is added or taken away whole. Places read from the
	 * box (`selectionStart`) are places in the shown text; `showText(value)` maps them.
	 *
	 * Every other attribute and handler goes on the textarea, so a caller styles and wires it as its own.
	 */
	import type { HTMLTextareaAttributes } from "svelte/elements";
	import Icon from "../../Icon.svelte";
	import { cx } from "../../cx.ts";
	import { REFERENCE_ICON } from "../../resource/picker-rows.ts";
	import { editShown, showText, tokenNear, type ShownToken } from "./tokens.ts";

	interface Props extends Omit<HTMLTextareaAttributes, "value" | "oninput" | "class"> {
		/** The text as it is sent: references as markdown. */
		value: string;
		/** The textarea's classes (padding, font, colour); the backdrop copies what sets where the text falls. */
		class?: string;
		/** The wrapper's classes. */
		wrapClass?: string;
		/** The new text after an edit, as it is sent, and the box (its caret is already in place). */
		oninput?: (value: string, field: HTMLTextAreaElement) => void;
		/** Receives the text box, to focus it or read its caret from outside. */
		onfield?: (field: HTMLTextAreaElement) => void;
	}

	let { value, class: klass = "", wrapClass = "", oninput, onfield, onbeforeinput, onscroll, onmousemove, onmouseleave, onkeyup, onclick, onfocus, onblur, ...rest }: Props = $props();
	const cardId = $props.id();

	let field = $state<HTMLTextAreaElement>();
	let backdrop = $state<HTMLDivElement>();
	/** The chip under the pointer and where its card goes, in the wrapper's coordinates. */
	let hover = $state<{ token: ShownToken; x: number; y: number } | null>(null); // ui-state: which chip the pointer is on, from the pointer alone
	let near = $state<{ token: ShownToken; x: number; y: number } | null>(null); // ui-state: the chip the caret is in or next to, while the box has focus
	/** The pointer's chip first, else the caret's: the card shows for either. */
	const card = $derived(hover ?? near);

	const text = $derived(showText(value));
	const chips = $derived(text.tokens.length > 0);
	/** The shown text cut at the chips, for the backdrop. */
	const parts = $derived.by(() => {
		const out: { text: string; token?: ShownToken }[] = [];
		let at = 0;
		for (const token of text.tokens) {
			if (token.at > at) out.push({ text: text.shown.slice(at, token.at) });
			out.push({ text: token.text, token });
			at = token.end;
		}
		if (at < text.shown.length) out.push({ text: text.shown.slice(at) });
		return out;
	});

	$effect(() => {
		if (field) onfield?.(field);
	});

	// The backdrop wraps its lines where the box does: it copies the box's classes (border, padding, background) and its
	// size, less the box's scrollbar, which takes from the text area only.
	$effect(() => {
		const el = field;
		const back = backdrop;
		if (!el || !back) return;
		const fit = () => {
			const style = getComputedStyle(el);
			const scrollbar = el.offsetWidth - el.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
			back.style.width = `${el.offsetWidth - Math.max(0, scrollbar)}px`;
			back.style.height = `${el.offsetHeight}px`;
			back.scrollTop = el.scrollTop;
		};
		void text.shown;
		fit();
		if (typeof ResizeObserver === "undefined") return;
		const watch = new ResizeObserver(fit);
		watch.observe(el);
		return () => watch.disconnect();
	});

	/** The selection just before an edit: a replaced selection is the change itself, not a guess from the text. */
	let selected: { start: number; end: number } | undefined;

	function input(event: Event & { currentTarget: HTMLTextAreaElement }) {
		const el = event.currentTarget;
		const next = editShown(value, el.value, el.selectionEnd, selected);
		selected = undefined;
		const shown = showText(next.markup).shown;
		// A chip went whole, or the text was not what the box showed: put the box right before the caller hears of it.
		if (shown !== el.value) {
			el.value = shown;
			el.setSelectionRange(next.caret, next.caret);
		}
		hover = null;
		near = null;
		oninput?.(next.markup, el);
	}

	/** The chip under the pointer: the backdrop draws them where the box's text is. */
	function point(event: MouseEvent & { currentTarget: HTMLTextAreaElement }) {
		onmousemove?.(event);
		if (!chips || !backdrop) {
			hover = null;
			return;
		}
		const wrap = backdrop.parentElement!.getBoundingClientRect();
		for (const mark of backdrop.querySelectorAll<HTMLElement>("[data-token]")) {
			for (const rect of mark.getClientRects()) {
				if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) continue;
				const token = text.tokens[Number(mark.dataset.token)];
				if (!token) continue;
				if (hover?.token !== token) hover = { token, x: rect.left - wrap.left, y: rect.top - wrap.top };
				return;
			}
		}
		hover = null;
	}

	/** Where a chip's card goes: over the first line the backdrop draws the chip on. */
	function place(token: ShownToken): { token: ShownToken; x: number; y: number } | null {
		const mark = backdrop?.querySelector<HTMLElement>(`[data-token="${text.tokens.indexOf(token)}"]`);
		const rect = mark?.getClientRects()[0];
		if (!mark || !rect) return null;
		const wrap = backdrop!.parentElement!.getBoundingClientRect();
		return { token, x: rect.left - wrap.left, y: rect.top - wrap.top };
	}

	/** The caret moved (a key, a click, focus): show the card of the chip it is in or next to. */
	function caret(el: HTMLTextAreaElement) {
		const token = chips && document.activeElement === el ? tokenNear(text, el.selectionStart, el.selectionEnd) : null;
		if (near?.token === token) return;
		near = token ? place(token) : null;
	}

	const kindName = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1).replace(/-/g, " ");
</script>

<div class={cx("relative", wrapClass)} data-token-field>
	{#if chips}
		<div bind:this={backdrop} aria-hidden="true" class={cx(klass, "pointer-events-none absolute left-0 top-0 box-border overflow-hidden whitespace-pre-wrap break-words text-fg")} data-token-backdrop>
			{#each parts as part, i (i)}{#if part.token}<span
						data-token={text.tokens.indexOf(part.token)}
						class="rounded-sm bg-accent-subtle text-accent-text shadow-[0_0_0_2px_var(--accent-soft)]">{part.text}</span
					>{:else}{part.text}{/if}{/each}{" "}
		</div>
	{/if}
	<textarea
		bind:this={field}
		{...rest}
		value={text.shown}
		style:background-color={chips ? "transparent" : undefined}
		class={cx(klass, chips && "relative text-transparent caret-fg selection:bg-accent-subtle selection:text-transparent")}
		onbeforeinput={(e) => {
			selected = { start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd };
			onbeforeinput?.(e);
		}}
		oninput={input}
		onscroll={(e) => {
			if (backdrop) backdrop.scrollTop = e.currentTarget.scrollTop;
			onscroll?.(e);
		}}
		aria-describedby={card ? cardId : rest["aria-describedby"]}
		onkeyup={(e) => {
			caret(e.currentTarget);
			onkeyup?.(e);
		}}
		onclick={(e) => {
			caret(e.currentTarget);
			onclick?.(e);
		}}
		onfocus={(e) => {
			const el = e.currentTarget;
			// The caret lands after focus: read it once it has.
			requestAnimationFrame(() => caret(el));
			onfocus?.(e);
		}}
		onblur={(e) => {
			near = null;
			onblur?.(e);
		}}
		onmousemove={point}
		onmouseleave={(e) => {
			hover = null;
			onmouseleave?.(e);
		}}
	></textarea>
	{#if card}
		<div
			id={cardId}
			role="tooltip"
			class="pointer-events-none absolute z-20 flex max-w-80 -translate-y-full items-center gap-2 rounded-(--r-3) border border-line-strong bg-(--panel) px-2.5 py-1.5 text-(length:--text-sm)/(--lh) shadow-overlay"
			style:left="{card.x}px"
			style:top="{card.y - 6}px"
			data-token-card
		>
			<Icon name={(REFERENCE_ICON as Partial<Record<string, (typeof REFERENCE_ICON)[keyof typeof REFERENCE_ICON]>>)[card.token.ref.kind] ?? "link"} size={16} class="shrink-0 text-(--text-2)" />
			<span class="min-w-0">
				<span class="block truncate font-medium text-fg">{card.token.ref.title || card.token.ref.target}</span>
				<span class="block truncate text-(--text-2)">{kindName(card.token.ref.kind)} · <code class="font-mono">{card.token.ref.target}</code></span>
			</span>
		</div>
	{/if}
</div>
