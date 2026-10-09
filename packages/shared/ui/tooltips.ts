import { anchorTo } from "./anchor.ts";

/**
 * One tooltip for the whole page. Every icon-only control gets one from its name, on hover and on keyboard
 * focus, without each component carrying its own: a button, link or `[role=button]` with no visible text and an
 * `aria-label` (or `data-tip`, which may add the shortcut: "Collapse (⌘B)"). A `title` on such a control is
 * moved to `data-tip` so the browser's own tooltip does not appear twice.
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

	const onOver = (event: PointerEvent) => {
		const el = targetOf(event.target);
		if (el === current) return;
		hide();
		if (el) timer = setTimeout(() => show(el), 350);
	};
	const onFocus = (event: FocusEvent) => {
		const el = targetOf(event.target);
		hide();
		if (el && el.matches(":focus-visible")) show(el);
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key === "Escape" && current) hide();
	};

	root.addEventListener("pointerover", onOver);
	root.addEventListener("pointerdown", hide, true);
	root.addEventListener("focusin", onFocus);
	root.addEventListener("focusout", hide);
	root.addEventListener("keydown", onKey, true);
	root.addEventListener("scroll", hide, true);
	return () => {
		hide();
		root.removeEventListener("pointerover", onOver);
		root.removeEventListener("pointerdown", hide, true);
		root.removeEventListener("focusin", onFocus);
		root.removeEventListener("focusout", hide);
		root.removeEventListener("keydown", onKey, true);
		root.removeEventListener("scroll", hide, true);
		tip.remove();
	};
}
