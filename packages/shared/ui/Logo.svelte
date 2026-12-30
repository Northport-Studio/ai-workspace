<script lang="ts">
	import { MARK, WORD, type BrandColour } from "./logo-art.ts";

	interface Props {
		href?: string;
		/** Hide the wordmark and show only the mark. */
		markOnly?: boolean;
		/** Side of the mark in pixels. */
		size?: number;
		/** Accessible name of the link: where it goes ("Yard home"). */
		label?: string;
		/** `accent` draws the logo in the brand colours (`--brand-*`): the sunset tile, and YARD in `--logo-word` on a `--logo-drop` shadow. `current` draws both in the text colour, where colour is not wanted. */
		tone?: "accent" | "current";
		/** More classes for the link (a larger tap target on a phone). */
		class?: string;
	}

	let { href, markOnly = false, size = 24, label = "Yard", tone = "accent", class: klass = "" }: Props = $props();

	const uid = $props.id();
	const colour = (c: BrandColour) => (tone === "accent" ? `var(--brand-${c})` : "currentColor");
	const fence = $derived(tone === "accent" && size >= MARK.fenceFrom);
	/** The wordmark stands a little shorter than the mark, so the two read as one line. */
	const wordHeight = $derived(Math.round(size * 0.78));
	const wordWidth = $derived(Math.round((wordHeight * WORD.viewWidth) / WORD.viewHeight));
</script>

{#snippet mark()}
	<!-- The mark: a sunset in stripes behind a picket fence on a mown lawn (packages/shared/ui/logo-art.ts). -->
	<svg viewBox="0 0 {MARK.size} {MARK.size}" width={size} height={size} class="flex-none" aria-hidden="true" data-logo-mark>
		<defs>
			<clipPath id="{uid}-tile"><rect width={MARK.size} height={MARK.size} rx={MARK.radius} /></clipPath>
			<clipPath id="{uid}-sun"><circle cx={MARK.sun.cx} cy={MARK.sun.cy} r={MARK.sun.r} /></clipPath>
		</defs>
		<g clip-path="url(#{uid}-tile)">
			{#if tone === "accent"}<rect width={MARK.size} height={MARK.size} fill="var(--brand-{MARK.tile})" />{/if}
			<g clip-path="url(#{uid}-sun)">
				{#each MARK.sunBands as band (band.y)}<rect x="0" y={band.y} width={MARK.size} height={band.h} fill={colour(band.colour)} />{/each}
			</g>
			{#if fence}
				<rect x={MARK.fenceRail.x} y={MARK.fenceRail.y} width={MARK.fenceRail.w} height={MARK.fenceRail.h} fill="var(--brand-{MARK.tile})" />
				{#each MARK.pickets as d (d)}<path {d} fill="var(--brand-{MARK.tile})" />{/each}
			{/if}
			{#each MARK.lawnBands as band (band.y)}<rect x="0" y={band.y} width={MARK.size} height={band.h} fill={colour(band.colour)} />{/each}
		</g>
	</svg>
	{#if !markOnly}
		<!-- The wordmark: YARD, slanted, on a hard offset shadow. The link or span carries the name. -->
		<svg viewBox={WORD.viewBox} width={wordWidth} height={wordHeight} class="flex-none" aria-hidden="true" data-logo-word>
			<g transform="skewX({WORD.skew})" fill-rule="evenodd" stroke-linejoin="round" stroke-width={WORD.round}>
				{#if tone === "accent"}
					<path d={WORD.d} transform="translate({WORD.drop} {WORD.drop})" fill="var(--logo-drop)" stroke="var(--logo-drop)" />
				{/if}
				<path d={WORD.d} fill={tone === "accent" ? "var(--logo-word)" : "currentColor"} stroke={tone === "accent" ? "var(--logo-word)" : "currentColor"} />
			</g>
		</svg>
	{/if}
{/snippet}

{#if href}
	<a {href} class={["logo-link flex flex-none items-center gap-2 no-underline", klass]} aria-label={label}>{@render mark()}</a>
{:else}
	<span class="flex items-center gap-2" role="img" aria-label={markOnly ? label : "Yard"}>{@render mark()}</span>
{/if}

<style>
	.logo-link {
		border-radius: var(--r-2);
		color: var(--text);
	}
</style>
