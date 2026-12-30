<script lang="ts" module>
	export interface SelectOption {
		value: string;
		label: string;
		/** Secondary text on the right of the option row. */
		hint?: string;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import { portal } from "../anchor.ts";
	import type { ControlState } from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import { floating } from "./floating.ts";

	interface Props {
		value: string;
		options: SelectOption[];
		onchange: (value: string) => void;
		/** `sm` is the inline role select (Share dialog); `md` the form select (settings). */
		size?: "sm" | "md";
		label?: string;
		/** Keep `label` as the accessible name only (`aria-label`), without showing it. */
		hideLabel?: boolean;
		placeholder?: string;
		/** Stretch to the container width. */
		full?: boolean;
		disabled?: boolean;
		/** What is wrong with the choice, under it in the danger colour ("Pick a reviewer"); the box takes a danger edge. */
		error?: string | null;
		/** The design system's state sheets: draw hover, pressed or focus without the pointer. */
		show?: ControlState;
		class?: string;
	}

	let { value, options, onchange, size = "md", label, hideLabel = false, placeholder = "Select…", full = false, disabled = false, error = null, show: shown, class: klass = "" }: Props = $props();

	const uid = $props.id();
	// ui-state: the combobox button, the anchor the listbox is placed against.
	let trigger = $state<HTMLButtonElement | null>(null);
	// ui-state: whether the listbox is showing.
	let open = $state(false);
	// ui-state: the option the keyboard or pointer is on (aria-activedescendant), -1 for none.
	let active = $state(-1);
	let typed = "";
	let typedTimer: ReturnType<typeof setTimeout> | undefined;

	const selected = $derived(options.find((o) => o.value === value));
	const optionId = (i: number) => `${uid}-opt-${i}`;

	function show() {
		if (disabled) return;
		const at = options.findIndex((o) => o.value === value && !o.disabled);
		active = at > -1 ? at : options.findIndex((o) => !o.disabled);
		open = true;
	}

	function pick(i: number) {
		const option = options[i];
		if (!option || option.disabled) return;
		open = false;
		if (option.value !== value) onchange(option.value);
	}

	/** Next enabled option from `from` in direction `step`, staying put at the ends. */
	function move(from: number, step: 1 | -1) {
		for (let i = from + step; i >= 0 && i < options.length; i += step) {
			if (!options[i]!.disabled) return (active = i);
		}
	}

	function typeahead(char: string) {
		clearTimeout(typedTimer);
		typed += char.toLowerCase();
		typedTimer = setTimeout(() => (typed = ""), 500);
		const start = typed.length === 1 ? active + 1 : Math.max(active, 0);
		for (let n = 0; n < options.length; n++) {
			const i = (start + n) % options.length;
			if (!options[i]!.disabled && options[i]!.label.toLowerCase().startsWith(typed)) return (active = i);
		}
	}

	function keydown(event: KeyboardEvent) {
		const { key } = event;
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		if (!open) {
			if (key === "Enter" || key === " " || key === "ArrowDown" || key === "ArrowUp") {
				event.preventDefault();
				show();
			} else if (key.length === 1) {
				show();
				typeahead(key);
			}
			return;
		}
		if (key === "Tab") {
			open = false;
			return;
		}
		if (key === "ArrowDown") move(active, 1);
		else if (key === "ArrowUp") move(active, -1);
		else if (key === "Home") move(-1, 1);
		else if (key === "End") move(options.length, -1);
		else if (key === "Enter" || (key === " " && typed === "")) pick(active);
		else if (key.length === 1) typeahead(key);
		else return;
		event.preventDefault();
	}

	$effect(() => {
		if (open && active > -1) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
	});
</script>

<span class={["p-field", "select-field", !full && "inline", klass]}>
	{#if label && !hideLabel}<span id="{uid}-label" class="p-field-label">{label}</span>{/if}
	<button
		bind:this={trigger}
		type="button"
		role="combobox"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-controls={open ? `${uid}-list` : undefined}
		aria-activedescendant={open && active > -1 ? optionId(active) : undefined}
		aria-labelledby={label ? (hideLabel ? undefined : `${uid}-label ${uid}-value`) : `${uid}-value`}
		aria-label={label && hideLabel ? label : undefined}
		aria-invalid={error ? true : undefined}
		aria-describedby={error ? `${uid}-error` : undefined}
		{disabled}
		onclick={() => (open ? (open = false) : show())}
		onkeydown={keydown}
		class={["p-select", size === "sm" && "sm", error && "is-error", disabled && "is-disabled", shown === "hover" && "is-hover", shown === "pressed" && "is-press", shown === "focus" && "is-focus"]}
	>
		<span id="{uid}-value" class={["p-select-value", !selected && "empty"]}>{selected ? selected.label : placeholder}</span>
		<Icon name="chevron-down" size="sm" class="p-i" />
	</button>
	{#if error}<span id="{uid}-error" class="p-field-error">{error}</span>{/if}
</span>

{#if open}
	<!-- Focus stays on the combobox; options are reached through aria-activedescendant. -->
	<div
		use:portal
		use:floating={{ anchor: trigger, placement: "bottom-start", gap: 4, matchWidth: true, onoutside: () => (open = false), onescape: () => (open = false) }}
		id="{uid}-list"
		role="listbox"
		tabindex="-1"
		aria-labelledby={label && !hideLabel ? `${uid}-label` : undefined}
		aria-label={label ? (hideLabel ? label : undefined) : placeholder}
		onmousedown={(e) => e.preventDefault()}
		class={["p-menu", "is-open", "select-list", size === "sm" && "sm"]}
	>
		{#each options as option, i (option.value)}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div
				id={optionId(i)}
				role="option"
				tabindex="-1"
				aria-selected={option.value === value}
				aria-disabled={option.disabled || undefined}
				onclick={() => pick(i)}
				onpointermove={() => !option.disabled && (active = i)}
				class={["p-mi", i === active && "is-active"]}
			>
				<span class="label">{option.label}</span>
				{#if option.hint}<span class="p-mi-meta">{option.hint}</span>{/if}
				<span class="p-mcheck" aria-hidden="true">{#if option.value === value}<Icon name="check" size="sm" class="p-i" />{/if}</span>
			</div>
		{/each}
	</div>
{/if}

<style>
	.select-field.inline {
		display: inline-flex;
	}
	.select-field:not(.inline) > .p-select {
		width: 100%;
	}
	.p-select {
		justify-content: space-between;
		border: 0;
		font: inherit;
		font-size: var(--text-md);
	}
	.p-select:focus-visible {
		outline: none;
	}
	.p-select.sm {
		height: var(--row-sm);
		font-size: var(--text-sm);
	}
	.p-select.is-press {
		background: color-mix(in srgb, var(--raised) 90%, var(--text));
	}
	.p-select-value.empty {
		color: var(--text-3);
	}
	.select-list {
		display: flex;
		flex-direction: column;
		max-height: 280px;
		overflow: auto;
		min-width: 0;
		max-width: none;
	}
	.select-list .label {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.select-list.sm .p-mi {
		font-size: var(--text-sm);
	}
	.p-mi[aria-selected="true"] .p-mcheck {
		color: var(--accent-text);
	}
	.p-mi[aria-disabled="true"] {
		opacity: 0.55;
	}
	@media (max-width: 639px) {
		.select-list .p-mi {
			height: 40px;
		}
	}
</style>
