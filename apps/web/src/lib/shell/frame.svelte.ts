import type { Preferences, ShellPrefs, ShellRightPanel } from "@yard/shared/contract";
import { OFF_BY_DEFAULT, shellParts, type FeatureKey, type ShellParts } from "@yard/shared/mod";
import { shellMode, type ShellMode } from "#lib/breakpoints.ts";


/**
 * The app shell's frame (plan F36): how wide the sidebar, the right panel and the bottom panel are, which are open,
 * which rail apps are hidden. Kept twice: in this browser (`yard:shell`, read at once so the first paint is right) and
 * on the person's account (`prefs.shell`, so it follows them). The account copy wins once it has been read.
 *
 * A browser that never had the new shell starts from the old workspace frame (`yard:frame`, gone with F54):
 * its sidebar width and open state and its bottom panel carry over. The old keys (the old frame, the old shell
 * switch `yard:shell-flag`) are read once, carried over, and removed.
 */

/** The sidebar: its default width and how far its edge is dragged. */
export const SIDEBAR = { width: 240, min: 200, max: 360 } as const;
/** A right panel (details, chat, comments): per app. */
export const RIGHT_PANEL = { width: 360, min: 300, max: 560 } as const;
/** The bottom panel (terminal, output): the main area keeps `kept` px above it. */
export const BOTTOM = { height: 280, min: 120, kept: 200 } as const;

/** This browser's copy of the frame. */
export const SHELL_KEY = "yard:shell";
/** The old workspace frame's copy in this browser, read once to start from. */
export const FRAME_KEY = "yard:frame";
/** The old keys: the old frame, the old switch between the classic chrome and this shell (F54). Removed when read. */
const OLD_KEYS = [FRAME_KEY, "yard:shell-flag"] as const;

/** What the old workspace frame stored, as far as it still means something. */
type OldFrame = {
	sidebarOpen?: boolean;
	sidebarWidth?: number;
	docPanelWidth?: number;
	chatSize?: { dockWidth?: number };
	chatCollapsed?: boolean;
	panel?: string | null;
	panelHeight?: number;
};

const clamp = (n: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, n)));
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const clampSidebar = (px: number): number => clamp(px, SIDEBAR.min, SIDEBAR.max);
export const clampRightPanel = (px: number): number => clamp(px, RIGHT_PANEL.min, RIGHT_PANEL.max);
/** The bottom panel in a main area this tall (0: not measured yet, nothing but the least height applies). */
export const clampBottom = (px: number, mainHeight = 0): number => clamp(px, BOTTOM.min, mainHeight > 0 ? Math.max(BOTTOM.min, mainHeight - BOTTOM.kept) : 4000);

/** The new shell's frame from the old workspace frame (`yard:frame`): what it had that still means something. */
export function migrateFrame(old: OldFrame | null | undefined): ShellPrefs {
	if (!old || typeof old !== "object") return {};
	const out: ShellPrefs = {};
	if (typeof old.sidebarOpen === "boolean") out.sidebarOpen = old.sidebarOpen;
	if (num(old.sidebarWidth)) out.sidebarWidth = clampSidebar(old.sidebarWidth);
	if (old.panel === "terminal" || old.panel === "git") out.bottomOpen = true;
	if (num(old.panelHeight)) out.bottomHeight = clampBottom(old.panelHeight);
	// The chat column beside a page is the chat app's right panel now.
	const dock = old.chatSize?.dockWidth;
	if (num(dock)) out.rightPanel = { chat: { open: !old.chatCollapsed, width: clampRightPanel(dock) } };
	return out;
}

/** A stored frame read back: anything that is not the right shape is dropped, widths are brought into range. */
export function readShellPrefs(value: unknown): ShellPrefs {
	if (!value || typeof value !== "object") return {};
	const v = value as Record<string, unknown>;
	const out: ShellPrefs = {};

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


/** What the frame needs from the app: the account's preferences, this browser's storage and the window's width. */
export interface FrameDeps {
	prefs: { readonly value: Preferences; update(change: Preferences): void; onLoad(fn: (value: Preferences) => void): () => void };
	storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
	width: () => number;
}

export class ShellFrame {
	/** The sidebar is open (wide windows). Under `RAIL_BELOW` it is the flyout's `flyout`. */
	sidebarOpen = $state(true);
	sidebarWidth = $state<number>(SIDEBAR.width);
	/** The sidebar over the main area in a narrow window, or the phone's drawer: open now, not remembered. */
	flyout = $state(false);
	/** The page on screen takes the room beside the rail (a prototype's viewer): the sidebar folds, as in a narrow window, and comes back with the next page. */
	fullPage = $state(false);
	bottomOpen = $state(false);
	bottomHeight = $state<number>(BOTTOM.height);
	statusBar = $state(true);
	hiddenRail = $state.raw<string[]>([]);
	rightPanels = $state.raw<Record<string, ShellRightPanel>>({});
	lastScope = $state.raw<Record<string, string>>({});
	/** Where new runs go, per project id (`default` for all projects): a runner id or `cloud` (F41). */
	runLocation = $state.raw<Record<string, string>>({});

	/** The switchable features turned off where the shell is (Settings › Features): the shell leaves them out. The defaults until they are read. */
	featuresOff = $state.raw<ReadonlySet<FeatureKey>>(OFF_BY_DEFAULT);

	readonly #deps: FrameDeps;

	/** Which of the shell's switchable parts show (`shellParts`): the preview. */
	get parts(): ShellParts {
		return shellParts(this.featuresOff);
	}

	/** The features turned off where the shell is (Settings › Features): their places and parts leave. */
	setFeaturesOff(off: Iterable<FeatureKey>): void {
		const next = new Set(off);
		if (next.size === this.featuresOff.size && [...next].every((f) => this.featuresOff.has(f))) return;
		this.featuresOff = next;
	}

	/** How the shell lays itself out at the window's width now. */
	get mode(): ShellMode {
		return shellMode(this.#deps.width());
	}

	/** The window and the page have room for the sidebar beside the main area. */
	get #docks(): boolean {
		return this.mode === "wide" && !this.fullPage;
	}

	/** Whether the sidebar is drawn beside the main area (not folded into the rail). */
	get sidebarDocked(): boolean {
		return this.#docks && this.sidebarOpen;
	}

	/** Whether the sidebar shows at all: docked, or as the flyout or drawer. */
	get sidebarShown(): boolean {
		return this.sidebarDocked || (!this.#docks && this.flyout);
	}

	/** A page that takes the whole room is on screen; returns what ends it. */
	takeFullPage(): () => void {
		this.fullPage = true;
		this.flyout = false;
		return () => {
			this.fullPage = false;
			this.flyout = false;
		};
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
		// First time in the shell in this browser: start from the old frame, and remember it as ours.
		const migrated = mine ? null : migrateFrame(parse(FRAME_KEY) as OldFrame | null);
		if (migrated && Object.keys(migrated).length) storage.setItem(SHELL_KEY, JSON.stringify(migrated));
		// The old keys are read once: carried over (or not needed), then forgotten.
		for (const key of OLD_KEYS) if (storage.getItem(key) !== null) storage.removeItem(key);
		return mine ? readShellPrefs(mine) : migrated!;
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

	/** Mod+\: the sidebar in a wide window, the flyout in a narrow one or over a page that takes the whole room. */
	toggleSidebar(): void {
		if (this.#docks) this.setSidebarOpen(!this.sidebarOpen);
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
