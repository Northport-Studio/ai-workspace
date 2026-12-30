/**
 * The Pinned page (W25), pure: the person's org pins in groups (the org's own, then each project's), what a pin reads
 * and where it goes (`orgPinRow`), the new order after a row moves in its group, and what a drop pins (a Yard link or
 * an object's key, `item:NP-12`).
 */
import type { Pin } from "@yard/shared/contract";
import type { IconName, PinnedRow } from "@yard/shared/ui";
import { orgPinRow } from "#lib/shell/places.ts";

export interface PinProject {
	id: string;
	key: string;
	name: string;
}

export interface PinGroup {
	/** `org`, or the project's id. */
	id: string;
	label: string;
	rows: PinnedRow[];
}

const ICON: Record<string, IconName> = {
	item: "circle-dot",
	doc: "file-text",
	file: "file",
	run: "play",
	automation: "zap",
	app: "app-window",
	canvas: "pen-tool",
	prototype: "layout-template",
	photo: "image",
	channel: "hash",
	view: "list",
};

/** The pins in groups, each in its saved order: the org's first, then the projects' in the scope's order. */
export function pinGroups(pins: readonly Pin[], org: string, projects: readonly PinProject[]): PinGroup[] {
	const sorted = pins.toSorted((a, b) => a.position - b.position);
	const rowOf = (pin: Pin, scope: string | null): PinnedRow => {
		const row = orgPinRow(pin, org, scope);
		return { id: row.id, label: row.label, href: row.href, icon: ICON[row.kind] ?? "pin" };
	};
	const known = new Set(projects.map((p) => p.id));
	const groups: PinGroup[] = [{ id: "org", label: "Org", rows: sorted.filter((p) => !p.projectId || !known.has(p.projectId)).map((p) => rowOf(p, null)) }];
	for (const project of projects) {
		const rows = sorted.filter((p) => p.projectId === project.id).map((p) => rowOf(p, project.key));
		if (rows.length) groups.push({ id: project.id, label: project.name, rows });
	}
	return groups;
}

/**
 * Every pin's id in its new order after `id` moved before the `to`th row of its own group (`group`: the group's ids,
 * as shown); pins of other groups keep their places.
 */
export function movedOrder(all: readonly string[], group: readonly string[], id: string, to: number): string[] {
	const from = group.indexOf(id);
	if (from < 0) return [...all];
	const next = [...group];
	next.splice(from, 1);
	next.splice(to > from ? to - 1 : to, 0, id);
	const slots = all.map((x) => group.includes(x));
	let k = 0;
	return all.map((x, i) => (slots[i] ? next[k++]! : x));
}

const PLACE_KIND: Record<string, string> = { docs: "doc", files: "file", runs: "run", automations: "automation", apps: "app", canvas: "canvas", prototypes: "prototype", photos: "photo" };

/**
 * What a drop pins: an object's key as it is (`item:NP-12`), or a Yard link of this org (`/northport/NP/items/NP-12`,
 * `/northport/NP/docs/onboarding`), with the project it is in by its key. Null when it is neither.
 */
export function pinOfDrop(text: string, org: string, origin: string | null = null): { entityKey: string; projectKey: string | null } | null {
	const value = text.split(/\r?\n/).find((l) => l.trim() && !l.startsWith("#"))?.trim() ?? "";
	if (/^[a-z_]+:[^\s/][^\s]{0,399}$/.test(value) && !/^https?:/.test(value)) return { entityKey: value, projectKey: null };
	let path: string;
	try {
		const url = new URL(value, origin ?? "http://yard.local");
		if (origin && url.origin !== new URL(origin).origin) return null;
		path = url.pathname;
	} catch {
		return null;
	}
	const [at, scope, place, ...rest] = path.split("/").filter(Boolean);
	if (at !== org || !scope || !place || !rest.length) return null;
	const projectKey = scope === "all" ? null : scope;
	if (place === "items" && /^[A-Z][A-Z0-9]{1,5}-\d+$/.test(rest[0]!)) return { entityKey: `item:${rest[0]}`, projectKey: rest[0]!.split("-")[0]! };
	const kind = PLACE_KIND[place];
	return kind ? { entityKey: `${kind}:${rest.join("/")}`, projectKey } : null;
}
