/**
 * Motion shared by lists: a row that leaves collapses in place, so the rows below slide up instead of jumping.
 *
 * Svelte's transitions and `animate:` run through the Web Animations API, which the `prefers-reduced-motion` rule in
 * base.css does not reach: they ask `reducedMotion()` themselves and take no time when it says so.
 */
import { cubicOut } from "svelte/easing";
import { flip as svelteFlip, type AnimationConfig, type FlipParams } from "svelte/animate";
import type { TransitionConfig } from "svelte/transition";

/** How long a row takes to leave, and the rows below it to close the gap. */
export const COLLAPSE_MS = 200;

/** The person asked for less motion (`prefers-reduced-motion: reduce`): rows are replaced at once. */
export function reducedMotion(): boolean {
	return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `smooth`, unless the person asked for less motion: then a scroll jumps. */
export function scrollBehavior(): ScrollBehavior {
	return reducedMotion() ? "auto" : "smooth";
}

/**
 * `out:collapse` on a list row: its height, vertical padding, borders and opacity go to 0 over `COLLAPSE_MS`, so the
 * rows below close the gap. No time at all when motion is reduced.
 */
export function collapse(node: Element, { duration = COLLAPSE_MS, delay = 0 }: { duration?: number; delay?: number } = {}): TransitionConfig {
	const style = getComputedStyle(node);
	const height = (node as HTMLElement).offsetHeight || parseFloat(style.height) || 0;
	const opacity = parseFloat(style.opacity) || 1;
	const num = (value: string) => parseFloat(value) || 0;
	const padTop = num(style.paddingTop);
	const padBottom = num(style.paddingBottom);
	const borderTop = num(style.borderTopWidth);
	const borderBottom = num(style.borderBottomWidth);
	const marginTop = num(style.marginTop);
	const marginBottom = num(style.marginBottom);
	return {
		delay,
		duration: reducedMotion() ? 0 : duration,
		easing: cubicOut,
		css: (t) =>
			`overflow: hidden; box-sizing: border-box; opacity: ${Math.min(t * 1.5, 1) * opacity}; height: ${t * height}px; ` +
			`padding-top: ${t * padTop}px; padding-bottom: ${t * padBottom}px; ` +
			`border-top-width: ${t * borderTop}px; border-bottom-width: ${t * borderBottom}px; ` +
			`margin-top: ${t * marginTop}px; margin-bottom: ${t * marginBottom}px;`,
	};
}

/** `animate:flip` for the rows that stay: they slide to their new place over `COLLAPSE_MS`, or jump when motion is reduced. */
export function flip(node: Element, from: { from: DOMRect; to: DOMRect }, params: FlipParams = {}): AnimationConfig {
	return svelteFlip(node, from, { duration: reducedMotion() ? 0 : COLLAPSE_MS, easing: cubicOut, ...params });
}
