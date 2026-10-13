/**
 * Theme, text size, font and how the sidebar draws projects, per browser (Settings → Account → Appearance).
 *
 * They live in `localStorage` only, not on the account: the preferences schema is closed and the API does
 * not change for them. app.html reads the same keys before the first paint, so a reload never flashes the
 * other theme; this module keeps `<html data-theme data-text-size data-font>` in step afterwards.
 */

export type Theme = "system" | "light" | "dark";
export type TextSize = "default" | "large";
/** `dyslexic`: OpenDyslexic for the interface; code keeps the mono font. */
export type Font = "default" | "dyslexic";

/** `compact`: the sidebar lists each project as a status dot and its title; hovering one shows the rest in a card. */
export type ProjectRows = "detailed" | "compact";

export const THEME_KEY = "yard:theme";
export const TEXT_SIZE_KEY = "yard:text-size";
export const FONT_KEY = "yard:font";
export const PROJECT_ROWS_KEY = "yard:project-rows";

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

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);

export class Appearance {
	theme = $state<Theme>("system");
	textSize = $state<TextSize>("default");
	font = $state<Font>("default");
	projectRows = $state<ProjectRows>("detailed");
	/** What the system asks for, kept live so "System" follows a change while the page is open. */
	systemDark = $state(false);

	/** The theme actually shown. */
	resolved = $derived<"light" | "dark">(this.theme === "system" ? (this.systemDark ? "dark" : "light") : this.theme);

	#listeners = new Set<(theme: "light" | "dark") => void>();

	constructor() {
		if (typeof window === "undefined") return;
		this.theme = read<Theme>(THEME_KEY, ["system", "light", "dark"], "system");
		this.textSize = read<TextSize>(TEXT_SIZE_KEY, ["default", "large"], "default");
		this.font = read<Font>(FONT_KEY, ["default", "dyslexic"], "default");
		this.projectRows = read<ProjectRows>(PROJECT_ROWS_KEY, ["detailed", "compact"], "detailed");
		const query = darkQuery();
		this.systemDark = query?.matches ?? false;
		query?.addEventListener("change", (event) => {
			this.systemDark = event.matches;
			this.#notify();
		});
		// Another tab changed it.
		window.addEventListener("storage", (event) => {
			if (event.key === THEME_KEY) this.theme = read<Theme>(THEME_KEY, ["system", "light", "dark"], "system");
			if (event.key === TEXT_SIZE_KEY) this.textSize = read<TextSize>(TEXT_SIZE_KEY, ["default", "large"], "default");
			if (event.key === FONT_KEY) this.font = read<Font>(FONT_KEY, ["default", "dyslexic"], "default");
			if (event.key === PROJECT_ROWS_KEY) this.projectRows = read<ProjectRows>(PROJECT_ROWS_KEY, ["detailed", "compact"], "detailed");
			this.#apply();
		});
	}

	setTheme(theme: Theme): void {
		this.theme = theme;
		write(THEME_KEY, theme, "system");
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

	/** Nothing on `<html>` to change: the sidebar reads it. */
	setProjectRows(rows: ProjectRows): void {
		this.projectRows = rows;
		write(PROJECT_ROWS_KEY, rows, "detailed");
	}

	/** Calls `fn` with the shown theme whenever it changes (the terminal and code editor recolour themselves). */
	subscribe(fn: (theme: "light" | "dark") => void): () => void {
		this.#listeners.add(fn);
		return () => this.#listeners.delete(fn);
	}

	#apply(): void {
		const root = document.documentElement;
		if (this.theme === "system") root.removeAttribute("data-theme");
		else root.dataset.theme = this.theme;
		if (this.textSize === "large") root.dataset.textSize = "large";
		else root.removeAttribute("data-text-size");
		if (this.font === "dyslexic") root.dataset.font = "dyslexic";
		else root.removeAttribute("data-font");
		const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
		if (meta) meta.content = this.theme === "system" ? "light dark" : this.theme;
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
