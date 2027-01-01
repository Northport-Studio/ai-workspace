/**
 * Theme, type scale and font, per browser (Settings → Account → Appearance): `prefs.appearance`
 * (`@yard/shared/contract` `AppearancePrefs`).
 *
 * The account keeps them (`prefs.appearance`, through `preferences`), so they follow the person to every browser;
 * `localStorage` keeps this browser's copy, which static/theme.js reads before the first paint, so a reload never flashes the
 * other theme or size. This module keeps `<html data-theme data-scale data-font data-motion>` in step afterwards.
 * Pane's tokens read those attributes (`[data-scale="comfortable"]`, `[data-font="opendyslexic"]`, ...).
 */
import { APPEARANCE_DEFAULTS, type AppearanceFont, type AppearancePrefs, type AppearanceScale, type AppearanceTheme } from "@yard/shared/contract";
import { preferences } from "./preferences.svelte.ts";

export type Theme = AppearanceTheme;
/** Pane's 13px `compact` scale or the 14px `comfortable` one. */
export type Scale = AppearanceScale;
/** `opendyslexic`: OpenDyslexic for the interface; code keeps the mono font. */
export type Font = AppearanceFont;

export const THEME_KEY = "yard:theme";
export const SCALE_KEY = "yard:scale";
export const FONT_KEY = "yard:font";
/** "reduce": no transitions or animations, whatever the system says. */
export const MOTION_KEY = "yard:motion";
/** Before Pane: "default" (14px) or "large". Read once, into `SCALE_KEY`, then removed. */
export const OLD_TEXT_SIZE_KEY = "yard:text-size";
/** A key only a browser that has used Yard before has: the account's preferences, cached. */
export const SEEN_KEY = "yard:preferences";

const SCALES: readonly Scale[] = ["compact", "comfortable"];
const FONTS: readonly Font[] = ["geist", "atkinson", "opendyslexic"];
/** Old font values and what they are now. */
const OLD_FONTS: Readonly<Record<string, Font>> = { default: "geist", dyslexic: "opendyslexic" };

/**
 * Themes that no longer exist, and the light or dark each one shows now. static/theme.js reads the same table before
 * the first paint (a test keeps them in step).
 */
export const RETIRED_THEMES: Readonly<Record<string, "light" | "dark">> = {
	win98: "light",
	aislop: "light",
	minimal: "light",
	saas: "light",
	web90s: "light",
	web2000s: "light",
	web2010s: "light",
	terminal: "dark",
	aqua: "light",
	enterprise: "light",
	xmin: "light",
};

export interface StoredAppearance {
	theme: Theme;
	scale: Scale;
	font: Font;
}

/**
 * What a browser's storage says, with the old keys read the way they were meant (§4.2): pure, so reading twice
 * gives the same answer.
 *   - theme: a retired one becomes its light or dark; anything else unknown is System.
 *   - scale: the stored one; else Comfortable for someone who used Yard before (they had 14px text, or larger),
 *     Compact for someone new.
 *   - font: `dyslexic` is `opendyslexic`, `default` is `geist`.
 */
export function readStored(get: (key: string) => string | null): StoredAppearance {
	const rawTheme = get(THEME_KEY);
	const theme: Theme =
		rawTheme === "light" || rawTheme === "dark" ? rawTheme : rawTheme !== null && Object.hasOwn(RETIRED_THEMES, rawTheme) ? RETIRED_THEMES[rawTheme]! : "system";
	const rawScale = get(SCALE_KEY);
	const before = get(OLD_TEXT_SIZE_KEY) !== null || get(SEEN_KEY) !== null || rawTheme !== null || get(FONT_KEY) !== null;
	const scale: Scale = rawScale && (SCALES as readonly string[]).includes(rawScale) ? (rawScale as Scale) : before ? "comfortable" : APPEARANCE_DEFAULTS.scale;
	const rawFont = get(FONT_KEY);
	const font: Font = rawFont && (FONTS as readonly string[]).includes(rawFont) ? (rawFont as Font) : rawFont !== null && Object.hasOwn(OLD_FONTS, rawFont) ? OLD_FONTS[rawFont]! : APPEARANCE_DEFAULTS.font;
	return { theme, scale, font };
}

/** The keys to write for a choice: only the new ones. The scale is always kept, so a new person stays Compact once Yard has seen them. */
export function storedEntries(value: StoredAppearance): { set: [string, string][]; remove: string[] } {
	const set: [string, string][] = [[SCALE_KEY, value.scale]];
	const remove = [OLD_TEXT_SIZE_KEY, "yard:theme-variant"];
	if (value.theme === APPEARANCE_DEFAULTS.theme) remove.push(THEME_KEY);
	else set.push([THEME_KEY, value.theme]);
	if (value.font === APPEARANCE_DEFAULTS.font) remove.push(FONT_KEY);
	else set.push([FONT_KEY, value.font]);
	return { set, remove };
}

function storageGet(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function save(value: StoredAppearance): void {
	const { set, remove } = storedEntries(value);
	try {
		for (const [key, v] of set) localStorage.setItem(key, v);
		for (const key of remove) localStorage.removeItem(key);
	} catch {
		// Storage is blocked (a private window): the choice holds for this page only.
	}
}

function saveMotion(on: boolean): void {
	try {
		if (on) localStorage.setItem(MOTION_KEY, "reduce");
		else localStorage.removeItem(MOTION_KEY);
	} catch {
		// Storage is blocked: the choice holds for this page, and the account keeps it.
	}
}

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);

export class Appearance {
	theme = $state<Theme>(APPEARANCE_DEFAULTS.theme);
	scale = $state<Scale>(APPEARANCE_DEFAULTS.scale);
	font = $state<Font>(APPEARANCE_DEFAULTS.font);
	/** Transitions and animations off, chosen in Yard (the system's own setting turns them off too). */
	reduceMotion = $state<boolean>(APPEARANCE_DEFAULTS.reduceMotion);
	/** What the system asks for, kept live so "System" follows a change while the page is open. */
	systemDark = $state(false);

	/** The light or dark actually shown. */
	resolved = $derived.by<"light" | "dark">(() => (this.theme === "system" ? (this.systemDark ? "dark" : "light") : this.theme));

	#listeners = new Set<(theme: "light" | "dark") => void>();

	constructor() {
		if (typeof window === "undefined") return;
		this.#load();
		// Rewrite old keys into new ones once; idempotent, since `readStored` is pure.
		save(this.#value());
		const query = darkQuery();
		this.systemDark = query?.matches ?? false;
		query?.addEventListener("change", (event) => {
			this.systemDark = event.matches;
			this.#notify();
		});
		// Another tab changed it.
		window.addEventListener("storage", (event) => {
			if (event.key !== THEME_KEY && event.key !== SCALE_KEY && event.key !== FONT_KEY && event.key !== MOTION_KEY) return;
			this.#load();
			this.#apply();
		});
		// The account's copy wins once it is read; an account with none yet takes this browser's.
		preferences.onLoad((value) => {
			if (value.appearance) this.adopt(value.appearance);
			else preferences.update({ appearance: this.prefs });
		});
	}

	/** What the account keeps. */
	get prefs(): Required<AppearancePrefs> {
		return { ...this.#value(), reduceMotion: this.reduceMotion };
	}

	/** Takes the account's choice (read on sign-in, or changed on another device) without sending it back. */
	adopt(value: AppearancePrefs): void {
		const next = { ...this.prefs, ...value };
		if (next.theme === this.theme && next.scale === this.scale && next.font === this.font && next.reduceMotion === this.reduceMotion) return;
		this.theme = next.theme;
		this.scale = next.scale;
		this.font = next.font;
		this.reduceMotion = next.reduceMotion;
		save(this.#value());
		saveMotion(this.reduceMotion);
		this.#apply();
	}

	setReduceMotion(on: boolean): void {
		this.reduceMotion = on;
		this.#commit();
	}

	setTheme(theme: Theme): void {
		this.theme = theme;
		this.#commit();
	}

	setScale(scale: Scale): void {
		this.scale = scale;
		this.#commit();
	}

	setFont(font: Font): void {
		this.font = font;
		this.#commit();
	}

	/** Calls `fn` with the shown theme whenever it changes (the terminal and code editor recolour themselves). */
	subscribe(fn: (theme: "light" | "dark") => void): () => void {
		this.#listeners.add(fn);
		return () => this.#listeners.delete(fn);
	}

	#value(): StoredAppearance {
		return { theme: this.theme, scale: this.scale, font: this.font };
	}

	#load(): void {
		const stored = readStored(storageGet);
		this.theme = stored.theme;
		this.scale = stored.scale;
		this.font = stored.font;
		this.reduceMotion = storageGet(MOTION_KEY) === "reduce";
	}

	#commit(): void {
		save(this.#value());
		saveMotion(this.reduceMotion);
		this.#apply();
		preferences.update({ appearance: this.prefs });
	}

	#apply(): void {
		applyAttributes(document.documentElement, this.#value());
		if (this.reduceMotion) document.documentElement.dataset.motion = "reduce";
		else document.documentElement.removeAttribute("data-motion");
		const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
		if (meta) meta.content = this.theme === "system" ? "light dark" : this.theme;
		this.#notify();
	}

	#notify(): void {
		for (const fn of this.#listeners) fn(this.resolved);
	}
}

/** `data-theme`, `data-scale` and `data-font` on an element, as static/theme.js sets them before the first paint. Defaults leave no attribute. */
export function applyAttributes(root: HTMLElement, value: StoredAppearance): void {
	if (value.theme === "system") root.removeAttribute("data-theme");
	else root.dataset.theme = value.theme;
	if (value.scale === "comfortable") root.dataset.scale = "comfortable";
	else root.removeAttribute("data-scale");
	if (value.font === "geist") root.removeAttribute("data-font");
	else root.dataset.font = value.font;
}

export const appearance = new Appearance();

/** Reads a theme variable (`--bg`, `--text`, `--code-keyword`, …) as the browser resolved it now. */
export function themeVar(name: string, fallback = ""): string {
	if (typeof document === "undefined") return fallback;
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}
