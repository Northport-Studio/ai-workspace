<script lang="ts">
	/* How much of something is used. With no number it draws nothing: a ring is never faked. */
	interface Props {
		/** 0 to 100; null or undefined hides the ring. */
		value?: number | null;
		/** What it measures: "Context in this chat". Its name, with the number. */
		label: string;
		/** 24 in the composer, 36 in the popover. */
		size?: 24 | 36;
		/** Makes it a button (opens the popover). */
		onclick?: (event: MouseEvent) => void;
		class?: string;
		/** Its whole name, instead of the label and the number. */
		name?: string;
		[key: `data-${string}`]: string | number | boolean | undefined;
	}

	let { value, label, size = 24, onclick, class: klass = "", name: fullName, ...data }: Props = $props();

	const STROKE = 3;
	const percent = $derived(value == null || !Number.isFinite(value) ? null : Math.round(Math.min(100, Math.max(0, value))));
	const radius = $derived((size - 2 * STROKE) / 2);
	const length = $derived(2 * Math.PI * radius);
	const name = $derived(fullName ?? `${label} ${percent}%`);
	// Near the limit it turns the warning colours; the number in its name and the popover says the same in words.
	const color = $derived((percent ?? 0) >= 95 ? "var(--danger)" : (percent ?? 0) >= 80 ? "var(--warn)" : "var(--accent-text)");
</script>

{#snippet ring()}
	<svg width={size} height={size} viewBox="0 0 {size} {size}" style="display:block" role="img" aria-label={name} data-usage-ring={percent}>
		<circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke-width={STROKE} style="stroke:var(--line-strong)" />
		<circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke-width={STROKE} stroke-linecap="round" stroke-dasharray="{((percent ?? 0) / 100) * length} {length}" transform="rotate(-90 {size / 2} {size / 2})" style="stroke:{color}" />
	</svg>
{/snippet}

{#if percent !== null}
	{#if onclick}
		<button type="button" aria-label={name} data-tip={name} {...data} class="inline-grid flex-none cursor-pointer place-items-center rounded-full {klass}" {onclick}>{@render ring()}</button>
	{:else}
		<span class="inline-grid flex-none place-items-center {klass}" data-tip={name} {...data}>{@render ring()}</span>
	{/if}
{/if}
