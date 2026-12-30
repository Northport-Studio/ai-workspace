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
	import { cx } from "../cx.ts";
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
	let trigger = $state<HTMLButtonElement | null>(null);
	let open = $state(false);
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

<span class={cx("flex-col gap-1.5 text-small text-fg", full ? "flex w-full" : "inline-flex", klass)}>
	{#if label && !hideLabel}<span id="{uid}-label" class="font-medium">{label}</span>{/if}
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
		data-show-state={shown}
		{disabled}
		onclick={() => (open ? (open = false) : show())}
		onkeydown={keydown}
		class={cx(
			// The same box as TextField: 32px (`sm`) or 40px (`md`), gray-9 border, focus colour while open.
			"flex items-center justify-between gap-3 rounded-control border text-left text-fg transition-colors",
			size === "sm" ? "h-8 px-2.5 text-small" : "h-10 px-3 text-body",
			error ? "border-danger ring-1 ring-danger ring-inset" : open ? "border-accent" : "border-gray-9",
			open ? "bg-surface-active" : "bg-surface hovered:bg-surface-hover pressed:bg-surface-active",
			disabled && "cursor-not-allowed opacity-50",
		)}
	>
		<span id="{uid}-value" class={cx("min-w-0 truncate", !selected && "text-fg-muted")}>{selected ? selected.label : placeholder}</span>
		<Icon name="chevron-down" size={16} class="flex-none text-fg-muted" />
	</button>
	{#if error}<span id="{uid}-error" class="text-small text-danger-text">{error}</span>{/if}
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
		class="z-[60] flex max-h-[280px] animate-rise-in flex-col overflow-auto rounded-panel border border-line-overlay bg-surface p-1 shadow-overlay"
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
				class={cx(
					"flex min-h-8 items-center gap-2 whitespace-nowrap rounded-control px-2 py-1.5 text-fg max-sm:min-h-10",
					size === "sm" ? "text-small" : "text-body",
					option.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
					i === active ? "bg-surface-hover" : option.value === value && "bg-surface-active",
				)}
			>
				<span class="flex-1">{option.label}</span>
				{#if option.hint}<span class="text-small text-fg-muted">{option.hint}</span>{/if}
				<span class="grid w-4 flex-none place-items-center text-accent-text" aria-hidden="true">{#if option.value === value}<Icon name="check" size={16} />{/if}</span>
			</div>
		{/each}
	</div>
{/if}
