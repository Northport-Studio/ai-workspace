/**
 * The widths the app's layout changes at. The design system's two (`@yard/shared/ui/breakpoints.ts`) plus the
 * shell's own: under `RAIL_BELOW` the sidebar folds into the rail and opens as a flyout.
 *
 *   ≥ 1100  rail, sidebar, main, right panel side by side
 *   < 1100  rail and main; the sidebar is a flyout over the main area
 *   <  900  the right panel lies over the main area
 *   <  640  a phone's frame: no rail, a tab bar, the sidebar as a drawer
 */
import { OVERLAY_BELOW, PHONE_BELOW } from "@yard/shared/ui/breakpoints.ts";

export { OVERLAY_BELOW, PHONE_BELOW };

/** Under this width the sidebar is folded into the rail (a flyout when opened). */
export const RAIL_BELOW = 1100;

/** How the shell lays itself out at this window width. */
export type ShellMode = "wide" | "rail" | "overlay" | "phone";

export function shellMode(width: number): ShellMode {
	if (width < PHONE_BELOW) return "phone";
	if (width < OVERLAY_BELOW) return "overlay";
	if (width < RAIL_BELOW) return "rail";
	return "wide";
}
