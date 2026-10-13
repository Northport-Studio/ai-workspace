<script lang="ts">
	interface Props {
		href?: string;
		/** Hide the wordmark and show only the mark. */
		markOnly?: boolean;
		/** Side of the mark in pixels. */
		size?: number;
		/** Accessible name of the link: where it goes ("Yard home"). */
		label?: string;
		/** `accent` draws the mark in `--logo`: olive on white, lichen on stone and in dark. `current` in the text colour, where colour is not wanted. */
		tone?: "accent" | "current";
		/** More classes for the link (a larger tap target on a phone). */
		class?: string;
	}

	let { href, markOnly = false, size = 24, label = "Yard", tone = "accent", class: klass = "" }: Props = $props();

	/** The mark: a three-by-three yard of plots, the full ones drawing a Y. One colour, `currentColor`. */
	const LIT = [true, false, true, false, true, false, false, true, false];
</script>

{#snippet mark()}
	<svg viewBox="0 0 24 24" width={size} height={size} class={["flex-none", tone === "accent" ? "text-logo" : "text-current"]} fill="currentColor" aria-hidden="true">
		{#each LIT as lit, i (i)}
			<rect x={1.5 + (i % 3) * 7.5} y={1.5 + Math.floor(i / 3) * 7.5} width="6" height="6" rx="1.6" opacity={lit ? undefined : 0.42} />
		{/each}
	</svg>
	{#if !markOnly}<span class="text-reading font-bold text-fg">Yard</span>{/if}
{/snippet}

{#if href}
	<a {href} class={["flex flex-none items-center gap-2 rounded-control text-fg no-underline", klass]} aria-label={label}>{@render mark()}</a>
{:else}
	<span class="flex items-center gap-2">{@render mark()}</span>
{/if}
