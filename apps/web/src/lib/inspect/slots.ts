/**
 * Inspect mode's plain half: which parts of the page are mod slots, what each is called, what a mod needs, and the
 * project's tabs as rows with a switch. No runes and no DOM of its own (the elements come in), so it is unit-tested.
 * The state is `inspect.svelte.ts`.
 */
import type { ModSummary } from "@yard/shared/contract";
import { parseNeed } from "@yard/shared/mod";
import { SLOT_ALIASES } from "@yard/shared/view";

const ALIAS: Record<string, string> = SLOT_ALIASES;
/** A renamed slot's old and new names are the same slot (`pane.tab` is `panel.tab`). */
const sameSlot = (a: string, b: string): boolean => (ALIAS[a] ?? a) === (ALIAS[b] ?? b);

/** What a slot is called on its label: `home widget · Running`. Kinds are the view slots, plus the project's tab row. */
export const SLOT_LABEL: Record<string, string> = {
	"sidebar.section": "sidebar section",
	"pane.tab": "page",
	"project.tab": "project tab",
	"project.tabs": "project tabs",
	"project.overview.card": "overview card",
	"item.tab": "item tab",
	"item.overview.card": "overview card",
	"home.card": "home widget",
	"doc.block": "doc block",
	"chat.card": "chat card",
	"canvas.block": "canvas block",
	"entity.hover": "hover card",
	"settings.section": "settings section",
	"everything.view": "Files view",
	"files.view": "Files view",
	"research.example": "example viewer",
	"panel.tab": "panel tab",
	"rail.app": "rail app",
	"statusbar.item": "status item",
	"topbar.action": "top bar action",
	"phone.more": "More sheet row",
};
export const slotLabel = (kind: string): string => SLOT_LABEL[kind] ?? kind;

/** The selector of every element Inspect outlines: a view slot's view, a feature's page, the project's tab row. */
export const SLOT_SELECTOR = "[data-slot], [data-page-view]";

export interface SlotRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface SlotRegion {
	/** `<kind>|<mod>|<n>`: the same part keeps its id while the page scrolls. */
	id: string;
	kind: string;
	/** The mod that fills it (`core` for Yard's own), or null when the slot says none. */
	mod: string | null;
	/** What the label says instead of the mod's name (`7 from mods`): the element's `data-inspect-note`. */
	note: string | null;
	rect: SlotRect;
}

/** What `readRegions` needs of an element: a page's elements, or a fake in a test. */
export interface SlotElement {
	getAttribute(name: string): string | null;
	getBoundingClientRect(): SlotRect;
	readonly children?: ArrayLike<SlotElement> | HTMLCollection;
}

/** An element's box; a `display: contents` wrapper (a feature's page) has none of its own, so its children's together. */
function boxOf(el: SlotElement): SlotRect | null {
	const own = el.getBoundingClientRect();
	if (own.width > 0 && own.height > 0) return own;
	const kids = Array.from((el.children ?? []) as ArrayLike<SlotElement>).map((kid) => kid.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
	if (!kids.length) return null;
	const left = Math.min(...kids.map((r) => r.left));
	const top = Math.min(...kids.map((r) => r.top));
	return { left, top, width: Math.max(...kids.map((r) => r.left + r.width)) - left, height: Math.max(...kids.map((r) => r.top + r.height)) - top };
}

/** The slots on screen, clipped to the window; one out of sight or with no size is left out. */
export function readRegions(elements: Iterable<SlotElement>, view: { width: number; height: number }): SlotRegion[] {
	const seen = new Map<string, number>();
	const out: SlotRegion[] = [];
	for (const el of elements) {
		const kind = el.getAttribute("data-slot") ?? (el.getAttribute("data-page-view") !== null ? "pane.tab" : null);
		if (!kind) continue;
		const box = boxOf(el);
		if (!box) continue;
		const left = Math.max(0, box.left);
		const top = Math.max(0, box.top);
		const right = Math.min(view.width, box.left + box.width);
		const bottom = Math.min(view.height, box.top + box.height);
		if (right - left < 8 || bottom - top < 8) continue;
		const mod = el.getAttribute("data-mod") || null;
		const base = `${kind}|${mod ?? ""}`;
		const n = seen.get(base) ?? 0;
		seen.set(base, n + 1);
		out.push({ id: `${base}|${n}`, kind, mod, note: el.getAttribute("data-inspect-note") || null, rect: { left, top, width: right - left, height: bottom - top } });
	}
	return out;
}

/** A mod's name as people see it: Yard's own views are Core. */
export function modName(id: string | null, mods: readonly { id: string; name: string }[]): string {
	if (!id || id === "core") return "Core";
	return mods.find((m) => m.id === id)?.name ?? id;
}

export interface SlotMod {
	id: string;
	name: string;
	/** "By Yard", "Org", "Yours"… */
	source: string;
	on: boolean;
	/** It is the one filling the part that was clicked. */
	filling: boolean;
}

export function sourceOf(mod: Pick<ModSummary, "source" | "home" | "copiedFrom">): string {
	if (mod.source === "byyard") return "By Yard";
	if (mod.home === "project") return "Project";
	if (mod.copiedFrom) return "Copy";
	return mod.home === "user" ? "Yours" : mod.home === "org" ? "Org" : "Workspace";
}

/** The mods that put something in a slot of `kind`, on or off, the one filling the clicked part first. */
export function slotMods(kind: string, filling: string | null, summaries: readonly ModSummary[]): SlotMod[] {
	const surface = kind === "project.tabs" ? "project.tab" : kind;
	return summaries
		.filter((m) => m.id === filling || m.surfaces.some((s) => sameSlot(s, surface)))
		.map((m) => ({ id: m.id, name: m.name, source: sourceOf(m), on: m.on, filling: m.id === filling }))
		.sort((a, b) => Number(b.filling) - Number(a.filling) || Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
}

export interface NeedLine {
	label: string;
	ok: boolean;
	/** Why not, in a few words: "is off". */
	why?: string;
}

/** What a mod needs that a person can see met or not: the other mods it builds on, and its keys and sign-ins. */
export function needLines(needs: readonly string[], mods: readonly { id: string; name: string; on: boolean }[], active: ReadonlySet<string>): NeedLine[] {
	const lines: NeedLine[] = [];
	for (const raw of needs) {
		const need = parseNeed(raw);
		if (need.type === "mod") {
			const known = mods.find((m) => m.id === need.id);
			const on = active.has(need.id) || !!known?.on;
			lines.push({ label: `${known?.name ?? need.id} mod`, ok: on, why: on ? undefined : known ? "is off" : "is not here" });
		} else if (need.type === "secret") lines.push({ label: `${need.name} key`, ok: true });
		else if (need.type === "oauth") lines.push({ label: `${need.provider} sign-in`, ok: true });
	}
	return lines;
}

/** Make a mod, prefilled: `?make=` is what to make, `&name=` its name (the Mods page opens the maker on it). */
export function makeHref(base: string, text: string, name?: string): string {
	const q = new URLSearchParams({ make: text });
	if (name) q.set("name", name);
	return `${base}/mods?${q.toString()}`;
}

/** Which of Yard's project tabs a feature's mod draws: turning that mod off takes the tab away. */
export const TAB_MOD: Record<string, string> = { screens: "prototypes", sheet: "canvas", apps: "hosting" };

export interface TabRow {
	/** The tab's `?tab=` value; a mod that is off and has no tab on the row yet is `mod-off:<id>`. */
	value: string;
	label: string;
	/** The mod it comes from, or null for Yard's core tabs. */
	mod: string | null;
	/** "Core", or the mod's name and where it lives: `Stripe payouts · Org`. */
	source: string;
	/** The mod is on in this project (a core tab: always). */
	modOn: boolean;
	/** Hidden for me (kept in this browser). */
	hidden: boolean;
	/** A mod's own tab, not one of Yard's. */
	added: boolean;
}

/**
 * The project's tabs as rows of the Project tabs popover: Yard's own (Core, or the feature's mod), then each mod's
 * tab, then the mods with a `project.tab` view that are off here (their tab is gone until they are turned on again).
 */
export function tabRows(tabs: readonly { value: string; label: string }[], modTabs: readonly { value: string; key: string }[], summaries: readonly ModSummary[], hidden: ReadonlySet<string>): TabRow[] {
	const byId = new Map(summaries.map((m) => [m.id, m]));
	const rows: TabRow[] = [];
	const shown = new Set<string>();
	for (const tab of tabs) {
		const fromMod = modTabs.find((m) => m.value === tab.value);
		const mod = fromMod ? fromMod.key.slice(0, fromMod.key.indexOf("/")) : (TAB_MOD[tab.value] ?? null);
		const summary = mod ? byId.get(mod) : undefined;
		if (mod) shown.add(mod);
		const source = !mod ? "Core" : summary ? (fromMod ? `${summary.name} · ${sourceOf(summary)}` : summary.name) : mod;
		rows.push({ value: tab.value, label: tab.label, mod, source, modOn: summary?.on ?? true, hidden: hidden.has(tab.value), added: !!fromMod });
	}
	for (const m of summaries) {
		if (m.on || shown.has(m.id) || !m.surfaces.some((s) => sameSlot(s, "item.tab"))) continue;
		rows.push({ value: `mod-off:${m.id}`, label: m.name, mod: m.id, source: `${m.name} · ${sourceOf(m)}`, modOn: false, hidden: false, added: true });
	}
	return rows;
}

/** The tabs to draw: those hidden for me go, except the one open now. */
export function visibleTabs<T extends { value: string }>(tabs: readonly T[], hidden: ReadonlySet<string>, current: string): T[] {
	return hidden.size ? tabs.filter((tab) => tab.value === current || !hidden.has(tab.value)) : [...tabs];
}
