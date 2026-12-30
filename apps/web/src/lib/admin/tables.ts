/**
 * The admin tables' filters (Organizations, People, Computers): what a row's status is, how many rows each status
 * chip counts, and which rows a search and a status leave. Pure, so the pages only draw.
 */

export type OrgSort = "active" | "growing" | "dropping" | "newest";

export interface OrgRow {
	name: string;
	slug: string;
	turns: number;
	previousTurns: number;
	costUsd: number;
	createdAt: string;
}

/** The organisations a search leaves (name or slug), in the chosen order; ties by name. */
export function listOrgs<T extends OrgRow>(orgs: readonly T[], query: string, sort: OrgSort): T[] {
	const q = query.trim().toLowerCase();
	const delta = (o: T) => o.turns - o.previousTurns;
	const by: Record<OrgSort, (a: T, b: T) => number> = {
		active: (a, b) => b.turns - a.turns || b.costUsd - a.costUsd,
		growing: (a, b) => delta(b) - delta(a),
		dropping: (a, b) => delta(a) - delta(b),
		newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
	};
	return orgs.filter((o) => !q || o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q)).sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
}

export type UserStatus = "active" | "admin" | "waiting" | "disabled";
export type UserFilter = "all" | UserStatus;

export interface UserRow {
	isAdmin: boolean;
	isOwner: boolean;
	disabled: boolean;
	approved: boolean;
}

/** Disabled wins over waiting, waiting over admin. */
export function userStatus(u: UserRow): UserStatus {
	if (u.disabled) return "disabled";
	if (!u.approved) return "waiting";
	if (u.isAdmin || u.isOwner) return "admin";
	return "active";
}

export const USER_FILTERS: { value: UserFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "active", label: "Active" },
	{ value: "admin", label: "Admins" },
	{ value: "waiting", label: "Waiting" },
	{ value: "disabled", label: "Disabled" },
];

export function filterUsers<T extends UserRow>(users: readonly T[], filter: UserFilter): T[] {
	return filter === "all" ? [...users] : users.filter((u) => userStatus(u) === filter);
}

/** How many rows each chip of a filter bar would leave. */
export function counts<V extends string, T>(rows: readonly T[], values: readonly V[], status: (row: T) => V | "all"): Record<V, number> {
	const out = Object.fromEntries(values.map((v) => [v, 0])) as Record<V, number>;
	for (const row of rows) {
		const s = status(row);
		for (const v of values) if (v === "all" || v === s) out[v]++;
	}
	return out;
}

export type RunnerStatus = "online" | "offline" | "attention";
export type RunnerFilter = "all" | RunnerStatus;
export type RunnerKindFilter = "any" | "official" | "org" | "personal";

export interface RunnerRowLike {
	name: string;
	kind: "official" | "official-pro" | "org" | "personal";
	online: boolean;
	org?: { name: string } | null;
	updatePending?: boolean;
	device?: { change?: unknown } | null;
	capabilities?: { hostname?: string; dataDirProblem?: string | null } | null;
}

/** Needs a decision (another machine wants its token) or has a broken data folder: attention, online or not. */
export function runnerStatus(r: RunnerRowLike): RunnerStatus {
	if (r.device?.change || r.capabilities?.dataDirProblem) return "attention";
	return r.online ? "online" : "offline";
}

export const RUNNER_FILTERS: { value: RunnerFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "online", label: "Online" },
	{ value: "offline", label: "Offline" },
	{ value: "attention", label: "Needs a look" },
];

export const RUNNER_KINDS: { value: RunnerKindFilter; label: string }[] = [
	{ value: "any", label: "Any" },
	{ value: "official", label: "Official" },
	{ value: "org", label: "Organization" },
	{ value: "personal", label: "Personal" },
];

export function filterRunners<T extends RunnerRowLike>(runners: readonly T[], opts: { query: string; status: RunnerFilter; kind: RunnerKindFilter }): T[] {
	const q = opts.query.trim().toLowerCase();
	return runners.filter((r) => {
		if (opts.status !== "all" && runnerStatus(r) !== opts.status) return false;
		if (opts.kind !== "any" && (opts.kind === "official" ? !r.kind.startsWith("official") : r.kind !== opts.kind)) return false;
		return !q || r.name.toLowerCase().includes(q) || (r.org?.name.toLowerCase().includes(q) ?? false) || (r.capabilities?.hostname?.toLowerCase().includes(q) ?? false);
	});
}

/** "Showing 1–25 of 40", "3 people" when it all fits. */
export function showingText(shown: number, total: number, noun: [string, string]): string {
	if (shown >= total) return `${total} ${total === 1 ? noun[0] : noun[1]}`;
	return `Showing 1–${shown} of ${total}`;
}
