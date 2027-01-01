/**
 * How one key combination is written and matched, under the command
 * registry (`commands/keys.ts`, `commands/registry.svelte.ts`): which keys
 * the app binds, whether a key press is one of them, and how they are
 * written for people. No runes here, so it is unit-tested on its own.
 */
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The combinations the app binds, by what they do: the one place a key is chosen, read by the rows that
 * bind it and by every hint that shows it.
 */
export const KEYS = {
	palette: "Mod+K",
	/** The work composer, from anywhere: ⇧⌘J is the chat's minimise. */
	compose: "Mod+J",
	/** A doc's chat column, hidden or shown. */
	docChat: "Mod+.",
	/** The tab on screen, pinned or unpinned. */
	pinTab: "Mod+Shift+P",
	addMenu: "Shift+A",
	addNote: "N",
	connectRepo: "Shift+R",
	upload: "U",
	organize: "Shift+O",
	undo: "Mod+Z",
	redo: "Mod+Shift+Z",
	settings: "Shift+S",
	/** Two keys one after the other: the Settings menu of the top bar. */
	settingsMenu: "G S",
	owners: "Shift+W",
	shortcuts: "?",
	/** Inspect mode: which mod fills each part of the page. By the physical key: ⌥I types a sign on a Mac. */
	inspect: "Alt+KeyI",
	// By the physical key: Shift+1 is "!" on one layout and something else on the next.
	fit: "Shift+Digit1",
	nearest: "Shift+Digit2",
	selectAll: "Mod+A",
	group: "Mod+G",
	ungroup: "Mod+Shift+G",
	select: "V",
	hand: "H",
	pan: "Space",
	open: "Enter",
	delete: "Delete",
	deselect: "Escape",
} as const;

interface Combo {
	mod: boolean;
	/** The Control key itself, on every platform (`Ctrl+\``); on Windows and Linux it is Mod too. */
	ctrl: boolean;
	shift: boolean;
	alt: boolean;
	key: string;
}

function parse(keys: string): Combo {
	const parts = keys.split("+");
	// "Mod++" would be a plus; none of ours is.
	const key = parts.pop() ?? "";
	const has = (name: string) => parts.some((part) => part.toLowerCase() === name);
	return { mod: has("mod"), ctrl: has("ctrl"), shift: has("shift"), alt: has("alt"), key: key.toLowerCase() };
}

/** The key of an event as the table writes it: letters in lower case, a space as `space`. */
function keyOf(event: KeyboardEvent): string {
	if (event.key === " ") return "space";
	return event.key.toLowerCase();
}

/**
 * Whether `event` is the combination `keys`. `Mod` is ⌘ on a Mac and Ctrl elsewhere (so Ctrl+K in a Mac text field
 * stays the field's own); `Ctrl` is the Control key everywhere (Mod is Ctrl off a Mac, so there the two are one); the
 * other modifiers must match exactly. A printable sign (`?`) is whatever key types it.
 */
export function matches(keys: string, event: KeyboardEvent, mac = MAC): boolean {
	const combo = parse(keys);
	// `Digit1` and `KeyI` name the physical key, whatever it types with Shift or Alt held.
	const key = /^(digit\d|key[a-z])$/.test(combo.key) ? event.code.toLowerCase() : keyOf(event);
	if (key !== combo.key) return false;
	const ctrl = combo.ctrl || (!mac && combo.mod);
	const meta = mac && combo.mod;
	if (event.ctrlKey !== ctrl || event.metaKey !== meta || event.altKey !== combo.alt) return false;
	const sign = combo.key.length === 1 && !/[a-z0-9]/.test(combo.key);
	return sign || event.shiftKey === combo.shift;
}

/** The keys of a sequence (`G S`: G, then S), or null for a single combination. */
export function sequenceOf(keys: string): [first: string, second: string] | null {
	const parts = keys.split(" ");
	return parts.length === 2 ? [parts[0]!, parts[1]!] : null;
}

const NAMES: Record<string, [mac: string, other: string]> = {
	mod: ["⌘", "Ctrl"],
	ctrl: ["⌃", "Ctrl"],
	shift: ["⇧", "Shift"],
	alt: ["⌥", "Alt"],
	space: ["Space", "Space"],
	escape: ["Esc", "Esc"],
	enter: ["↵", "Enter"],
	delete: ["⌫", "Delete"],
	backspace: ["⌫", "Backspace"],
	arrowleft: ["←", "←"],
	arrowright: ["→", "→"],
	arrowup: ["↑", "↑"],
	arrowdown: ["↓", "↓"],
};

/** A combination as this machine writes it: `⇧⌘Z` on a Mac, `Ctrl Shift Z` elsewhere. */
export function formatKeys(keys: string, mac = MAC): string {
	const sequence = sequenceOf(keys);
	if (sequence) return `${formatKeys(sequence[0], mac)} then ${formatKeys(sequence[1], mac)}`;
	const parts = keys.split("+").map((part) => {
		const name = NAMES[part.toLowerCase()];
		if (/^Digit\d$/.test(part)) return part.slice(5);
		if (/^Key[A-Z]$/.test(part)) return part.slice(3);
		return name ? name[mac ? 0 : 1] : part.length === 1 ? part.toUpperCase() : part;
	});
	if (!mac) return parts.join(" ");
	// The Mac order: ⌃⌥⇧⌘, then the key.
	const order = ["⌃", "⌥", "⇧", "⌘"];
	const mods = parts.filter((part) => order.includes(part)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
	return [...mods, ...parts.filter((part) => !order.includes(part))].join("");
}

/** True when keystrokes on `target` are text input and must not act as shortcuts. */
export function isTyping(target: EventTarget | null): boolean {
	if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
	if (target.isContentEditable || target.closest(".monaco-editor, [data-hotkeys-off]")) return true;
	if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
	return target instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "range", "file"].includes(target.type);
}
