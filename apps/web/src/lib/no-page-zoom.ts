/**
 * The signed-in app is not zoomed as a page: a pinch or Ctrl/⌘+wheel over the header, a sidebar, the footer, a
 * toolbar or a menu would scale the whole frame and leave it half off screen. The canvas has its own zoom and keeps
 * it (its handlers still get every event). Keyboard zoom (Ctrl/⌘ +/−) is left alone, and so are the public pages,
 * which never mount this.
 *
 * Mounted once by the `(app)` layout; everything is put back when it goes.
 */
const LOCKED_VIEWPORT = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no";

export function noPageZoom(_node: HTMLElement): { destroy: () => void } {
	// Ctrl+wheel is also what a trackpad pinch arrives as. Not passive: the default (page zoom) has to be cancellable.
	const onWheel = (event: WheelEvent) => {
		if (event.ctrlKey || event.metaKey) event.preventDefault();
	};
	// Safari reports a pinch as gesture events instead.
	const onGesture = (event: Event) => event.preventDefault();
	window.addEventListener("wheel", onWheel, { passive: false });
	document.addEventListener("gesturestart", onGesture);
	document.addEventListener("gesturechange", onGesture);

	// Touch: panning (scrolling) stays, pinch and double-tap zoom go. Menus and dialogs are portalled to the body, so this sits on the root.
	const root = document.documentElement;
	const touchAction = root.style.touchAction;
	root.style.touchAction = "pan-x pan-y";

	const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
	const content = viewport?.content;
	if (viewport) viewport.content = LOCKED_VIEWPORT;

	return {
		destroy() {
			window.removeEventListener("wheel", onWheel);
			document.removeEventListener("gesturestart", onGesture);
			document.removeEventListener("gesturechange", onGesture);
			root.style.touchAction = touchAction;
			if (viewport && content !== undefined) viewport.content = content;
		},
	};
}
