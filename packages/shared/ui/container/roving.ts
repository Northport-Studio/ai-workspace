/** Arrow / Home / End move focus between the enabled items matching `selector` inside the list element. */
export function rovingKeydown(event: KeyboardEvent, selector = "button"): void {
	const prev = "ArrowUp";
	const next = "ArrowDown";
	if (![prev, next, "Home", "End"].includes(event.key)) return;
	const list = event.currentTarget as HTMLElement;
	const items = [...list.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.hasAttribute("disabled"));
	if (!items.length) return;
	const at = items.indexOf(document.activeElement as HTMLElement);
	let to = at;
	if (event.key === "Home") to = 0;
	else if (event.key === "End") to = items.length - 1;
	else if (event.key === next) to = at < 0 ? 0 : Math.min(items.length - 1, at + 1);
	else to = at < 0 ? 0 : Math.max(0, at - 1);
	event.preventDefault();
	items[to]?.focus();
}
