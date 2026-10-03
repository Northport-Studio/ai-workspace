/**
 * Tracks open dialogs so Escape and focus trapping only apply to the topmost
 * one. Framework-free; `Modal` and popovers register through it.
 */
const stack: symbol[] = [];

export function registerDialog(): { id: symbol; release(): void } {
	const id = Symbol("dialog");
	stack.push(id);
	return {
		id,
		release() {
			const i = stack.indexOf(id);
			if (i > -1) stack.splice(i, 1);
		},
	};
}

export const isTopmost = (id: symbol): boolean => stack[stack.length - 1] === id;

const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

export function focusables(root: HTMLElement): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/** Keeps Tab inside `root`. Call from a keydown handler. */
export function trapTab(event: KeyboardEvent, root: HTMLElement): void {
	if (event.key !== "Tab") return;
	const items = focusables(root);
	if (items.length === 0) {
		event.preventDefault();
		return;
	}
	const first = items[0]!;
	const last = items[items.length - 1]!;
	const active = document.activeElement;
	if (event.shiftKey && (active === first || !root.contains(active))) {
		event.preventDefault();
		last.focus();
	} else if (!event.shiftKey && (active === last || !root.contains(active))) {
		event.preventDefault();
		first.focus();
	}
}
