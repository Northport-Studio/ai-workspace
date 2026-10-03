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
	import { cx } from "../cx.ts";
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
		class?: string;
	}

	let { value, options, onchange, size = "md", label, hideLabel = false, placeholder = "Select…", full = false, disabled = false, class: klass = "" }: Props = $props();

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

<span class={cx("flex-col gap-[6px] text-[12.5px] text-fg-3", full ? "flex w-full" : "inline-flex", klass)}>
	{#if label && !hideLabel}<span id="{uid}-label">{label}</span>{/if}
	<button
		bind:this={trigger}
		type="button"
		role="combobox"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-controls="{uid}-list"
		aria-activedescendant={open && active > -1 ? optionId(active) : undefined}
		aria-labelledby={label && !hideLabel ? `${uid}-label ${uid}-value` : undefined}
		aria-label={label && hideLabel ? label : undefined}
		{disabled}
		onclick={() => (open ? (open = false) : show())}
		onkeydown={keydown}
		class={cx(
			// Line heights and the gap before the arrow give the box the size of the design's native selects (30px and 39px tall).
			"flex items-center justify-between gap-[16px] border bg-input text-left transition-colors duration-100",
			size === "sm" ? "rounded-[6px] border-line-2 px-[8px] py-[5px] text-[12px] leading-[18px] text-fg-2" : "rounded-[8px] border-line-3 px-[10px] py-[9px] text-[13px] leading-[19px] text-fg",
			open && "border-accent/70",
			disabled && "opacity-60",
		)}
	>
		<span id="{uid}-value" class={cx("min-w-0 truncate", !selected && "text-fg-5")}>{selected ? selected.label : placeholder}</span>
		<span class="flex-none text-[11px] text-fg-4" aria-hidden="true">▾</span>
	</button>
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
		class="z-[60] flex max-h-[280px] flex-col overflow-auto rounded-[10px] border border-line-3 bg-surface-4 p-[5px] shadow-menu"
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
					"flex items-center gap-[9px] whitespace-nowrap rounded-[7px] text-fg",
					size === "sm" ? "px-[8px] py-[6px] text-[12px]" : "p-[8px] text-[13px]",
					option.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
					i === active && "bg-hover-3",
				)}
			>
				<span class="flex-1">{option.label}</span>
				{#if option.hint}<span class="text-[11.5px] text-fg-4">{option.hint}</span>{/if}
				<span class="w-[10px] flex-none text-accent-text" aria-hidden="true">{option.value === value ? "✓" : ""}</span>
			</div>
		{/each}
	</div>
{/if}
