/**
 * The Yard logo's geometry (docs/design/tokens.md, "Brand"): shapes only, no colours. `Logo.svelte` draws it in the
 * `--brand-*` tokens and `apps/web/scripts/brand.ts` renders the icons and the share card from the same shapes.
 *
 * Backyard '86: a sunset in screen-print stripes going down behind a picket fence on a mown lawn (the mark), and YARD
 * in heavy, extended, slanted block capitals with a hard offset shadow (the wordmark). Flat colour, no gradients.
 */

/** A coloured part of the art: which `--brand-*` token fills it. */
export type BrandColour = "sun" | "orange" | "tomato" | "lichen" | "turf" | "pine" | "cream" | "ink" | "dusk";

export interface Band {
	y: number;
	h: number;
	colour: BrandColour;
}

/** The mark, on a 64-unit square tile with 14-unit corners. */
export const MARK = {
	size: 64,
	radius: 14,
	/** The sun: a disc whose lower half is hidden by the lawn, cut by slits that widen as it sets (the IBM / VHS-box device). */
	sun: { cx: 32, cy: 44, r: 25 },
	sunBands: [
		{ y: 15, h: 13, colour: "sun" },
		{ y: 30, h: 5, colour: "orange" },
		{ y: 38, h: 3, colour: "tomato" },
	] satisfies Band[],
	/** The tile is the dusk sky, so the sticker keeps its edge on granite as on white. */
	tile: "dusk" as BrandColour,
	/** The picket fence on the horizon, in the sky's colour (a silhouette against the sun). Left out under 32px. */
	fenceRail: { x: 2, y: 38.5, w: 60, h: 2.5 },
	pickets: [5.5, 16.5, 27.5, 38.5, 49.5].map((x) => `M${x} 44V35L${x + 2.5} 32L${x + 5} 35V44Z`),
	/** The lawn, mown in three stripes. */
	lawnBands: [
		{ y: 44, h: 7, colour: "lichen" },
		{ y: 51, h: 7, colour: "turf" },
		{ y: 58, h: 6, colour: "pine" },
	] satisfies Band[],
	/** Under this many pixels the fence is left out: the sun and the lawn carry the mark alone. */
	fenceFrom: 32,
} as const;

/**
 * YARD, hand-drawn on a 100-unit cap height and 478 units wide: one path, counters cut by the even-odd rule.
 * Drawn upright; the wordmark slants it by `WORD.skew` degrees and rounds its corners with a round-joined stroke of
 * `WORD.round` in the same colour.
 */
export const WORD = {
	d: "M0 0H36L56 34L76 0H112L74 60V100H38V60Z M120 100L156 0H202L238 100H202L197 84H161L156 100ZM168 60H190L179 26Z M246 0H324Q358 0 358 32V36Q358 56 342 63L360 100H322L308 68H282V100H246ZM282 26H316Q322 26 322 32V38Q322 44 316 44H282Z M366 0H438Q478 0 478 40V60Q478 100 438 100H366ZM402 26H432Q442 26 442 36V64Q442 74 432 74H402Z",
	width: 478,
	height: 100,
	skew: -10,
	round: 7,
	/** The hard shadow's offset, down and right, in cap units. */
	drop: 10,
	/** The view box that holds the slanted word, its rounding and its shadow. */
	viewBox: "-22 -4 520 118",
	viewWidth: 520,
	viewHeight: 118,
} as const;
