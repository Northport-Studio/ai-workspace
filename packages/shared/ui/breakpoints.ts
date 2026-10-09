/**
 * The two widths the layout changes at. Tailwind's `sm` is the phone one; nothing else adds a breakpoint.
 * The web app reads them reactively through `viewport` (apps/web/src/lib/state/viewport.svelte.ts).
 */
/** Under this width the sidebars, the chat and opened blocks lie over the page instead of beside it: a narrow window. */
export const OVERLAY_BELOW = 900;
/** Under this width the frame is a phone's: drawers, full-screen sheets, a footer menu. Tailwind's `sm`. */
export const PHONE_BELOW = 640;
