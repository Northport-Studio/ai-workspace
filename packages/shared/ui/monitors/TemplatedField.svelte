<script lang="ts" module>
	/** A value a template can name: `env.HOST`, `captures.token`, `steps.0.body`. */
	export interface TemplateSuggestion {
		/** What goes between the braces. */
		name: string;
		/** Beside it: the value ("shop.northport.dev"), or "Secret". */
		hint?: string;
	}

	/** The partial `{{name` the caret is in, or null. */
	export function templateAt(text: string, caret: number): { start: number; query: string } | null {
		const before = text.slice(0, caret);
		const match = /\{\{\s*([A-Za-z0-9_.]*)$/.exec(before);
		return match ? { start: match.index, query: match[1] ?? "" } : null;
	}

	/** `text` with the partial template at the caret replaced by `{{name}}`; the caret goes after it. */
	export function insertTemplate(text: string, caret: number, name: string): { text: string; caret: number } {
		const at = templateAt(text, caret);
		if (!at) return { text, caret };
		const rest = text.slice(caret).replace(/^[A-Za-z0-9_.]*\s*\}\}/, "");
		const inserted = `{{${name}}}`;
		return { text: text.slice(0, at.start) + inserted + rest, caret: at.start + inserted.length };
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		value: string;
		/** Accessible name (shown above the field unless `hideLabel`). */
		label: string;
		hideLabel?: boolean;
		/** What `{{` offers, filtered as more is typed. */
		suggestions?: TemplateSuggestion[];
		placeholder?: string;
		/** Several lines (a body). */
		multiline?: boolean;
		rows?: number;
		disabled?: boolean;
		error?: string | null;
		class?: string;
		oninput?: (value: string) => void;
		/** The field lost focus: a good moment to save. */
		onblur?: () => void;
	}

	let { value, label, hideLabel = false, suggestions = [], placeholder, multiline = false, rows = 6, disabled = false, error, class: klass = "", oninput, onblur }: Props = $props();

	const id = $props.id();
	let field = $state<HTMLInputElement | HTMLTextAreaElement>();
	/** The partial template being typed, while the list is open. */
	let open = $state<{ start: number; query: string } | null>(null);
	let active = $state(0);

	const matches = $derived(open ? suggestions.filter((s) => s.name.toLowerCase().includes(open!.query.toLowerCase())).slice(0, 8) : []);

	function look() {
		const el = field;
		if (!el) return;
		const at = templateAt(el.value, el.selectionStart ?? el.value.length);
		if (at?.query !== open?.query || !!at !== !!open) active = 0;
		open = at;
	}

	function pick(name: string) {
		const el = field;
		if (!el) return;
		const next = insertTemplate(el.value, el.selectionStart ?? el.value.length, name);
		oninput?.(next.text);
		el.value = next.text;
		el.setSelectionRange(next.caret, next.caret);
		open = null;
		el.focus();
	}

	function keydown(event: KeyboardEvent) {
		if (!open || matches.length === 0) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			active = (active + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length;
		} else if (event.key === "Enter" || event.key === "Tab") {
			event.preventDefault();
			pick(matches[active]!.name);
		} else if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			open = null;
		}
	}

	const FIELD = "w-full min-w-0 rounded-(--r-2) border bg-(--panel) px-3 font-mono text-(length:--text-sm)/(--lh) text-fg placeholder:text-(--text-2) disabled:opacity-60";
</script>

<div class={cx("relative flex min-w-0 flex-col gap-1.5", klass)} data-templated-field>
	<label for={id} class={hideLabel ? "sr-only" : "text-(length:--text-sm)/(--lh) font-medium text-fg"}>{label}</label>
	{#if multiline}
		<textarea
			bind:this={field}
			{id}
			{value}
			{rows}
			{placeholder}
			{disabled}
			spellcheck="false"
			role="combobox"
			aria-expanded={!!open && matches.length > 0}
			aria-controls="{id}-list"
			aria-autocomplete="list"
			aria-invalid={error ? true : undefined}
			class={cx(FIELD, "resize-y py-2 leading-relaxed", error ? "border-danger" : "border-(--line-strong)")}
			oninput={(e) => (oninput?.(e.currentTarget.value), look())}
			onclick={look}
			onkeyup={(e) => (e.key === "ArrowLeft" || e.key === "ArrowRight") && look()}
			onkeydown={keydown}
			onblur={() => setTimeout(() => ((open = null), onblur?.()), 120)}
		></textarea>
	{:else}
		<input
			bind:this={field}
			{id}
			{value}
			{placeholder}
			{disabled}
			spellcheck="false"
			autocomplete="off"
			role="combobox"
			aria-expanded={!!open && matches.length > 0}
			aria-controls="{id}-list"
			aria-autocomplete="list"
			aria-invalid={error ? true : undefined}
			class={cx(FIELD, "h-10", error ? "border-danger" : "border-(--line-strong)")}
			oninput={(e) => (oninput?.(e.currentTarget.value), look())}
			onclick={look}
			onkeyup={(e) => (e.key === "ArrowLeft" || e.key === "ArrowRight") && look()}
			onkeydown={keydown}
			onblur={() => setTimeout(() => ((open = null), onblur?.()), 120)}
		/>
	{/if}
	{#if open && matches.length}
		<ul id="{id}-list" role="listbox" aria-label="Variables" class="absolute left-0 top-full z-30 mt-1 flex max-h-64 w-full min-w-[240px] max-w-[420px] list-none flex-col overflow-y-auto rounded-(--r-3) border border-line bg-(--panel) p-1 shadow-overlay" data-template-list>
			{#each matches as item, i (item.name)}
				<li
					role="option"
					aria-selected={i === active}
					class={cx("flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-(--r-2) px-2.5 font-mono text-(length:--text-sm)/(--lh)", i === active ? "bg-(--press) text-fg" : "text-fg hover:bg-(--hover)")}
					onpointerdown={(e) => (e.preventDefault(), pick(item.name))}
					onpointerenter={() => (active = i)}
					data-template-option={item.name}
				>
					<span class="truncate">{item.name}</span>
					{#if item.hint}<span class="min-w-0 truncate text-(--text-2)">{item.hint}</span>{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</span>{/if}
</div>
