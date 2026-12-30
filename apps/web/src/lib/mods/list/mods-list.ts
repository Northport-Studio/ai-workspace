/**
 * The Mods page's list, worked out from what `GET /v1/workspaces/{ws}/mods` returns: the kind chips (Navigation,
 * Pages, Blocks…) from the slots each mod's views declare, the tags on a row, the level a mod is decided at (the
 * workspace, or the person over it) and so which one switch a row shows, and the Built into Yard / Added sections.
 * No runes: `mods-list.svelte.ts` keeps the state, this only reads it.
 */
import type { ModSummary } from "@yard/shared/contract";
import { isIconName, type IconName } from "@yard/shared/ui/icons.ts";

/**
 * The kind chips, in the order the Mods page shows them. A kind lists the surfaces (`ModSummary.surfaces`: view slots,
 * `agent.tools`, `agent.rules`) that count for it; a kind no mod declares yet (header actions, menus, layouts,
 * commands, listeners have no slot of their own today) has no chip until one does.
 */
export const MOD_KINDS: readonly { id: string; label: string; surfaces: readonly string[] }[] = [
	{ id: "navigation", label: "Navigation", surfaces: ["sidebar.section", "rail.app"] },
	{ id: "header-actions", label: "Header actions", surfaces: ["topbar.action", "statusbar.item"] },
	{ id: "menus", label: "Menus", surfaces: [] },
	{ id: "pages", label: "Pages", surfaces: ["files.view", "everything.view", "settings.section"] },
	{ id: "project-tabs", label: "Item tabs", surfaces: ["item.tab", "project.tab"] },
	{ id: "panes", label: "Panes", surfaces: ["panel.tab", "pane.tab"] },
	{ id: "layouts", label: "Layouts", surfaces: [] },
	{ id: "components", label: "Components", surfaces: ["home.card", "item.overview.card", "project.overview.card", "entity.hover"] },
	{ id: "chat-cards", label: "Chat cards", surfaces: ["chat.card"] },
	{ id: "blocks", label: "Blocks", surfaces: ["doc.block", "canvas.block"] },
	{ id: "commands", label: "Commands", surfaces: [] },
	{ id: "listeners", label: "Listeners", surfaces: [] },
	{ id: "agents", label: "Agents", surfaces: ["agent.tools", "agent.rules"] },
];

/** A surface's tag on a row, and the line under "Where it shows up". */
const SURFACES: Record<string, { tag: string; where: string }> = {
	"sidebar.section": { tag: "navigation", where: "A section in the sidebar" },
	"rail.app": { tag: "app", where: "An app on the rail" },
	"topbar.action": { tag: "action", where: "A button in the top bar" },
	"statusbar.item": { tag: "status", where: "An item in the status bar" },
	"files.view": { tag: "page", where: "A view in Files" },
	"everything.view": { tag: "page", where: "A view in Files" },
	"panel.tab": { tag: "pane", where: "A tab of the right panel" },
	"settings.section": { tag: "settings", where: "A section in Settings" },
	"item.tab": { tag: "item tab", where: "A tab on every item" },
	"project.tab": { tag: "item tab", where: "A tab on every item" },
	"pane.tab": { tag: "pane", where: "A pane beside the chat" },
	"home.card": { tag: "component", where: "A card on Home" },
	"item.overview.card": { tag: "component", where: "A card on an item's overview" },
	"project.overview.card": { tag: "component", where: "A card on an item's overview" },
	"entity.hover": { tag: "component", where: "The card shown on hovering a thing" },
	"chat.card": { tag: "chat card", where: "A card in chats" },
	"doc.block": { tag: "doc block", where: "A block in docs" },
	"canvas.block": { tag: "block", where: "A block on the canvas" },
	"agent.tools": { tag: "agent tool", where: "Actions agents can call" },
	"agent.rules": { tag: "agent rules", where: "Rules every agent is given" },
};

export function surfaceTag(surface: string): string {
	return SURFACES[surface]?.tag ?? surface;
}

/** "Where it shows up": one line per surface, in the order the mod lists them. */
export function whereItShows(mod: Pick<ModSummary, "surfaces">): { tag: string; where: string }[] {
	return mod.surfaces.map((s) => SURFACES[s] ?? { tag: s, where: s });
}

/** A row's tags: the first `max` distinct ones, and how many more. */
export function rowTags(mod: Pick<ModSummary, "surfaces">, max = 2): { tags: string[]; more: number } {
	const all = [...new Set(mod.surfaces.map(surfaceTag))];
	return { tags: all.slice(0, max), more: Math.max(0, all.length - max) };
}

export function kindOf(id: string) {
	return MOD_KINDS.find((k) => k.id === id);
}

export function hasKind(mod: Pick<ModSummary, "surfaces">, kind: string): boolean {
	const surfaces = kindOf(kind)?.surfaces ?? [];
	return mod.surfaces.some((s) => surfaces.includes(s));
}

/** The chips: All with every mod, then each kind some mod declares, with its count. */
/** The kind chips over the list. A folded mod (O35) is part of Yard now and counts in none of them. */
export function kindChips(all: Pick<ModSummary, "surfaces" | "foldedInto">[]): { id: string; label: string; count: number }[] {
	const mods = all.filter((m) => !m.foldedInto);
	const kinds = MOD_KINDS.map((k) => ({ id: k.id, label: k.label, count: mods.filter((m) => hasKind(m, k.id)).length })).filter((k) => k.count > 0);
	return [{ id: "all", label: "All", count: mods.length }, ...kinds];
}

/**
 * Where a mod's on/off is decided for the caller: `user` when they switched it for themselves (or it is their own
 * mod), else `workspace` (the workspace's choice, or By Yard's default: on).
 */
export type ModLevel = "workspace" | "user";

export function modLevel(mod: Pick<ModSummary, "installs" | "home">): ModLevel {
	return mod.home === "user" || mod.installs.some((i) => i.scope === "user") ? "user" : "workspace";
}

/** Whether it is on for everyone in the workspace (its install there, or the default when there is none). */
export function onForWorkspace(mod: Pick<ModSummary, "installs" | "on">): boolean {
	const ws = mod.installs.find((i) => i.scope === "workspace");
	if (ws) return ws.enabled;
	const org = mod.installs.find((i) => i.scope === "org");
	if (org) return org.enabled;
	return mod.installs.some((i) => i.scope === "user") ? true : mod.on;
}

/**
 * The one switch on a row: the level the mod is decided at, and the person's own when they cannot change the
 * workspace's (members switch a mod off for themselves).
 */
export function rowSwitch(mod: Pick<ModSummary, "installs" | "home" | "on">, canEdit: boolean): { scope: ModLevel; checked: boolean } {
	const level = modLevel(mod);
	if (level === "user" || !canEdit) return { scope: "user", checked: mod.on };
	return { scope: "workspace", checked: onForWorkspace(mod) };
}

/** The pill beside the switch: whom the switch is for. */
export function levelPill(mod: Pick<ModSummary, "installs" | "home">): "Me" | "Org" | "Workspace" {
	if (modLevel(mod) === "user") return "Me";
	return mod.home === "org" || mod.installs.some((i) => i.scope === "org") ? "Org" : "Workspace";
}

/** The header's switch: every mod, the ones everyone shares, the person's own choices. */
export type ModScope = "all" | "shared" | "me";

export interface ListFilter {
	scope: ModScope;
	kind: string;
	/** Show what's off: only the mods that are off. */
	offOnly: boolean;
}

export function filterMods<M extends Pick<ModSummary, "installs" | "home" | "on" | "surfaces"> & { foldedInto?: string | null }>(mods: M[], filter: ListFilter): M[] {
	return mods.filter(
		(m) =>
			(filter.scope === "all" || (filter.scope === "me") === (modLevel(m) === "user")) &&
			(filter.kind === "all" || hasKind(m, filter.kind)) &&
			(!filter.offOnly || (!m.on && !m.foldedInto)),
	);
}

/**
 * Built into Yard (By Yard's own mods), Added (everything else: copies, GitHub, the workspace's, yours), and Part of
 * Yard now: the mods that folded into a core app (plan O35), shown with where they went and no switch.
 */
export function splitSections<M extends Pick<ModSummary, "source"> & { foldedInto?: string | null }>(mods: M[]): { builtIn: M[]; added: M[]; folded: M[] } {
	const live = mods.filter((m) => !m.foldedInto);
	return { builtIn: live.filter((m) => m.source === "byyard"), added: live.filter((m) => m.source !== "byyard"), folded: mods.filter((m) => m.foldedInto) };
}

/** The core app a folded mod went to, by its id (`@yard/shared/mod` FOLD_TARGETS), as the shell names it. */
const FOLD_LABELS: Readonly<Record<string, string>> = { items: "Items", automations: "Automations", docs: "Docs", prototypes: "Prototypes", apps: "Apps", runs: "Runs", files: "Files" };

/** Where a folded mod lives now: the app's name and its page under `pageBase` (`/[org]/[KEY]` or `/[org]/all`). */
export function foldedPlace(pageBase: string, into: string): { label: string; href: string } {
	return { label: FOLD_LABELS[into] ?? into.charAt(0).toUpperCase() + into.slice(1), href: `${pageBase}/${into}` };
}

/** How many built-in rows show before "+ N more built in". */
export const BUILT_IN_SHOWN = 8;

/** On and off over the mods that are still mods: a folded one is neither (its feature is a core app's now). */
export function onOffCounts(mods: (Pick<ModSummary, "on"> & { foldedInto?: string | null })[]): { on: number; off: number } {
	const live = mods.filter((m) => !m.foldedInto);
	const on = live.filter((m) => m.on).length;
	return { on, off: live.length - on };
}

export function modIcon(mod: Pick<ModSummary, "icon">): IconName {
	return isIconName(mod.icon) ? mod.icon : "puzzle";
}

/** The line after a row's name. */
export function rowSummary(mod: Pick<ModSummary, "description" | "by" | "home" | "origin">, projectName?: string | null): string {
	const parts: string[] = [];
	if (mod.home === "project" && projectName) parts.push(`from the ${projectName} project`);
	else if (mod.origin) parts.push(`from ${mod.origin.repo}`);
	if (mod.description) parts.push(mod.description);
	else if (mod.by && !parts.length) parts.push(`by ${mod.by}`);
	return parts.join(" · ");
}

/** The mod's page; a project's mod is read through that project. */
export function modHref(base: string, mod: Pick<ModSummary, "id" | "home" | "projectId">): string {
	return `${base}/mods/${mod.id}${mod.home === "project" && mod.projectId ? `?project=${mod.projectId}` : ""}`;
}
