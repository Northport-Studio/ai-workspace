<script lang="ts" module>
	export interface LimitPreset {
		/** Null is "No limit". */
		value: number | null;
		label: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "CPU", "Memory". */
		label: string;
		/** The limit, in `unit`; null is no limit. */
		value: number | null;
		/** "cores", "GB". */
		unit: string;
		/** How much − and + change it by, and what a typed number is rounded to. */
		step: number;
		min: number;
		max: number;
		/** Quick picks, "No limit" among them. */
		presets: LimitPreset[];
		/** One line under the field: what the machine has. */
		hint?: string;
		/** What an empty field (null) reads as: "No limit", or what is used instead ("Workspace's"). */
		emptyLabel?: string;
		disabled?: boolean;
		onchange: (value: number | null) => void;
	}

	let { label, value, unit, step, min, max, presets, hint, emptyLabel = "No limit", disabled = false, onchange }: Props = $props();

	const uid = $props.id();
	const snap = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
	const text = (n: number) => String(Number(n.toFixed(2)));

	function typed(raw: string) {
		const n = Number(raw.replace(",", "."));
		onchange(raw.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : snap(n));
	}

	const STEP = "grid h-full w-8 flex-none place-items-center border-none bg-transparent text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg disabled:opacity-40 focus-visible:-outline-offset-2";
</script>

<!-- A cap on one resource: a number with − and +, and quick picks. Empty means no limit. -->
<div class="flex min-w-0 flex-col gap-1.5" role="group" aria-labelledby="{uid}-label" data-limit={label}>
	<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
		<span id="{uid}-label" class="w-16 flex-none text-(length:--text-sm)/(--lh) font-medium text-fg">{label}</span>
		<span class={cx("flex h-8 flex-none items-stretch overflow-hidden rounded-(--r-2) border focus-within:border-accent has-[input:focus-visible]:focus-ring", disabled ? "border-dashed border-line-strong bg-bg-subtle" : "border-(--text-3) bg-(--panel)")}>
			<button type="button" class={STEP} aria-label={`Less ${label.toLowerCase()}`} disabled={disabled || value === null || value <= min} onclick={() => value !== null && onchange(snap(value - step))}><Icon name="minus" size={16} /></button>
			<input
				type="text"
				inputmode="decimal"
				aria-labelledby="{uid}-label"
				name="limit-{label.toLowerCase()}"
				placeholder={emptyLabel}
				{disabled}
				value={value === null ? "" : text(value)}
				onchange={(e) => typed(e.currentTarget.value)}
				onkeydown={(e) => e.key === "Enter" && typed(e.currentTarget.value)}
				class="w-[74px] min-w-0 border-none bg-transparent text-center text-(length:--text-sm)/(--lh) tabular-nums text-fg outline-none! placeholder:text-(--text-2)"
			/>
			<span class="flex w-11 flex-none items-center text-(length:--text-sm)/(--lh) text-(--text-2)">{value === null ? "" : unit}</span>
			<button type="button" class={STEP} aria-label={`More ${label.toLowerCase()}`} disabled={disabled || (value !== null && value >= max)} onclick={() => onchange(value === null ? snap(min) : snap(value + step))}><Icon name="plus" size={16} /></button>
		</span>
		<div class="flex min-w-0 flex-wrap gap-1">
			{#each presets as preset (preset.label)}
				{@const picked = preset.value === value}
				<button
					type="button"
					aria-pressed={picked}
					{disabled}
					class={cx("h-8 rounded-(--r-2) border px-2.5 text-(length:--text-sm)/(--lh) transition-colors duration-150 disabled:opacity-55", picked ? "border-accent-text bg-accent-subtle font-medium text-fg" : "border-line-strong bg-(--panel) text-fg hover:bg-(--hover)")}
					onclick={() => onchange(preset.value)}
				>
					{preset.label}
				</button>
			{/each}
		</div>
	</div>
	{#if hint}<span class="text-(length:--text-sm)/(--lh) text-(--text-2) sm:pl-[74px]">{hint}</span>{/if}
</div>
