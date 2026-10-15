/**
 * Moves a node to `document.body` so it escapes overflow clipping and stacking contexts.
 * Inside an element marked `data-portal-root` (the design-system viewer's preview frame) it goes there instead,
 * so an overlay stays in the frame.
 */
export function portal(node: HTMLElement, contain = false) {
	const root = contain ? node.parentElement?.closest<HTMLElement>("[data-portal-root]") : null;
	(root ?? document.body).appendChild(node);
	return {
		destroy() {
			node.remove();
		},
	};
}

/** The area a fixed overlay may use: its portal root's box inside the viewer, else the window. */
export function overlayArea(node: Element | null | undefined): { width: number; height: number } {
	const root = node?.closest<HTMLElement>("[data-portal-root]");
	return root ? { width: root.clientWidth, height: root.clientHeight } : { width: window.innerWidth, height: window.innerHeight };
}

export type Placement = "bottom-start" | "bottom-end" | "top-start" | "top-end" | "right-start" | "top" | "bottom";

export interface AnchorPosition {
	left: number;
	top: number;
	placement: Placement;
}

/**
 * Position for a floating panel next to `anchor`, flipped and clamped so it
 * stays inside the viewport. Coordinates are for `position: fixed`.
 */
export function anchorTo(anchor: DOMRect, panel: { width: number; height: number }, placement: Placement = "bottom-start", gap = 6): AnchorPosition {
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	const margin = 8;
	let p = placement;
	if (p.startsWith("bottom") && anchor.bottom + gap + panel.height > vh - margin && anchor.top - gap - panel.height > margin) {
		p = p.replace("bottom", "top") as Placement;
	} else if (p.startsWith("top") && anchor.top - gap - panel.height < margin) {
		p = p.replace("top", "bottom") as Placement;
	}
	let left: number;
	let top: number;
	if (p === "right-start") {
		left = anchor.right + gap;
		top = anchor.top;
	} else {
		top = p.startsWith("bottom") ? anchor.bottom + gap : anchor.top - gap - panel.height;
		if (p.endsWith("start")) left = anchor.left;
		else if (p.endsWith("end")) left = anchor.right - panel.width;
		else left = anchor.left + anchor.width / 2 - panel.width / 2;
	}
	left = Math.min(Math.max(margin, left), Math.max(margin, vw - panel.width - margin));
	top = Math.min(Math.max(margin, top), Math.max(margin, vh - panel.height - margin));
	return { left, top, placement: p };
}

/** Calls `handler` when a pointer goes down outside `node`. */
export function clickOutside(node: HTMLElement, handler: () => void) {
	let current = handler;
	const onDown = (event: PointerEvent) => {
		if (!node.contains(event.target as Node)) current();
	};
	// Deferred so the click that opened the panel does not close it.
	const timer = setTimeout(() => document.addEventListener("pointerdown", onDown, true), 0);
	return {
		update(next: () => void) {
			current = next;
		},
		destroy() {
			clearTimeout(timer);
			document.removeEventListener("pointerdown", onDown, true);
		},
	};
}
