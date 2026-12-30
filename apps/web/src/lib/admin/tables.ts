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

// ── Storage ───────────────────────────────────────────────────────────

export type BucketStatus = "default" | "open" | "closed";
export type BucketFilter = "all" | BucketStatus;

export interface BucketRowLike {
	name: string;
	bucket: string | null;
	provider: string;
	isDefault: boolean;
	acceptsNew: boolean;
	workspaces: number | null;
}

/** The default bucket; else whether it takes new workspaces. */
export function bucketStatus(b: BucketRowLike): BucketStatus {
	if (b.isDefault) return "default";
	return b.acceptsNew ? "open" : "closed";
}

export const BUCKET_FILTERS: { value: BucketFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "default", label: "Default" },
	{ value: "open", label: "Takes new" },
	{ value: "closed", label: "Closed to new" },
];

export function filterBuckets<T extends BucketRowLike>(buckets: readonly T[], opts: { query: string; status: BucketFilter }): T[] {
	const q = opts.query.trim().toLowerCase();
	return buckets.filter((b) => (opts.status === "all" || bucketStatus(b) === opts.status) && (!q || b.name.toLowerCase().includes(q) || (b.bucket?.toLowerCase().includes(q) ?? false) || b.provider.toLowerCase().includes(q)));
}

/** A bucket's share of every workspace placed in a bucket, 0–1 (0 when none is placed). */
export function bucketShare(b: BucketRowLike, all: readonly BucketRowLike[]): number {
	const total = all.reduce((sum, x) => sum + (x.workspaces ?? 0), 0);
	return total ? (b.workspaces ?? 0) / total : 0;
}

// ── Email ─────────────────────────────────────────────────────────────

export type EmailStatus = "sent" | "failed" | "logged";
export type EmailFilter = "all" | EmailStatus;

export interface EmailRowLike {
	to: string;
	kind: string;
	subject: string;
	status: EmailStatus;
	error: string | null;
}

export const EMAIL_FILTERS: { value: EmailFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "sent", label: "Sent" },
	{ value: "failed", label: "Failed" },
	{ value: "logged", label: "Logged" },
];

/** The kinds of email in the list, A to Z, for the kind filter. */
export const emailKinds = (emails: readonly EmailRowLike[]): string[] => [...new Set(emails.map((e) => e.kind))].sort();

/** Status, kind ("" for any) and a search over the address, subject and error. */
export function filterEmails<T extends EmailRowLike>(emails: readonly T[], opts: { query: string; status: EmailFilter; kind: string }): T[] {
	const q = opts.query.trim().toLowerCase();
	return emails.filter(
		(e) => (opts.status === "all" || e.status === opts.status) && (!opts.kind || e.kind === opts.kind) && (!q || e.to.toLowerCase().includes(q) || e.subject.toLowerCase().includes(q) || (e.error?.toLowerCase().includes(q) ?? false)),
	);
}

// ── Audit ─────────────────────────────────────────────────────────────

export interface AuditRowLike {
	action: string;
	actor: { id: string; name: string } | null;
	targetKind: string | null;
	targetId: string | null;
	ip: string | null;
}

/** What part of Yard an action is about: the part before its first dot ("runner.update" is runner). */
export const auditArea = (action: string): string => action.split(".")[0] ?? action;

/** The areas in the log, A to Z, for the area filter. */
export const auditAreas = (events: readonly AuditRowLike[]): string[] => [...new Set(events.map((e) => auditArea(e.action)))].sort();

/** The people who acted, by name; "" stands for someone who left. */
export function auditActors(events: readonly AuditRowLike[]): { id: string; name: string }[] {
	const by = new Map<string, string>();
	for (const e of events) by.set(e.actor?.id ?? "", e.actor?.name ?? "Someone who left");
	return [...by].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Area ("" for any), actor id ("" for any, null for someone who left) and a search over action, target and address. */
export function filterAudit<T extends AuditRowLike>(events: readonly T[], opts: { query: string; area: string; actor: string | null }): T[] {
	const q = opts.query.trim().toLowerCase();
	return events.filter((e) => {
		if (opts.area && auditArea(e.action) !== opts.area) return false;
		if (opts.actor === null ? e.actor !== null : opts.actor && e.actor?.id !== opts.actor) return false;
		return !q || e.action.toLowerCase().includes(q) || (e.targetKind?.toLowerCase().includes(q) ?? false) || (e.targetId?.toLowerCase().includes(q) ?? false) || (e.ip?.includes(q) ?? false) || (e.actor?.name.toLowerCase().includes(q) ?? false);
	});
}

// ── Feedback ──────────────────────────────────────────────────────────

export type FeedbackFilter = "all" | "open" | "handled";

export interface FeedbackRowLike {
	kind: string;
	status: "new" | "seen" | "in_progress" | "done";
	body: string;
	author: { name: string; email: string } | null;
}

/** Done is handled; new, seen and in progress are open. */
export const feedbackHandled = (f: FeedbackRowLike): boolean => f.status === "done";

export const FEEDBACK_FILTERS: { value: FeedbackFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "open", label: "Open" },
	{ value: "handled", label: "Handled" },
];

export function filterFeedback<T extends FeedbackRowLike>(items: readonly T[], opts: { query: string; status: FeedbackFilter; kind: string }): T[] {
	const q = opts.query.trim().toLowerCase();
	return items.filter((f) => {
		if (opts.status !== "all" && feedbackHandled(f) !== (opts.status === "handled")) return false;
		if (opts.kind && f.kind !== opts.kind) return false;
		return !q || f.body.toLowerCase().includes(q) || (f.author?.name.toLowerCase().includes(q) ?? false) || (f.author?.email.toLowerCase().includes(q) ?? false);
	});
}

// ── System ────────────────────────────────────────────────────────────

/** Settings whose key or value has the search in it. */
export function filterSettings<T extends { key: string; value: string }>(settings: readonly T[], query: string): T[] {
	const q = query.trim().toLowerCase();
	return settings.filter((s) => !q || s.key.toLowerCase().includes(q) || s.value.toLowerCase().includes(q));
}
