/**
 * The Inbox's pure parts (plan W, W31–W33): which API query a sidebar view and the filters make, the day groups of
 * the list, a row's badge and source, the snooze choices, the keyboard map and stepping through the list.
 */
import type { InboxOffer, InboxQuery, InboxStatus, InboxThread } from "@yard/shared/contract";
import type { BadgeTone, IconName, InboxRowRun } from "@yard/shared/ui";

export type InboxSource = InboxThread["source"];

/** A sidebar view: the API's view and the filter tokens it adds. */
export interface InboxView {
	id: string;
	label: string;
	icon: IconName;
	view: NonNullable<InboxQuery["view"]>;
	q?: string;
}

/** First to last, as the sidebar (places.ts) lists them; `""` is All inbox. */
export const INBOX_VIEWS: readonly InboxView[] = [
	{ id: "", label: "All inbox", icon: "inbox", view: "inbox" },
	{ id: "mentions", label: "Mentions", icon: "at-sign", view: "inbox", q: "source:mention,comment" },
	{ id: "reviews", label: "Review requests", icon: "git-pull-request", view: "inbox", q: "source:review" },
	{ id: "agents", label: "Agent messages", icon: "bot", view: "inbox", q: "source:agent,proposal,conflict" },
	{ id: "mail", label: "Client mail", icon: "mail", view: "inbox", q: "source:mail" },
	{ id: "ci", label: "Tests and CI", icon: "flask-conical", view: "inbox", q: "source:ci" },
	{ id: "automations", label: "Automations", icon: "workflow", view: "inbox", q: "source:automation" },
	{ id: "assigned", label: "Assigned to me", icon: "user", view: "all", q: "owner:me" },
	{ id: "snoozed", label: "Snoozed", icon: "alarm-clock", view: "snoozed" },
	{ id: "sent", label: "Sent", icon: "send", view: "sent" },
	{ id: "archive", label: "Archive", icon: "archive", view: "archived" },
];

export const viewById = (id: string | null | undefined): InboxView => INBOX_VIEWS.find((v) => v.id === (id ?? "")) ?? INBOX_VIEWS[0]!;

/** The head's segmented filter. */
export type InboxShow = "all" | "unread" | "agents" | "mentions";
export const SHOW_ITEMS: { value: InboxShow; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "unread", label: "Unread" },
	{ value: "agents", label: "Agents" },
	{ value: "mentions", label: "Mentions" },
];

/** The list's order (the toolbar's sort menu); the API sends newest first. */
export type InboxSort = "newest" | "oldest" | "unread";
export const SORT_ITEMS: { value: InboxSort; label: string }[] = [
	{ value: "newest", label: "Newest first" },
	{ value: "oldest", label: "Oldest first" },
	{ value: "unread", label: "Unread first" },
];

export function sortThreads<T extends Pick<InboxThread, "lastActivityAt" | "entry">>(threads: readonly T[], sort: InboxSort): T[] {
	if (sort === "newest") return [...threads];
	const time = (t: T) => new Date(t.lastActivityAt).getTime();
	if (sort === "oldest") return [...threads].sort((a, b) => time(a) - time(b));
	return [...threads].sort((a, b) => Number(unread(b)) - Number(unread(a)) || time(b) - time(a));
}

export interface InboxFilters {
	view: string;
	show: InboxShow;
	project: string | null;
	folder: string | null;
	search: string;
}

/** The API query for a view and the filters. */
export function inboxQuery(f: InboxFilters): { view: NonNullable<InboxQuery["view"]>; q?: string; folder?: string } {
	const v = viewById(f.view);
	const own = !v.q?.startsWith("source:");
	const show = f.show === "agents" && own ? "source:agent,proposal,conflict" : f.show === "mentions" && own ? "source:mention,comment" : null;
	const tokens = [v.q, show, f.project ? `project:${f.project}` : null, f.search.trim() || null].filter(Boolean);
	const view = f.show === "unread" && v.view === "inbox" ? "unread" : v.view;
	return { view, ...(tokens.length ? { q: tokens.join(" ") } : {}), ...(f.folder ? { folder: f.folder } : {}) };
}

/** Where a thread comes from, as the reading pane names it. */
export const SOURCE_LABEL: Record<InboxSource, string> = {
	agent: "Agent",
	mention: "Mention",
	comment: "Comment",
	review: "Review request",
	ci: "Tests and CI",
	automation: "Automation",
	mail: "Client mail",
	proposal: "Agent proposal",
	conflict: "Conflict",
	follow: "Following",
	system: "Yard",
};

export const SOURCE_ICON: Record<InboxSource, IconName> = {
	agent: "bot",
	mention: "at-sign",
	comment: "message-square",
	review: "git-pull-request",
	ci: "flask-conical",
	automation: "workflow",
	mail: "mail",
	proposal: "bot",
	conflict: "git-merge",
	follow: "eye",
	system: "info",
};

export const STATUS_ITEMS: { value: InboxStatus; label: string; icon: IconName }[] = [
	{ value: "new", label: "New", icon: "circle" },
	{ value: "waiting_us", label: "Waiting on us", icon: "circle-dot" },
	{ value: "waiting_client", label: "Waiting on client", icon: "clock" },
	{ value: "done", label: "Done", icon: "circle-check" },
];
export const statusLabel = (s: InboxStatus): string => STATUS_ITEMS.find((i) => i.value === s)?.label ?? s;

export interface RowBadge {
	label: string;
	tone: BadgeTone;
	icon?: IconName;
}

/** The offers not yet taken. */
export const openOffers = (t: Pick<InboxThread, "offers">): InboxOffer[] => t.offers.filter((o) => !o.doneAt);

/** The row's badge: what it wants of the person, most pressing first; none when it only informs. */
export function badgeOf(t: Pick<InboxThread, "source" | "status" | "offers" | "settledAt"> & { labels?: readonly string[] }): RowBadge | null {
	if (t.settledAt || t.status === "done") return null;
	if (t.labels?.some((l) => l === "moved" || l === "failover")) return { label: "Moved", tone: "warning", icon: "arrow-right-left" };
	const open = openOffers(t);
	if (open.some((o) => o.kind === "approve_diff" || o.kind === "confirm_proposal")) return { label: "Needs you", tone: "warning", icon: "hand" };
	if (open.some((o) => o.kind === "answer")) return { label: "Question", tone: "warning", icon: "circle-help" };
	if (t.source === "ci" && open.some((o) => o.kind === "retry")) return { label: "Failed", tone: "danger", icon: "circle-x" };
	if (t.source === "review") return { label: "Review", tone: "info", icon: "git-pull-request" };
	if (t.status === "waiting_us" && t.source === "mail") return { label: "Waiting on us", tone: "accent" };
	return null;
}

/** An agent account the org has (`/v1/agent-accounts`). */
export interface InboxAgent {
	accountId: string;
	provider: string;
	label: string;
}

const PROVIDER_NAME: Record<string, string> = { claude: "Claude", codex: "Codex", gemini: "Gemini", cursor: "Cursor" };
export const agentName = (provider: string): string => PROVIDER_NAME[provider] ?? provider.charAt(0).toUpperCase() + provider.slice(1);

/**
 * The agent a thread speaks for: an `agent:<provider>` label, else a provider the org has named in the subject, else
 * the org's first agent. The thread does not carry its agent, so this is a best guess; null for people's threads.
 */
export function agentOf(t: Pick<InboxThread, "source" | "subject" | "labels">, agents: readonly Pick<InboxAgent, "provider">[]): string | null {
	if (t.source !== "agent" && t.source !== "proposal" && t.source !== "conflict") return null;
	const label = t.labels.find((l) => l.startsWith("agent:"));
	if (label) return label.slice(6);
	const text = t.subject.toLowerCase();
	return agents.find((a) => text.includes(a.provider.toLowerCase()))?.provider ?? agents[0]?.provider ?? "claude";
}

/** Who a row is from: the mail's sender, the agent, or the source. */
export function fromOf(t: Pick<InboxThread, "source" | "sourceRef">, sender?: string | null, agent?: string | null): string {
	if (sender) return sender;
	if (agent) return agentName(agent);
	if (t.source === "agent" || t.source === "proposal") return "Claude";
	return SOURCE_LABEL[t.source];
}

/** The row's "via": the channel a mention came from, else what kind of source it is. */
export function viaOf(t: Pick<InboxThread, "source" | "sourceRef">): string | null {
	const channel = t.sourceRef?.match(/#([\w-]+)/)?.[1];
	if (channel) return `in #${channel}`;
	if (t.source === "review") return "review request";
	if (t.source === "ci") return "tests and CI";
	if (t.source === "automation") return "automation";
	if (t.source === "mention") return "mentioned you";
	return null;
}

export const unread = (t: Pick<InboxThread, "entry">): boolean => !!t.entry && !t.entry.readAt;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Yesterday", the weekday this week, else the date. */
export function dayLabel(iso: string, now = new Date()): string {
	const d = new Date(iso);
	const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
	if (days <= 0) return "Today";
	if (days === 1) return "Yesterday";
	if (days < 7) return d.toLocaleDateString("en", { weekday: "long" });
	return d.toLocaleDateString("en", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

export interface DayGroup<T> {
	label: string;
	threads: T[];
}

/** The list in day groups, newest first (the API sends it newest first). */
export function dayGroups<T extends Pick<InboxThread, "lastActivityAt">>(threads: readonly T[], now = new Date()): DayGroup<T>[] {
	const out: DayGroup<T>[] = [];
	for (const t of threads) {
		const label = dayLabel(t.lastActivityAt, now);
		const last = out.at(-1);
		if (last?.label === label) last.threads.push(t);
		else out.push({ label, threads: [t] });
	}
	return out;
}

/** The row's time: "10:42" today, "Mon" this week, "3 Feb" before. */
export function rowTime(iso: string, now = new Date()): string {
	const d = new Date(iso);
	const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
	if (days <= 0) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
	if (days < 7) return d.toLocaleDateString("en", { weekday: "short" });
	return d.toLocaleDateString("en", { day: "numeric", month: "short" });
}

export interface SnoozeChoice {
	id: string;
	label: string;
	hint?: string;
	until?: string;
	condition?: { kind: "item_done"; itemId: string } | { kind: "run_passed"; itemId?: string; runId?: string };
}

const at = (base: Date, days: number, hour: number) => {
	const d = new Date(base);
	d.setDate(d.getDate() + days);
	d.setHours(hour, 0, 0, 0);
	return d;
};

/** The snooze menu: later today (three hours, or 18:00), tomorrow 08:00, next Monday 08:00, and the item's own. */
export function snoozeChoices(now: Date, aboutItemId: string | null): SnoozeChoice[] {
	const later = new Date(now.getTime() + 3 * 3_600_000);
	const monday = at(now, ((8 - now.getDay()) % 7) || 7, 8);
	const out: SnoozeChoice[] = [];
	if (later.getDate() === now.getDate()) out.push({ id: "later", label: "Later today", hint: rowTime(later.toISOString(), now), until: later.toISOString() });
	out.push({ id: "tomorrow", label: "Tomorrow", hint: "08:00", until: at(now, 1, 8).toISOString() });
	out.push({ id: "week", label: "Next week", hint: "Mon 08:00", until: monday.toISOString() });
	if (aboutItemId) {
		out.push({ id: "item", label: "Until the item is done", condition: { kind: "item_done", itemId: aboutItemId } });
		out.push({ id: "tests", label: "Until tests pass", condition: { kind: "run_passed", itemId: aboutItemId } });
	}
	return out;
}

/** The list's keys (plan W31): one letter each, none while typing. */
export type InboxKey = "next" | "prev" | "archive" | "read" | "unread" | "reply" | "replyAll" | "snooze" | "select" | "link" | "open" | "new" | "done";
const KEYS: Record<string, InboxKey> = { j: "next", k: "prev", e: "archive", r: "reply", R: "replyAll", u: "unread", "#": "archive", s: "snooze", x: "select", l: "link", o: "open", Enter: "open", c: "new", d: "done", m: "read" };

export function inboxKey(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">): InboxKey | null {
	if (event.metaKey || event.ctrlKey || event.altKey) return null;
	return KEYS[event.key] ?? null;
}

/** The item a thread is about, as an entity key (`item:SHED-41`), or null. */
export function aboutItemOf(t: Pick<InboxThread, "links" | "aboutItemId">): string | null {
	return t.links.find((l) => l.startsWith("item:")) ?? (t.aboutItemId ? `item:${t.aboutItemId}` : null);
}

/** The thread `by` from `current` (the first when none is open); null past either end. */
export function stepThread<T extends { id: string }>(list: readonly T[], current: string | null, by: 1 | -1): T | null {
	if (!list.length) return null;
	const at = current ? list.findIndex((t) => t.id === current) : -1;
	if (at < 0) return list[0]!;
	return list[at + by] ?? null;
}

/** "2 of 31". */
export function positionText(list: readonly { id: string }[], current: string | null): string {
	const at = current ? list.findIndex((t) => t.id === current) : -1;
	return at < 0 ? `${list.length}` : `${at + 1} of ${list.length}`;
}

/**
 * The row's run (wave 18): the latest run of the item the thread is about, its machine and diff, and while it runs
 * its step and progress. Its chip opens the run's page under the thread's project, or all projects. A `run:` link the
 * row shows already as a chip is left out of `chips` by the caller (`runLinks`).
 */
export function rowRun(t: Pick<InboxThread, "run">, org: string, projectKey: string | null): InboxRowRun | null {
	const r = t.run;
	if (!r) return null;
	const live = r.status === "running" || r.status === "queued";
	return { number: r.number, machine: r.machine, href: `/${org}/${projectKey ?? "all"}/runs/${r.id}`, additions: r.additions, deletions: r.deletions, files: r.files ?? 0, step: live ? r.step : null, progress: live ? r.progress : null };
}

/** The thread's links as chips, without the run the row draws on its own. */
export function linkChips(t: Pick<InboxThread, "links" | "run">, max = 2): ReturnType<typeof linkChip>[] {
	return t.links.filter((l) => !t.run || l !== `run:${t.run.id}`).slice(0, max).map(linkChip);
}

/** An entity key (`item:itm_1`, `run:run_2`) as a chip's object type and a short label. */
export function linkChip(key: string): { type: "issue" | "run" | "file" | "doc" | "prototype" | "message"; label: string; key: string } {
	const [kind = "", ...rest] = key.split(":");
	const id = rest.join(":");
	const type = kind === "item" ? "issue" : kind === "run" ? "run" : kind === "file" ? "file" : kind === "doc" ? "doc" : kind === "prototype" ? "prototype" : "message";
	return { type, label: id.replace(/^[a-z]+_/, "").slice(0, 12) || key, key };
}
