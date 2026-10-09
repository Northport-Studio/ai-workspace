/**
 * On a desktop, a trackpad pinch or Ctrl/⌘+wheel over the header, a sidebar, the footer, a toolbar or a menu would
 * scale the whole frame and leave it half off screen; the board has its own zoom and keeps it (its handlers still get
 * every event). So Ctrl/⌘+wheel does not zoom the page. Keyboard zoom (Ctrl/⌘ +/−), the browser's text size and a
 * pinch on a touch screen all still work: people who need larger text must be able to get it (WCAG 1.4.4), so the
 * viewport is never locked.
 *
 * Mounted once by the `(app)` layout; the listener goes with it.
 */
export function noPageZoom(_node: HTMLElement): { destroy: () => void } {
	// Ctrl+wheel is also what a trackpad pinch arrives as. Not passive: the default (page zoom) has to be cancellable.
	const onWheel = (event: WheelEvent) => {
		if (event.ctrlKey || event.metaKey) event.preventDefault();
	};
	window.addEventListener("wheel", onWheel, { passive: false });
	return {
		destroy() {
			window.removeEventListener("wheel", onWheel);
		},
	};
}
