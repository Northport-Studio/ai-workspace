// Northport Studio's page behaviour: the theme switch, the work filter, the two select menus, the brief drop zone and
// the enquiry form. Plain JavaScript with no build step, so the site deploys as it is with Apps hosting.
//
// The form posts to the project's feedback form: POST <api>/v1/feedback-forms/<slug>, the URL in the form's
// data-form-url. With no URL (the template before a project fills it in) it only shows what it would send.

const TITLE_MAX = 140;
const BODY_MAX = 5000;

/**
 * Wires the page under `root` and returns a function that undoes it.
 * @param {Document | HTMLElement} root
 * @param {{ ontheme?: () => void }} [options] `ontheme` replaces the built-in switch (an app that keeps the theme itself).
 * @returns {() => void}
 */
export function start(root, options = {}) {
	const doc = root.ownerDocument ?? /** @type {Document} */ (root);
	/** @type {(() => void)[]} */
	const undo = [];
	/** @param {EventTarget} target @param {string} type @param {(e: any) => void} fn */
	const on = (target, type, fn) => {
		target.addEventListener(type, fn);
		undo.push(() => target.removeEventListener(type, fn));
	};
	/** @param {string} sel @returns {HTMLElement | null} */
	const one = (sel) => root.querySelector(sel);
	/** @param {string} sel @returns {HTMLElement[]} */
	const all = (sel) => Array.from(root.querySelectorAll(sel));

	/** @type {HTMLElement | null} */
	let openMenu = null;
	/** @type {HTMLElement | null} */
	let openTrigger = null;
	/** @type {File[]} */
	let files = [];

	function toast(text, tone = "") {
		const host = one("[data-np-toasts]");
		if (!host) return;
		const el = doc.createElement("div");
		el.className = `p-toast ${tone}`.trim();
		el.setAttribute("role", "status");
		const span = doc.createElement("span");
		span.className = "p-toast-text";
		span.textContent = text;
		el.append(span);
		host.append(el);
		setTimeout(() => el.remove(), 4000);
	}

	function closeMenu() {
		if (!openMenu) return;
		openMenu.classList.remove("is-open");
		openTrigger?.setAttribute("aria-expanded", "false");
		openTrigger?.focus({ preventScroll: true });
		openMenu = null;
		openTrigger = null;
	}

	/** The menu is fixed, under its trigger. @param {HTMLElement} menu @param {HTMLElement} trigger */
	function place(menu, trigger) {
		const box = trigger.getBoundingClientRect();
		menu.style.left = `${Math.max(8, Math.min(box.left, doc.documentElement.clientWidth - 208))}px`;
		menu.style.top = `${box.bottom + 4}px`;
		menu.style.minWidth = `${box.width}px`;
	}

	/** @param {HTMLElement} trigger */
	function openMenuFor(trigger) {
		const menu = /** @type {HTMLElement | null} */ (root.querySelector(`#${trigger.dataset.npMenu}`));
		if (!menu) return;
		closeMenu();
		place(menu, trigger);
		menu.classList.add("is-open");
		trigger.setAttribute("aria-expanded", "true");
		openMenu = menu;
		openTrigger = trigger;
		/** @type {HTMLElement | null} */ (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector(".p-mi"))?.focus({ preventScroll: true });
	}

	/** @param {HTMLElement} item */
	function choose(item) {
		if (!openMenu || !openTrigger) return;
		for (const mi of openMenu.querySelectorAll(".p-mi")) mi.setAttribute("aria-checked", mi === item ? "true" : "false");
		const value = openTrigger.querySelector(".p-select-value");
		if (value) value.textContent = item.textContent?.trim() ?? "";
		closeMenu();
	}

	/** @param {string} name */
	function selectValue(name) {
		return one(`[data-np-menu][data-name="${name}"] .p-select-value`)?.textContent?.trim() ?? "";
	}

	/** @param {string} name @param {string} label */
	function setSelect(name, label) {
		const trigger = one(`[data-np-menu][data-name="${name}"]`);
		const menu = trigger && root.querySelector(`#${trigger.dataset.npMenu}`);
		if (!trigger || !menu) return;
		for (const mi of menu.querySelectorAll(".p-mi")) mi.setAttribute("aria-checked", mi.textContent?.trim() === label ? "true" : "false");
		const value = trigger.querySelector(".p-select-value");
		if (value) value.textContent = label;
	}

	function showFiles() {
		const text = one("[data-np-drop-text]");
		if (!text) return;
		if (files.length === 0) return;
		text.textContent = `Attached ${files.map((f) => f.name).join(", ")}`;
	}

	on(root, "click", (e) => {
		const t = /** @type {HTMLElement} */ (e.target);
		if (t.closest("[data-theme-toggle]")) {
			if (options.ontheme) options.ontheme();
			else doc.documentElement.dataset.theme = doc.documentElement.dataset.theme === "dark" ? "light" : "dark";
			return;
		}
		const seg = /** @type {HTMLElement | null} */ (t.closest("[data-np-filter] > button"));
		if (seg) {
			for (const b of seg.parentElement?.children ?? []) b.setAttribute("aria-pressed", b === seg ? "true" : "false");
			const kind = seg.dataset.kind;
			for (const card of all(".p-site-workcard")) card.hidden = kind !== "all" && card.dataset.kind !== kind;
			return;
		}
		const trigger = /** @type {HTMLElement | null} */ (t.closest("[data-np-menu]"));
		if (trigger) {
			if (openTrigger === trigger) closeMenu();
			else openMenuFor(trigger);
			return;
		}
		const item = /** @type {HTMLElement | null} */ (t.closest(".p-menu.is-open .p-mi"));
		if (item) return choose(item);
		const service = /** @type {HTMLElement | null} */ (t.closest("[data-np-type]"));
		if (service?.dataset.npType) setSelect("type", service.dataset.npType);
		const drop = t.closest("[data-np-drop]");
		if (drop) {
			/** @type {HTMLInputElement | null} */ (drop.querySelector("[data-np-files]"))?.click();
			return;
		}
		const toastButton = /** @type {HTMLElement | null} */ (t.closest("[data-np-toast]"));
		if (toastButton?.dataset.npToast) toast(toastButton.dataset.npToast);
	});

	on(doc, "pointerdown", (e) => {
		const t = /** @type {HTMLElement} */ (e.target);
		if (openMenu && !openMenu.contains(t) && !openTrigger?.contains(t)) closeMenu();
	});
	on(doc, "keydown", (e) => {
		if (!openMenu) return;
		const items = Array.from(openMenu.querySelectorAll(".p-mi"));
		const at = items.indexOf(/** @type {Element} */ (doc.activeElement));
		if (e.key === "Escape") closeMenu();
		else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			const next = items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length];
			/** @type {HTMLElement | undefined} */ (next)?.focus({ preventScroll: true });
		} else if ((e.key === "Enter" || e.key === " ") && at >= 0) {
			e.preventDefault();
			choose(/** @type {HTMLElement} */ (items[at]));
		}
	});
	// A scroll moves the open menu with its trigger.
	on(doc, "scroll", () => {
		if (openMenu && openTrigger) place(openMenu, openTrigger);
	});

	const drop = one("[data-np-drop]");
	if (drop) {
		const input = /** @type {HTMLInputElement | null} */ (drop.querySelector("[data-np-files]"));
		on(drop, "dragover", (e) => {
			e.preventDefault();
			drop.classList.add("is-over");
		});
		on(drop, "dragleave", () => drop.classList.remove("is-over"));
		on(drop, "drop", (e) => {
			e.preventDefault();
			drop.classList.remove("is-over");
			files = Array.from(e.dataTransfer?.files ?? []);
			showFiles();
		});
		if (input)
			on(input, "change", () => {
				files = Array.from(input.files ?? []);
				showFiles();
			});
	}

	const form = /** @type {HTMLFormElement | null} */ (one("[data-np-form]"));
	if (form)
		on(form, "submit", async (e) => {
			e.preventDefault();
			const data = new FormData(form);
			const name = String(data.get("name") ?? "").trim();
			const email = String(data.get("email") ?? "").trim();
			const message = String(data.get("message") ?? "").trim();
			const type = selectValue("type");
			const budget = selectValue("budget");
			const lines = [message, "", `Project type: ${type}`, `Budget: ${budget}`];
			// The feedback form takes text only: the files are named here and asked for in the reply.
			if (files.length > 0) lines.push(`Attached: ${files.map((f) => f.name).join(", ")}`);
			const payload = {
				kind: "other",
				title: `Enquiry from ${name}: ${type}, ${budget}`.slice(0, TITLE_MAX),
				body: lines.join("\n").slice(0, BODY_MAX),
				name: name || undefined,
				email: email || undefined,
				page: doc.location?.href,
			};
			const url = form.dataset.formUrl;
			if (!url) {
				toast(`Preview: this would send "${payload.title}"`);
				return;
			}
			const button = /** @type {HTMLButtonElement | null} */ (form.querySelector('[type="submit"]'));
			if (button) button.disabled = true;
			try {
				const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
				if (!res.ok) throw new Error(String(res.status));
				toast("Thanks, Henrik will reply by tomorrow", "success");
				form.reset();
				files = [];
			} catch {
				toast("That did not send. Write to hello@northport.studio instead.", "danger");
			} finally {
				if (button) button.disabled = false;
			}
		});

	return () => {
		closeMenu();
		for (const fn of undo.splice(0)) fn();
	};
}

// Opened as the site itself (not previewed inside an app), the page starts on its own.
if (typeof document !== "undefined" && document.body?.classList.contains("np-site")) start(document);
