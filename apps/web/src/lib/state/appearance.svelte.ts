/**
 * Theme, text size and font, per browser (Settings → Account → Appearance).
 *
 * They live in `localStorage` only, not on the account: the preferences schema is closed and the API does
 * not change for them. app.html reads the same keys before the first paint, so a reload never flashes the
 * other theme; this module keeps `<html data-theme data-text-size data-font>` in step afterwards.
 */

import { isThemeId, themeById, type ThemeDef, type ThemeId } from "#lib/themes/registry.ts";

/** `system`, `light`, `dark`, or the id of a "Just for fun" theme (`lib/themes/registry.ts`). */
export type Theme = "system" | "light" | "dark" | ThemeId;
/** Which of its own light and dark a theme marked `both` shows; `system` follows the device. */
export type ThemeVariant = "system" | "light" | "dark";
export type TextSize = "default" | "large";
/** `dyslexic`: OpenDyslexic for the interface; code keeps the mono font. */
export type Font = "default" | "dyslexic";

export const THEME_KEY = "yard:theme";
export const THEME_VARIANT_KEY = "yard:theme-variant";
export const TEXT_SIZE_KEY = "yard:text-size";
export const FONT_KEY = "yard:font";

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
	try {
		const value = localStorage.getItem(key);
		return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
	} catch {
		return fallback;
	}
}

function write(key: string, value: string, fallback: string): void {
	try {
		if (value === fallback) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// Storage is blocked (a private window): the choice holds for this page only.
	}
}

/** A stored theme: the three built-in choices or a registered theme; anything else (a theme removed since) is System. */
function readTheme(): Theme {
	try {
		const value = localStorage.getItem(THEME_KEY);
		return value === "light" || value === "dark" || isThemeId(value) ? (value as Theme) : "system";
	} catch {
		return "system";
	}
}

const skinLoads = new Map<string, Promise<unknown>>();
/** Fetches a skin's stylesheet once, the first time it is shown: Light and Dark users never pay for them. */
function loadSkin(skin: ThemeDef): Promise<unknown> {
	let load = skinLoads.get(skin.id);
	if (!load) {
		load = skin.css().catch(() => skinLoads.delete(skin.id));
		skinLoads.set(skin.id, load);
	}
	return load;
}

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);

export class Appearance {
	theme = $state<Theme>("system");
	variant = $state<ThemeVariant>("system");
	textSize = $state<TextSize>("default");
	font = $state<Font>("default");
	/** What the system asks for, kept live so "System" follows a change while the page is open. */
	systemDark = $state(false);

	/** The "Just for fun" theme chosen, if one is. */
	skin = $derived<ThemeDef | undefined>(themeById(this.theme));

	/** The light or dark actually shown: a theme's own base for a skin (its variant when it has both), else the choice. */
	resolved = $derived.by<"light" | "dark">(() => {
		const skin = this.skin;
		if (skin) {
			if (skin.scheme !== "both") return skin.scheme;
			return this.variant === "system" ? (this.systemDark ? "dark" : "light") : this.variant;
		}
		return this.theme === "system" ? (this.systemDark ? "dark" : "light") : (this.theme as "light" | "dark");
	});

	#listeners = new Set<(theme: "light" | "dark") => void>();

	constructor() {
		if (typeof window === "undefined") return;
		this.theme = readTheme();
		this.variant = read<ThemeVariant>(THEME_VARIANT_KEY, ["system", "light", "dark"], "system");
		this.textSize = read<TextSize>(TEXT_SIZE_KEY, ["default", "large"], "default");
		this.font = read<Font>(FONT_KEY, ["default", "dyslexic"], "default");
		const query = darkQuery();
		if (this.skin) void loadSkin(this.skin);
		this.systemDark = query?.matches ?? false;
		query?.addEventListener("change", (event) => {
			this.systemDark = event.matches;
			// A skin with both variants follows the device while its variant is System.
			if (this.skin?.scheme === "both") this.#apply();
			else this.#notify();
		});
		// Another tab changed it.
		window.addEventListener("storage", (event) => {
			if (event.key === THEME_KEY) this.theme = readTheme();
			if (event.key === THEME_VARIANT_KEY) this.variant = read<ThemeVariant>(THEME_VARIANT_KEY, ["system", "light", "dark"], "system");
			if (event.key === TEXT_SIZE_KEY) this.textSize = read<TextSize>(TEXT_SIZE_KEY, ["default", "large"], "default");
			if (event.key === FONT_KEY) this.font = read<Font>(FONT_KEY, ["default", "dyslexic"], "default");
			this.#apply();
		});
	}

	setTheme(theme: Theme): void {
		this.theme = theme;
		write(THEME_KEY, theme, "system");
		this.#apply();
	}

	setVariant(variant: ThemeVariant): void {
		this.variant = variant;
		write(THEME_VARIANT_KEY, variant, "system");
		this.#apply();
	}

	setTextSize(size: TextSize): void {
		this.textSize = size;
		write(TEXT_SIZE_KEY, size, "default");
		this.#apply();
	}

	setFont(font: Font): void {
		this.font = font;
		write(FONT_KEY, font, "default");
		this.#apply();
	}

	/** Calls `fn` with the shown theme whenever it changes (the terminal and code editor recolour themselves). */
	subscribe(fn: (theme: "light" | "dark") => void): () => void {
		this.#listeners.add(fn);
		return () => this.#listeners.delete(fn);
	}

	#apply(): void {
		const root = document.documentElement;
		const skin = this.skin;
		if (skin) {
			// A skin sits on a light or dark of its own, so every `data-theme` rule keeps working under it.
			root.dataset.skin = skin.id;
			root.dataset.theme = this.resolved;
			void loadSkin(skin);
		} else {
			root.removeAttribute("data-skin");
			if (this.theme === "system") root.removeAttribute("data-theme");
			else root.dataset.theme = this.theme;
		}
		if (this.textSize === "large") root.dataset.textSize = "large";
		else root.removeAttribute("data-text-size");
		if (this.font === "dyslexic") root.dataset.font = "dyslexic";
		else root.removeAttribute("data-font");
		const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
		if (meta) meta.content = skin ? this.resolved : this.theme === "system" ? "light dark" : this.theme;
		this.#notify();
	}

	#notify(): void {
		for (const fn of this.#listeners) fn(this.resolved);
	}
}

export const appearance = new Appearance();

/** Reads a theme variable (`--bg`, `--text`, `--code-keyword`, …) as the browser resolved it now. */
export function themeVar(name: string, fallback = ""): string {
	if (typeof document === "undefined") return fallback;
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}
