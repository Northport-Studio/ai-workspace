import { anchorTo, type Placement } from "../anchor.ts";
import { isTopmost, registerDialog } from "../dialog-stack.ts";
import type { MenuPoint } from "./context-menu.ts";

export interface FloatingOptions {
	anchor: HTMLElement | null;
	/** A right-click's pointer: the panel opens there instead of beside the anchor, which still takes focus back and counts as inside. */
	point?: MenuPoint | null;
	placement?: Placement;
	gap?: number;
	/** Moves the panel sideways from where the placement puts it (px, negative = left). */
	shift?: number;
	/** Make the panel at least as wide as the anchor (select listboxes). */
	matchWidth?: boolean;
	/** Pointer went down outside both the panel and its anchor. `event` is that press, for a panel that owns layers drawn elsewhere (a select's list). */
	onoutside?: (event: PointerEvent) => void;
	/** Escape was pressed while this panel is the topmost overlay. */
	onescape?: () => void;
}

/**
 * Keeps a `position: fixed` panel next to its anchor (flipped and clamped by
 * `anchorTo`) and reports outside presses and Escape. Use after `use:portal`.
 */
export function floating(node: HTMLElement, options: FloatingOptions) {
	let current = options;
	// Dismissible panels join the dialog stack so a Modal underneath ignores Escape.
	const entry = options.onescape ? registerDialog() : null;

	node.style.position = "fixed";
	node.style.left = "0px";
	node.style.top = "0px";
	node.style.visibility = "hidden";

	const place = () => {
		const anchor = current.anchor;
		if (!anchor) return;
		const rect = current.point ? new DOMRect(current.point.x, current.point.y, 0, 0) : anchor.getBoundingClientRect();
		if (current.matchWidth) node.style.minWidth = `${rect.width}px`;
		const pos = anchorTo(rect, { width: node.offsetWidth, height: node.offsetHeight }, current.point ? "bottom-start" : current.placement, current.point ? 2 : current.gap);
		node.style.left = `${Math.max(8, pos.left + (current.shift ?? 0))}px`;
		node.style.top = `${pos.top}px`;
		node.style.visibility = "visible";
	};

	const onDown = (event: PointerEvent) => {
		const target = event.target as Node;
		if (node.contains(target) || current.anchor?.contains(target)) return;
		current.onoutside?.(event);
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || !entry || !isTopmost(entry.id)) return;
		event.stopPropagation();
		event.preventDefault();
		current.onescape?.();
	};

	place();
	const observer = new ResizeObserver(place);
	observer.observe(node);
	window.addEventListener("resize", place);
	window.addEventListener("scroll", place, true);
	document.addEventListener("pointerdown", onDown, true);
	document.addEventListener("keydown", onKey, true);

	return {
		update(next: FloatingOptions) {
			current = next;
			place();
		},
		destroy() {
			observer.disconnect();
			window.removeEventListener("resize", place);
			window.removeEventListener("scroll", place, true);
			document.removeEventListener("pointerdown", onDown, true);
			document.removeEventListener("keydown", onKey, true);
			entry?.release();
		},
	};
}
