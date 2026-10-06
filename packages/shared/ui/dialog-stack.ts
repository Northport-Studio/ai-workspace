/**
 * Tracks open dialogs so Escape and focus trapping only apply to the topmost
 * one. Framework-free; `Modal` and popovers register through it.
 */
const stack: symbol[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export function registerDialog(): { id: symbol; release(): void } {
	const id = Symbol("dialog");
	stack.push(id);
	changed();
	return {
		id,
		release() {
			const i = stack.indexOf(id);
			if (i > -1) stack.splice(i, 1);
			changed();
		},
	};
}

export const isTopmost = (id: symbol): boolean => stack[stack.length - 1] === id;

/** Brings a dialog to the top, as a click on a window does: it then gets Escape and is drawn above the others. */
export function raiseDialog(id: symbol): void {
	const i = stack.indexOf(id);
	if (i < 0 || i === stack.length - 1) return;
	stack.splice(i, 1);
	stack.push(id);
	changed();
}

/**
 * The z-index for a dialog: 50 and up in stacking order, below the menus and
 * popovers (60 and up) that a dialog opens.
 */
export const dialogZ = (id: symbol): number => 50 + Math.min(Math.max(stack.indexOf(id), 0), 9);

/** Calls `listener` whenever a dialog opens, closes or is raised. Answers with the unsubscribe. */
export function onDialogsChange(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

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
