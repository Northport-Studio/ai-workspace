/**
 * The workspace's navigation rows that mods add (`mod.json`'s `nav`): the sidebar's places and More's rows, ⌘K's
 * "Go to", the phone's bar. Only the mods on here have rows, so a mod that is off takes its rows with it, and a copy of
 * one (or an imported one) brings the same rows under its own id. What a row says beside it (`NavBadge`) comes from the
 * mod: a count of its own entities (`badge` in `mod.json`), or Yard's code in its folder (`lib/Nav.svelte`).
 * Pure: the sidebar, the palette and the phone's bar read it, and the tests call it directly.
 */
import type { ActiveMod, ModNavRow } from "@yard/shared/contract";
import { isIconName, type IconName } from "@yard/shared/ui/icons.ts";
import { moduleRefs, type ViewNode } from "@yard/shared/view";

/** What a row says beside it: a count, or a few words in a tone ("2 failing"). */
export interface NavBadge {
	count?: number;
	note?: string;
	tone?: "ok" | "warn" | "danger" | "info" | "neutral";
}

/** A mod's row, ready to draw. */
export interface NavRow {
	/** `<mod>/<row>`: unique in the workspace, the key of its badge. */
	key: string;
	mod: string;
	/** Its id in `mod.json`, or its key when another mod's row on here has that id already (a copy beside its original). */
	id: string;
	label: string;
	icon: IconName;
	href: string;
	/** Where it shows: the person's choice (`placeRows`), else its mod's. */
	where: ModNavRow["where"];
	/** Where its `mod.json` puts it. */
	defaultWhere: ModNavRow["where"];
	group: number;
	order: number;
	phone: boolean;
	keywords: string[];
	/** The person is at its page, or under it. */
	current: boolean;
	badge?: NavBadge;
	/** The view (`<mod>/<id>`, slot `nav.hover`) shown in a card while the row is hovered. */
	hover?: string;
}

/** The registry key of a mod's view at `path` in its folder: `views/hover.json` of `notes` is `notes/hover`. */
export const viewKey = (mod: string, path: string): string => `${mod}/${path.replace(/^views\//, "").replace(/\.(ya?ml|json)$/, "")}`;

export const navKey = (mod: string, row: string): string => `${mod}/${row}`;

const iconOf = (name: string | null | undefined): IconName | null => (isIconName(name) ? name : null);

/** The person is at `page` (an address under the workspace, its query left aside), or under it. */
export function atPage(page: string, path: string | null): boolean {
	if (!path) return false;
	const own = page.split("?")[0]!.replace(/(.)\/$/, "$1");
	return path === own || path.startsWith(`${own}/`);
}

/**
 * The rows of the mods on here, in order (`order`, then label). `path` is the address under the workspace the
 * person is at (`/calendar`), `badges` what the mods said by key.
 */
export function navRows(mods: readonly ActiveMod[], base: string, path: string | null, badges: Readonly<Record<string, NavBadge>> = {}): NavRow[] {
	const rows: NavRow[] = [];
	const taken = new Set<string>();
	for (const mod of mods) {
		for (const row of mod.nav ?? []) {
			const key = navKey(mod.id, row.id);
			const id = taken.has(row.id) ? key : row.id;
			taken.add(id);
			rows.push({
				key,
				mod: mod.id,
				id,
				label: row.label,
				icon: iconOf(row.icon) ?? iconOf(mod.icon) ?? "puzzle",
				href: `${base}${row.page}`,
				where: row.where,
				defaultWhere: row.where,
				group: row.group,
				order: row.order,
				phone: row.phone,
				keywords: row.keywords,
				current: atPage(row.page, path),
				badge: badges[key],
				...(row.hover ? { hover: viewKey(mod.id, row.hover) } : {}),
			});
		}
	}
	return rows.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

/**
 * The badges of the rows whose `mod.json` asks for one (`badge`), from the sidebar's counts (`/counts`, keyed by the
 * mod's id: Studio's is new Worth showing and videos to review). A row the counts know nothing of says nothing.
 */
export function countBadges(mods: readonly ActiveMod[], count: (app: string) => number): Record<string, NavBadge> {
	const out: Record<string, NavBadge> = {};
	for (const mod of mods) {
		for (const row of mod.nav ?? []) {
			if (!row.badge) continue;
			const n = count(mod.id);
			if (n > 0) out[navKey(mod.id, row.id)] = { count: n, ...(row.badge.tone ? { tone: row.badge.tone } : {}) };
		}
	}
	return out;
}

/** Where the person moved mods' rows (`sidebar.placement` in their preferences), by key. */
export type NavPlacement = Readonly<Record<string, ModNavRow["where"]>>;

/** The rows, each where the person put it: a row they did not move stays where its mod put it. */
export function placeRows(rows: readonly NavRow[], placement: NavPlacement | undefined): NavRow[] {
	return rows.map((row) => {
		const where = placement?.[row.key];
		return where && where !== row.where ? { ...row, where } : row;
	});
}

/**
 * The placement after the person moves the row `key` to `where`: back where its mod put it drops the entry, so a mod
 * that later changes its default is followed again.
 */
export function withPlacement(placement: NavPlacement | undefined, row: Pick<NavRow, "key" | "defaultWhere">, where: ModNavRow["where"]): Record<string, ModNavRow["where"]> {
	const next = { ...placement };
	if (where === row.defaultWhere) delete next[row.key];
	else next[row.key] = where;
	return next;
}

/** A badge as a row of More says it at its right: the count, else the note. */
export const badgeText = (badge: NavBadge | undefined): string | undefined => (badge?.count ? String(badge.count) : badge?.note || undefined);

/** The modules (`yard:<folder>`) a mod's views draw: the folders whose `lib/Nav.svelte` speaks for its rows. */
export function modulesUsed(mod: ActiveMod): string[] {
	const out = new Set<string>();
	for (const { view } of mod.views) {
		const body = (view as { body?: unknown } | null)?.body;
		if (Array.isArray(body)) for (const src of moduleRefs(body as ViewNode[])) out.add(src);
	}
	return [...out];
}
