<script lang="ts">
	interface Props {
		href?: string;
		/** Hide the wordmark and show only the mark. */
		markOnly?: boolean;
		/** Side of the mark in pixels. */
		size?: number;
		/** Accessible name of the link: where it goes ("Yard home"). */
		label?: string;
	}

	let { href, markOnly = false, size = 20, label = "Yard" }: Props = $props();

	/** The mark: a three-by-three yard of plots, the lit ones drawing a Y. */
	const LIT = [true, false, true, false, true, false, false, true, false];
</script>

{#snippet mark()}
	<svg viewBox="0 0 48 48" width={size} height={size} class="flex-none" aria-hidden="true">
		{#each LIT as lit, i (i)}
			<rect x={4.5 + (i % 3) * 14} y={4.5 + Math.floor(i / 3) * 14} width="11" height="11" rx="3" class="fill-accent" opacity={lit ? undefined : 0.24} />
		{/each}
	</svg>
	{#if !markOnly}<span class="text-body font-semibold text-fg">Yard</span>{/if}
{/snippet}

{#if href}
	<a {href} class="flex flex-none items-center gap-[9px] rounded-control text-fg" aria-label={label} title={label === "Yard" ? undefined : label}>{@render mark()}</a>
{:else}
	<span class="flex items-center gap-[9px]">{@render mark()}</span>
{/if}
