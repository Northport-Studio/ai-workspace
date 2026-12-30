import type { Preferences, ShellPrefs, ShellRightPanel } from "@yard/shared/contract";
import { shellParts, type FeatureKey, type ShellParts } from "@yard/shared/mod";
import { shellMode, type ShellMode } from "#lib/breakpoints.ts";
import { FRAME_KEY, type BrowserFrame } from "#lib/state/layout.svelte.ts";

/**
 * The app shell's frame (plan F36): how wide the sidebar, the right panel and the bottom panel are, which are open,
 * which rail apps are hidden. Kept twice: in this browser (`yard:shell`, read at once so the first paint is right) and
 * on the person's account (`prefs.shell`, so it follows them). The account copy wins once it has been read.
 *
 * A browser that never had the new shell starts from the old workspace frame (`yard:frame`, `#lib/state/layout`):
 * its sidebar width and open state and its bottom panel carry over. The old key is left for the old frame, which
 * still reads it until F47 removes it.
 */

/** The sidebar: its default width and how far its edge is dragged. */
export const SIDEBAR = { width: 240, min: 200, max: 360 } as const;
/** A right panel (details, chat, comments): per app. */
export const RIGHT_PANEL = { width: 360, min: 300, max: 560 } as const;
/** The bottom panel (terminal, output): the main area keeps `kept` px above it. */
export const BOTTOM = { height: 280, min: 120, kept: 200 } as const;

/** This browser's copy of the frame. */
export const SHELL_KEY = "yard:shell";
/** This browser's choice of shell (`?shell=pane` / `?shell=old` set it). */
export const SHELL_FLAG_KEY = "yard:shell-flag";

const clamp = (n: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, n)));
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const clampSidebar = (px: number): number => clamp(px, SIDEBAR.min, SIDEBAR.max);
export const clampRightPanel = (px: number): number => clamp(px, RIGHT_PANEL.min, RIGHT_PANEL.max);
/** The bottom panel in a main area this tall (0: not measured yet, nothing but the least height applies). */
export const clampBottom = (px: number, mainHeight = 0): number => clamp(px, BOTTOM.min, mainHeight > 0 ? Math.max(BOTTOM.min, mainHeight - BOTTOM.kept) : 4000);

/** The new shell's frame from the old workspace frame (`yard:frame`): what it had that still means something. */
export function migrateFrame(old: BrowserFrame | null | undefined): ShellPrefs {
	if (!old || typeof old !== "object") return {};
	const out: ShellPrefs = {};
	if (typeof old.sidebarOpen === "boolean") out.sidebarOpen = old.sidebarOpen;
	if (num(old.sidebarWidth)) out.sidebarWidth = clampSidebar(old.sidebarWidth);
	if (old.panel === "terminal" || old.panel === "git") out.bottomOpen = true;
	if (num(old.panelHeight)) out.bottomHeight = clampBottom(old.panelHeight);
	// The chat column beside a page is the chat app's right panel now.
	if (num(old.chatSize?.dockWidth)) out.rightPanel = { chat: { open: !old.chatCollapsed, width: clampRightPanel(old.chatSize.dockWidth) } };
	return out;
}

/** A stored frame read back: anything that is not the right shape is dropped, widths are brought into range. */
export function readShellPrefs(value: unknown): ShellPrefs {
	if (!value || typeof value !== "object") return {};
	const v = value as Record<string, unknown>;
	const out: ShellPrefs = {};
	if (typeof v.v2 === "boolean") out.v2 = v.v2;
	if (typeof v.sidebarOpen === "boolean") out.sidebarOpen = v.sidebarOpen;
	if (num(v.sidebarWidth)) out.sidebarWidth = clampSidebar(v.sidebarWidth);
	if (typeof v.bottomOpen === "boolean") out.bottomOpen = v.bottomOpen;
	if (num(v.bottomHeight)) out.bottomHeight = clampBottom(v.bottomHeight);
	if (typeof v.statusBar === "boolean") out.statusBar = v.statusBar;
	const hidden = (v.rail as { hidden?: unknown } | undefined)?.hidden;
	if (Array.isArray(hidden)) out.rail = { hidden: hidden.filter((h): h is string => typeof h === "string").slice(0, 60) };
	if (v.rightPanel && typeof v.rightPanel === "object") {
		const panels: Record<string, ShellRightPanel> = {};
		for (const [app, raw] of Object.entries(v.rightPanel as Record<string, unknown>)) {
			if (!raw || typeof raw !== "object") continue;
			const p = raw as Record<string, unknown>;
			panels[app] = {
				...(typeof p.open === "boolean" ? { open: p.open } : {}),
				...(typeof p.tab === "string" || p.tab === null ? { tab: p.tab as string | null } : {}),
				...(num(p.width) ? { width: clampRightPanel(p.width) } : {}),
			};
		}
		out.rightPanel = panels;
	}
	for (const key of ["lastScope", "runLocation"] as const) {
		const rec = v[key];
		if (!rec || typeof rec !== "object") continue;
		out[key] = Object.fromEntries(Object.entries(rec as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"));
	}
	return out;
}

/**
 * Whether the new shell is on: `?shell=pane` or `?shell=old` in the address decides (and is remembered in this
 * browser), else what this browser remembered, else the account's `prefs.shell.v2`. On by default since F47: only
 * `?shell=old`, a browser that remembers it, or an account that turned it off keeps the old chrome.
 */
export function shellFlag(param: string | null, remembered: string | null, account: boolean | undefined): boolean {
	if (param === "pane" || param === "v2") return true;
	if (param === "old" || param === "v1") return false;
	if (remembered === "pane") return true;
	if (remembered === "old") return false;
	return account !== false;
}

/** `shellFlag` against this browser: a `?shell=` given is remembered here, so the next page keeps it. */
export function readShellFlag(param: string | null, storage: Pick<Storage, "getItem" | "setItem"> | null, account: boolean | undefined): boolean {
	const on = shellFlag(param, storage?.getItem(SHELL_FLAG_KEY) ?? null, account);
	if (param !== null && storage && ["pane", "v2", "old", "v1"].includes(param)) storage.setItem(SHELL_FLAG_KEY, on ? "pane" : "old");
	return on;
}

/** What the frame needs from the app: the account's preferences, this browser's storage and the window's width. */
export interface FrameDeps {
	prefs: { readonly value: Preferences; update(change: Preferences): void; onLoad(fn: (value: Preferences) => void): () => void };
	storage: Pick<Storage, "getItem" | "setItem"> | null;
	width: () => number;
}

export class ShellFrame {
	/** The sidebar is open (wide windows). Under `RAIL_BELOW` it is the flyout's `flyout`. */
	sidebarOpen = $state(true);
	sidebarWidth = $state<number>(SIDEBAR.width);
	/** The sidebar over the main area in a narrow window, or the phone's drawer: open now, not remembered. */
	flyout = $state(false);
	bottomOpen = $state(false);
	bottomHeight = $state<number>(BOTTOM.height);
	statusBar = $state(true);
	hiddenRail = $state.raw<string[]>([]);
	rightPanels = $state.raw<Record<string, ShellRightPanel>>({});
	lastScope = $state.raw<Record<string, string>>({});
	/** Where new runs go, per project id (`default` for all projects): a runner id or `cloud` (F41). */
	runLocation = $state.raw<Record<string, string>>({});

	/** Yard's features whose mod is off in the project in view (plan 05): the shell leaves their parts out. */
	featuresOff = $state.raw<ReadonlySet<FeatureKey>>(new Set());

	readonly #deps: FrameDeps;

	/** Which of the shell's parts show (`shellParts`): the sidebar, the composer, the preview… */
	get parts(): ShellParts {
		return shellParts(this.featuresOff);
	}

	/** The project in view turned features off (or on): the sidebar mod off closes the sidebar's flyout too. */
	setFeaturesOff(off: Iterable<FeatureKey>): void {
		const next = new Set(off);
		if (next.size === this.featuresOff.size && [...next].every((f) => this.featuresOff.has(f))) return;
		this.featuresOff = next;
		if (next.has("sidebar")) this.flyout = false;
	}

	/** How the shell lays itself out at the window's width now. */
	get mode(): ShellMode {
		return shellMode(this.#deps.width());
	}

	/** Whether the sidebar is drawn beside the main area (not folded into the rail). */
	get sidebarDocked(): boolean {
		return this.parts.sidebar && this.mode === "wide" && this.sidebarOpen;
	}

	/** Whether the sidebar shows at all: docked, or as the flyout or drawer. Never while the sidebar mod is off. */
	get sidebarShown(): boolean {
		return this.sidebarDocked || (this.parts.sidebar && this.mode !== "wide" && this.flyout);
	}

	constructor(deps: FrameDeps) {
		this.#deps = deps;
		const local = this.#readLocal();
		this.#apply({ ...local, ...readShellPrefs(deps.prefs.value.shell) });
		deps.prefs.onLoad((value) => this.#apply(readShellPrefs(value.shell)));
	}

	#readLocal(): ShellPrefs {
		const storage = this.#deps.storage;
		if (!storage) return {};
		const parse = (key: string): unknown => {
			try {
				return JSON.parse(storage.getItem(key) ?? "null");
			} catch {
				return null;
			}
		};
		const mine = parse(SHELL_KEY);
		if (mine) return readShellPrefs(mine);
		// First time in the new shell in this browser: start from the old frame, and remember it as ours.
		const migrated = migrateFrame(parse(FRAME_KEY) as BrowserFrame | null);
		if (Object.keys(migrated).length) storage.setItem(SHELL_KEY, JSON.stringify(migrated));
		return migrated;
	}

	#apply(p: ShellPrefs): void {
		if (p.sidebarOpen !== undefined) this.sidebarOpen = p.sidebarOpen;
		if (p.sidebarWidth !== undefined) this.sidebarWidth = p.sidebarWidth;
		if (p.bottomOpen !== undefined) this.bottomOpen = p.bottomOpen;
		if (p.bottomHeight !== undefined) this.bottomHeight = p.bottomHeight;
		if (p.statusBar !== undefined) this.statusBar = p.statusBar;
		if (p.rail?.hidden) this.hiddenRail = p.rail.hidden;
		if (p.rightPanel) this.rightPanels = { ...this.rightPanels, ...p.rightPanel };
		if (p.lastScope) this.lastScope = { ...this.lastScope, ...p.lastScope };
		if (p.runLocation) this.runLocation = { ...this.runLocation, ...p.runLocation };
	}

	/** Everything this browser keeps, as `prefs.shell`. */
	get snapshot(): ShellPrefs {
		return {
			sidebarOpen: this.sidebarOpen,
			sidebarWidth: this.sidebarWidth,
			bottomOpen: this.bottomOpen,
			bottomHeight: this.bottomHeight,
			statusBar: this.statusBar,
			rail: { hidden: this.hiddenRail },
			rightPanel: this.rightPanels,
			lastScope: this.lastScope,
			runLocation: this.runLocation,
		};
	}

	#save(change: ShellPrefs): void {
		this.#deps.storage?.setItem(SHELL_KEY, JSON.stringify(this.snapshot));
		this.#deps.prefs.update({ shell: { ...this.#deps.prefs.value.shell, ...change } });
	}

	/** Mod+\: the sidebar in a wide window, the flyout in a narrow one. */
	toggleSidebar(): void {
		if (!this.parts.sidebar) return;
		if (this.mode === "wide") this.setSidebarOpen(!this.sidebarOpen);
		else this.flyout = !this.flyout;
	}

	setSidebarOpen(open: boolean): void {
		this.sidebarOpen = open;
		this.#save({ sidebarOpen: open });
	}

	setSidebarWidth(px: number): void {
		this.sidebarWidth = clampSidebar(px);
		this.#save({ sidebarWidth: this.sidebarWidth });
	}

	resetSidebarWidth(): void {
		this.setSidebarWidth(SIDEBAR.width);
	}

	/** One app's right panel: closed, no tab and the default width until the person changes it. */
	rightPanel(app: string): Required<ShellRightPanel> {
		const p = this.rightPanels[app] ?? {};
		return { open: p.open ?? false, tab: p.tab ?? null, width: p.width ?? RIGHT_PANEL.width };
	}

	setRightPanel(app: string, change: ShellRightPanel): void {
		const next = { ...this.rightPanel(app), ...change };
		if (change.width !== undefined) next.width = clampRightPanel(change.width);
		this.rightPanels = { ...this.rightPanels, [app]: next };
		this.#save({ rightPanel: this.rightPanels });
	}

	setBottom(change: { open?: boolean; height?: number }, mainHeight = 0): void {
		if (change.open !== undefined) this.bottomOpen = change.open;
		if (change.height !== undefined) this.bottomHeight = clampBottom(change.height, mainHeight);
		this.#save({ bottomOpen: this.bottomOpen, bottomHeight: this.bottomHeight });
	}

	setStatusBar(on: boolean): void {
		this.statusBar = on;
		this.#save({ statusBar: on });
	}

	/** "Hide from rail" and back. */
	setRailHidden(id: string, hidden: boolean): void {
		const rest = this.hiddenRail.filter((h) => h !== id);
		this.hiddenRail = hidden ? [...rest, id] : rest;
		this.#save({ rail: { hidden: this.hiddenRail } });
	}

	/** The scope last opened in this org (`all` or a project key); none yet: null. */
	lastScopeOf(orgId: string): string | null {
		return this.lastScope[orgId] ?? null;
	}

	rememberScope(orgId: string, scope: string): void {
		if (this.lastScope[orgId] === scope) return;
		this.lastScope = { ...this.lastScope, [orgId]: scope };
		this.#save({ lastScope: this.lastScope });
	}

	/**
	 * Where new runs of a project go: a runner id, `cloud`, or null (Yard picks). A project without a choice of its
	 * own (or set back to `default`) follows the `default` entry.
	 */
	runLocationOf(projectId: string | null): string | null {
		const own = projectId ? this.runLocation[projectId] : undefined;
		const value = own && own !== "default" ? own : this.runLocation.default;
		return value && value !== "auto" ? value : null;
	}

	/**
	 * `location` null: a project back to the default, the default back to Yard's choice. Stored as a word, not
	 * removed: the account merges `runLocation` key by key, so a removed key would come back.
	 */
	setRunLocation(projectId: string | null, location: string | null): void {
		const key = projectId ?? "default";
		this.runLocation = { ...this.runLocation, [key]: location ?? (projectId ? "default" : "auto") };
		this.#save({ runLocation: this.runLocation });
	}
}
