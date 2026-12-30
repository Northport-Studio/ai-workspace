<script lang="ts">
	/*
	 * A setting or a thing a settings tab lists. `card` a framed row with a control at its end; `list` a quiet row (a
	 * project, a closed project) with what can be done to it; `radio` one choice of a radio group.
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";

	interface Props {
		label: string;
		description?: string;
		variant?: "card" | "list" | "radio";
		/** `card`: a read-only value as a mono chip. `list`: a figure before the actions, the size on disk. */
		value?: string;
		/** `danger` for destructive rows (Archive workspace). */
		tone?: "default" | "danger";
		/** `list`: a request for this row is in flight. */
		busy?: boolean;
		/** `radio`: this one is chosen. */
		selected?: boolean;
		disabled?: boolean;
		/** The label in mono (identifiers such as runner names). */
		mono?: boolean;
		/** `radio`: no dot unless `lead` draws something else. */
		dot?: boolean;
		/** In front of the label: a `Status`, a status dot. */
		lead?: Snippet;
		onselect?: () => void;
		/** Trailing control: a toggle, select, buttons, a kind badge. */
		children?: Snippet;
		/** The same, as a named snippet where the row also takes others. */
		actions?: Snippet;
		class?: string;
		[attr: `data-${string}`]: unknown;
	}

	let { label, description, variant = "card", value, tone = "default", busy = false, selected = false, disabled = false, mono = false, dot = true, lead, onselect, children, actions, class: klass = "", ...rest }: Props = $props();
	const end = $derived(actions ?? children);
</script>

{#if variant === "radio"}
	<button
		{...rest}
		type="button"
		role="radio"
		aria-checked={selected}
		{disabled}
		onclick={() => onselect?.()}
		class={cx("flex min-h-11 w-full items-center gap-3 rounded-(--r-3) border px-3 py-2.5 text-left text-fg transition-colors duration-150", selected ? "border-accent-text bg-accent-subtle" : "border-line-strong bg-(--panel) hover:bg-(--hover)", disabled && "opacity-50", klass)}
	>
		{#if lead}
			{@render lead()}
		{:else if dot}
			<span class={cx("box-border grid h-4 w-4 flex-none place-items-center rounded-full border-[1.5px] bg-(--panel)", selected ? "border-accent-text" : "border-(--text-3)")} aria-hidden="true">
				{#if selected}<span class="h-2 w-2 rounded-full bg-accent-text"></span>{/if}
			</span>
		{/if}
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span class={mono ? "font-mono text-(length:--text-sm)/(--lh) font-medium" : "text-(length:--text-md)/(--lh) font-medium"}>{label}</span>
			{#if description}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</span>{/if}
		</span>
		{#if end}{@render end()}{/if}
	</button>
{:else if variant === "list"}
	<div {...rest} class={cx("flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-(--r-3) bg-bg px-3 py-2", klass)}>
		<div class="flex min-w-0 flex-1 basis-[180px] items-center gap-2.5">
			{#if busy}<Spinner size={10} />{/if}
			{#if lead}{@render lead()}{/if}
			<div class="flex min-w-0 flex-1 flex-col gap-0.5">
				<span class="truncate text-(length:--text-md)/(--lh) text-fg" title={label}>{label}</span>
				{#if description}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={description}>{description}</span>{/if}
			</div>
		</div>
		{#if value}<span class="flex-none text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)">{value}</span>{/if}
		{#if end}<div class="flex flex-none items-center gap-1.5">{@render end()}</div>{/if}
	</div>
{:else}
	<div {...rest} class={cx("flex flex-wrap items-center gap-3.5 rounded-(--r-3) border bg-(--panel) px-4 py-3", tone === "danger" ? "border-danger" : "border-line", klass)}>
		<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
			<span class={cx("text-(length:--text-md)/(--lh) font-medium", tone === "danger" && "text-danger-text")}>{label}</span>
			{#if description}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</span>{/if}
		</div>
		{#if value !== undefined}<span class="rounded-(--r-2) bg-bg-subtle px-2 py-1 font-mono text-(length:--text-sm)/(--lh) text-fg">{value}</span>{/if}
		{#if end}{@render end()}{/if}
	</div>
{/if}
