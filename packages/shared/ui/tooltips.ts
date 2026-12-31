import { anchorTo } from "./anchor.ts";

/**
 * One tooltip for the whole page. Every icon-only control gets one from its name, on hover and on keyboard
 * focus, without each component carrying its own: a button, link or `[role=button]` with no visible text and an
 * `aria-label` (or `data-tip`). A `title` on such a control is moved to `data-tip` so the browser's own tooltip
 * does not appear twice. `data-tip-kbd` adds the control's shortcut after the name, in Pane's shortcut face
 * (`<button data-tip="New item" data-tip-kbd="C">`).
 *
 * Never on load: a hover counts only once a mouse has really moved (the browser also sends `pointerover` when
 * the page moves under a still cursor, and on a tap), and focus counts only when the last input was a key (a
 * control focused by code, such as a menu button after a dialog closes, shows nothing).
 *
 * Call once from the root layout; it returns the teardown.
 */
export function installTooltips(root: Document = document): () => void {
	const tip = root.createElement("div");
	tip.setAttribute("role", "tooltip");
	tip.id = "yard-tooltip";
	tip.className = "yard-tooltip";
	tip.hidden = true;
	root.body.appendChild(tip);

	let current: HTMLElement | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let moved = false;
	let keyboard = false;

	const textOf = (el: HTMLElement): string | null => {
		if (el.dataset.tip) return el.dataset.tip;
		if (el.hasAttribute("data-no-tip")) return null;
		const visible = (el.innerText ?? "").replace(/\s+/g, "").length > 1;
		if (visible) return null;
		const title = el.getAttribute("title");
		if (title) {
			el.dataset.tip = title;
			el.removeAttribute("title");
			if (!el.getAttribute("aria-label")) el.setAttribute("aria-label", title);
			return title;
		}
		return el.getAttribute("aria-label");
	};

	const targetOf = (node: EventTarget | null): HTMLElement | null => {
		const el = node instanceof Element ? node.closest<HTMLElement>("button, a[href], [role='button'], [role='tab'], [role='menuitem'], [data-tip]") : null;
		return el && textOf(el) ? el : null;
	};

	const show = (el: HTMLElement) => {
		const text = textOf(el);
		if (!text) return;
		current = el;
		tip.textContent = text;
		const keys = el.dataset.tipKbd;
		if (keys) {
			const chip = root.createElement("span");
			chip.className = "p-shortcut";
			chip.textContent = keys;
			tip.append(chip);
		}
		tip.hidden = false;
		const rect = el.getBoundingClientRect();
		const pos = anchorTo(rect, { width: tip.offsetWidth, height: tip.offsetHeight }, "bottom", 6);
		tip.style.left = `${pos.left}px`;
		tip.style.top = `${pos.top}px`;
		el.setAttribute("aria-describedby", tip.id);
	};

	const hide = () => {
		clearTimeout(timer);
		if (current?.getAttribute("aria-describedby") === tip.id) current.removeAttribute("aria-describedby");
		current = null;
		tip.hidden = true;
	};

	let at: string | null = null;
	const onOver = (event: PointerEvent) => {
		if (event.pointerType !== "mouse") return;
		at ??= `${event.clientX},${event.clientY}`;
		if (!moved) return;
		const el = targetOf(event.target);
		if (el === current) return;
		hide();
		if (el) timer = setTimeout(() => show(el), 350);
	};
	// The browser sends `pointerover` before the first `pointermove`, so that first real move counts as the hover.
	const onMove = (event: PointerEvent) => {
		if (moved || event.pointerType !== "mouse") return;
		const point = `${event.clientX},${event.clientY}`;
		if (point === at && !event.movementX && !event.movementY) return;
		moved = true;
		onOver(event);
	};
	const onDown = () => {
		keyboard = false;
		hide();
	};
	const onFocus = (event: FocusEvent) => {
		const el = targetOf(event.target);
		hide();
		if (el && keyboard && el.matches(":focus-visible")) show(el);
	};
	const onKey = (event: KeyboardEvent) => {
		if (!event.metaKey && !event.ctrlKey && !event.altKey) keyboard = true;
		if (event.key === "Escape" && current) hide();
	};

	root.addEventListener("pointermove", onMove, true);
	root.addEventListener("pointerover", onOver);
	root.addEventListener("pointerdown", onDown, true);
	root.addEventListener("focusin", onFocus);
	root.addEventListener("focusout", hide);
	root.addEventListener("keydown", onKey, true);
	root.addEventListener("scroll", hide, true);
	return () => {
		hide();
		root.removeEventListener("pointermove", onMove, true);
		root.removeEventListener("pointerover", onOver);
		root.removeEventListener("pointerdown", onDown, true);
		root.removeEventListener("focusin", onFocus);
		root.removeEventListener("focusout", hide);
		root.removeEventListener("keydown", onKey, true);
		root.removeEventListener("scroll", hide, true);
		tip.remove();
	};
}
