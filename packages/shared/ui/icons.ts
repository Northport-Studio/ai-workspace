/**
 * The icon set is Pane's sprite (`@yard/pane/icons.svg`: Lucide shapes, ISC licence, https://lucide.dev/license).
 * `Icon` draws a symbol by its Lucide id; one set only, so a missing shape is appended to the sprite
 * (packages/pane/docs/icons.md), never drawn inline here.
 *
 * Yard's older names (`close`, `gear`, ...) still resolve through `ICON_MAP`, for names that come from mods (a mod's
 * manifest names its icon). The code uses Lucide ids (`scripts/codemods/icons.yml` renamed them); in dev each old
 * name logs one warning.
 */

/** Every symbol in the sprite, in sprite order (`@yard/pane/icons/names.json`; icons.test.ts keeps them equal). */
const LUCIDE_IDS = [
	"home", "house", "inbox", "send", "archive", "folder", "folder-open", "folder-plus", "file", "file-text", "file-code",
	"file-image", "file-plus", "files", "image", "images", "video", "music", "layout-grid", "layout-list", "list",
	"kanban", "table", "table-2", "calendar", "clock", "settings", "settings-2", "sliders-horizontal", "user", "users",
	"user-plus", "user-round", "at-sign", "mail", "message-square", "message-circle", "messages-square", "bell",
	"bell-off", "pencil", "pen-line", "square-pen", "copy", "clipboard", "scissors", "undo-2", "redo-2", "rotate-ccw",
	"refresh-cw", "trash-2", "trash", "archive-restore", "download", "upload", "share", "share-2", "external-link",
	"link", "link-2", "unlink", "paperclip", "bookmark", "star", "heart", "flag", "pin", "tag", "hash", "filter",
	"search", "plus", "minus", "check", "check-check", "x", "circle-x", "circle-check", "circle-alert", "triangle-alert",
	"octagon-alert", "info", "circle-help", "circle", "circle-dot", "circle-dashed", "loader-circle", "loader", "ban",
	// tokens-allow: the sprite's own ids, listed as Pane ships them (Yard's UI does not use them for AI actions).
	"lock", "unlock", "eye", "eye-off", "shield", "shield-check", "key", "bot", "sparkles", "wand-sparkles", "brain",
	"cpu", "terminal", "square-terminal", "code", "code-xml", "braces", "play", "pause", "square", "circle-play",
	"circle-stop", "skip-forward", "fast-forward", "git-branch", "git-commit-horizontal", "git-pull-request", "git-merge",
	"cloud", "cloud-off", "cloud-upload", "laptop", "monitor", "server", "hard-drive", "smartphone", "globe", "wifi",
	"plug", "zap", "grip-vertical", "grip-horizontal", "chevron-down", "chevron-up", "chevron-left", "chevron-right",
	"chevrons-up-down", "chevrons-left", "chevrons-right", "arrow-left", "arrow-right", "arrow-up", "arrow-down",
	"arrow-up-down", "arrow-up-right", "move", "ellipsis", "ellipsis-vertical", "menu", "panel-left", "panel-right",
	"panel-right-open", "panel-left-close", "maximize-2", "minimize-2", "sun", "moon", "contrast", "palette", "type",
	"bold", "italic", "underline", "strikethrough", "list-ordered", "list-checks", "quote", "heading-1", "align-left",
	"text-cursor-input", "command", "option", "keyboard", "mouse-pointer-2", "hand", "box", "boxes", "package",
	"gamepad-2", "rocket", "briefcase", "building-2", "store", "shopping-cart", "credit-card", "receipt", "chart-column",
	"chart-line", "chart-pie", "activity", "gauge", "history", "timer", "hourglass", "map-pin", "compass", "layers",
	"layout-dashboard", "component", "frame", "pen-tool", "shapes", "notebook-pen", "notebook", "book-open", "library",
	"sticky-note", "test-tube", "flask-conical", "bug", "list-filter", "arrow-down-wide-narrow", "arrow-up-narrow-wide",
	"calendar-days", "log-out", "log-in", "user-cog", "badge-check", "thumbs-up", "thumbs-down", "smile", "reply",
	"forward", "mic", "headphones", "phone", "database", "workflow", "route", "split", "merge", "send-horizontal",
	"corner-down-left", "corner-down-right", "square-check", "square-dashed", "mouse-pointer-click", "grab",
	"text-select", "replace", "file-diff", "diff", "git-compare", "gift", "folder-git-2", "ship", "alarm-clock",
	"app-window", "arrow-down-to-line", "arrow-right-left", "battery-full", "building", "calendar-clock",
	"calendar-range", "circle-pause", "circle-slash", "cloud-check", "columns-2", "columns-3", "cookie", "crop",
	"file-archive", "file-json", "file-spreadsheet", "file-video", "folder-input", "folder-tree", "graduation-cap",
	"hammer", "heading-2", "key-round", "layout-template", "life-buoy", "list-todo", "mail-open", "map",
	"message-square-plus", "newspaper", "puzzle", "reply-all", "rotate-cw", "rss", "save", "scroll-text", "server-cog",
	"signal", "smile-plus", "square-kanban", "telescope", "text-quote", "user-round-plus", "webhook", "wifi-off",
	"zoom-in", "image-plus", "folder-cog", "film", "clapperboard", "presentation", "message-circle-question",
	"hard-drive-download", "bot-message-square", "file-cog", "file-lock", "radio", "scan-eye", "handshake", "heading-3",
	"highlighter", "list-tree", "mail-check", "signal-high", "signal-low", "signal-medium", "square-arrow-out-up-right",
	"volume-2", "volume-x", "captions", "cloud-download", "folder-symlink", "audio-lines", "file-audio", "git-fork",
	"lock-keyhole", "user-lock", "crosshair", "book-open-check", "file-music", "slash", "target", "message-square-text",
	"megaphone", "rows-2", "github", "book-marked", "sheet", "dot", "ticket", "window-maximize", "window-restore", "tablet",
] as const;

export type LucideId = (typeof LUCIDE_IDS)[number];

/**
 * Yard's own names that differ from the sprite's, onto the symbol each one drew (names.json `yard`). Yard's other
 * names were already Lucide ids. `terminal`, `loader`, `merge` and `trash` are ids too, but Yard drew them as another
 * symbol: the old meaning wins while mods may still send them, so the sprite's own glyphs of those four are not
 * drawn by name.
 */
export const ICON_MAP = {
	close: "x",
	gear: "settings",
	terminal: "square-terminal",
	branch: "git-branch",
	expand: "maximize-2",
	steer: "corner-down-right",
	stop: "square",
	logout: "log-out",
	refresh: "refresh-cw",
	note: "sticky-note",
	dots: "ellipsis",
	columns: "columns-2",
	rows: "rows-2",
	undo: "undo-2",
	redo: "redo-2",
	grid: "layout-grid",
	grip: "grip-vertical",
	pointer: "mouse-pointer-2",
	broom: "layout-dashboard",
	sliders: "sliders-horizontal",
	issue: "circle-dot",
	commit: "git-commit-horizontal",
	alert: "circle-alert",
	at: "at-sign",
	chat: "message-square",
	"check-circle": "circle-check",
	"x-circle": "circle-x",
	loader: "loader-circle",
	minimize: "minimize-2",
	maximize: "window-maximize",
	restore: "window-restore",
	board: "frame",
	"pull-request": "git-pull-request",
	merge: "git-merge",
	external: "external-link",
	repo: "book-marked",
	comment: "message-circle",
	help: "circle-help",
	question: "message-circle-question",
	warning: "triangle-alert",
	feedback: "message-square-text",
	trash: "trash-2",
} as const satisfies Record<string, LucideId>;

export type YardName = keyof typeof ICON_MAP;
/** A Lucide id, or one of Yard's older names (resolved through `ICON_MAP`). */
export type IconName = LucideId | YardName;

/** The names a picker offers (the catalog, the design-system page): the sprite's ids. */
export const ICON_NAMES: readonly LucideId[] = LUCIDE_IDS;

const ids = new Set<string>(LUCIDE_IDS);

export function isIconName(name: string | null | undefined): name is IconName {
	return !!name && (Object.hasOwn(ICON_MAP, name) || ids.has(name));
}

const warned = new Set<string>();
const dev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;

/** The sprite id a name draws. An old Yard name maps (and warns once in dev); anything unknown draws `file`. */
export function iconId(name: string): LucideId {
	if (Object.hasOwn(ICON_MAP, name)) {
		if (dev && !warned.has(name)) {
			warned.add(name);
			console.warn(`Icon "${name}" is a Yard name: use "${ICON_MAP[name as YardName]}" (packages/shared/ui/icons.ts)`);
		}
		return ICON_MAP[name as YardName];
	}
	return ids.has(name) ? (name as LucideId) : "file";
}

/** Pane's icon sizes (tokens `iconSize`) and the stroke each one takes (`iconStroke`): it thins as the icon grows. */
export const ICON_SIZE = { xs: 12, sm: 14, md: 16, lg: 20, xl: 32 } as const;
export type IconSize = keyof typeof ICON_SIZE;

export function iconPx(size: IconSize | number): number {
	return typeof size === "number" ? size : ICON_SIZE[size];
}

/** The stroke, in the 24-unit grid of the symbols, for an icon drawn `px` wide. */
export function iconStroke(px: number): number {
	if (px <= 12) return 2;
	if (px <= 16) return 1.75;
	if (px <= 20) return 1.6;
	if (px <= 24) return 1.5;
	return 1.4;
}

let sprite = "";

/** Where the sprite is served (`Icon.svelte` sets it from `@yard/pane/icons.svg?url`, hashed by Vite). */
export function setIconSprite(url: string): void {
	sprite = url;
}

export function iconHref(name: string): string {
	return `${sprite}#i-${iconId(name)}`;
}

/** An icon as markup, for HTML built as a string in the page (agent replies, chips): the same drawing as `<Icon>`. */
export function iconSvg(name: string, size: IconSize | number = 16, stroke?: number): string {
	const px = iconPx(size);
	return `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke ?? iconStroke(px)}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="${iconHref(name)}"/></svg>`;
}

/**
 * The few shapes needed where the sprite cannot be referenced: a CSS mask (a `data:` URL holds no outside
 * reference) and the status page the API serves. Copied from the sprite; icons.test.ts keeps them equal.
 */
export const INLINE_ICONS = {
	file: `<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /><path d="M14 2v5a1 1 0 0 0 1 1h5" />`,
	folder: `<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />`,
	"git-pull-request": `<circle cx="18" cy="18" r="3" /><circle cx="6" cy="6" r="3" /><path d="M13 6h3a2 2 0 0 1 2 2v7" /><line x1="6" x2="6" y1="9" y2="21" />`,
	"circle-dot": `<circle cx="12" cy="12" r="1" /><circle cx="12" cy="12" r="10" />`,
	"git-commit-horizontal": `<circle cx="12" cy="12" r="3" /><line x1="3" x2="9" y1="12" y2="12" /><line x1="15" x2="21" y1="12" y2="12" />`,
	github: `<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" /><path d="M9 18c-4.51 2-5-2-7-2" />`,
	"circle-check": `<circle cx="12" cy="12" r="10" /><path d="m16 9-5.5 5.5L8 12" />`,
	"circle-alert": `<circle cx="12" cy="12" r="10" /><line x1="12" x2="12" y1="8" y2="12" /><line x1="12" x2="12.01" y1="16" y2="16" />`,
	"circle-x": `<circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" />`,
	clock: `<circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" />`,
	circle: `<circle cx="12" cy="12" r="10" />`,
} as const satisfies Partial<Record<LucideId, string>>;

export type InlineIconName = keyof typeof INLINE_ICONS;
