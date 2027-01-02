/**
 * Shortcuts are written in the source as a Mac shows them (`⇧⌘K`). Elsewhere the same keys have words: the shared
 * components that draw a shortcut (a menu row, a key hint, a button's tooltip) pass it through here.
 */
export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const WORD: Record<string, string> = { "⌃": "Ctrl", "⌘": "Ctrl", "⌥": "Alt", "⇧": "Shift", "⌫": "Backspace", "↵": "Enter", "⏎": "Enter" };
const ORDER = ["Ctrl", "Alt", "Shift"];

/** `text` with every Mac shortcut in it written for this machine: `Save (⌘S)` reads `Save (Ctrl S)` off a Mac. */
export function platformKeys(text: string, mac: boolean = IS_MAC): string {
	if (mac) return text.replaceAll("⌘/Ctrl+", "⌘");
	return text.replaceAll("⌘/Ctrl", "Ctrl").replace(/([⌃⌥⇧⌘]+)([^\s⌃⌥⇧⌘)]?)/g, (_all, mods: string, key: string) => {
		const held = [...new Set([...mods].map((m) => WORD[m]!))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
		return [...held, ...(key ? [WORD[key] ?? key] : [])].join(" ");
	});
}
