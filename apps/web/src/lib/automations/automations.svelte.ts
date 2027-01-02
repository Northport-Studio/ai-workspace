/**
 * The Automations page (A57, A61, round 3): a project's automations, or at All projects every project's, grouped by
 * project (the index, and what the migration has not indexed yet); filtered by trigger, owner and state, sorted by
 * next run, last run or name; the selected one with its flow, its files, its last runs and their median; Run now
 * with its inputs (or as a test), Pause, Duplicate, Move to another runner, and Delete (to the project's Trash, with
 * Undo). Made by `routes/(app)/[org]/[scope]/automations/+page.svelte` and handed to `AutomationsList`,
 * `AutomationInspector` and `RunInputsForm`.
 */
import { formatDuration } from "@yard/shared";
import type { ActionInput, AutomationDetail, AutomationList, AutomationRun, AutomationRunList, AutomationSummary, FlowBundle } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { untrack } from "svelte";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";
import { recall, remember } from "#lib/state/recall.ts";
import { sealForWorkspace, withSealed } from "#lib/vault.ts";
import { cronText } from "./cron-text.ts";

const readTree = (id: string) => unwrap(api.GET("/v1/objects/{id}/tree", { params: { path: { id } } }));
/** An automation's folder as `GET /v1/objects/{id}/tree` lists it. */
export type BundleTree = Awaited<ReturnType<typeof readTree>>;
export type BundleFile = BundleTree["files"][number];

/** A toast; `action` is its button (Undo). */
export type Notice = (text: string, tone?: "default" | "error", action?: { label: string; run: () => void; icon?: IconName }) => void;

export interface AutomationsClient {
	list(project: string): Promise<AutomationList>;
	runs(id: string): Promise<AutomationRunList>;
	run(id: string, inputs: Record<string, unknown>, test: boolean): Promise<AutomationRun>;
	setEnabled(id: string, enabled: boolean): Promise<unknown>;
	move(id: string, runnerId: string | null): Promise<AutomationSummary>;
	runners(org: string): Promise<RunnerChoice[]>;
	detail(id: string): Promise<AutomationDetail>;
	files(id: string): Promise<BundleTree>;
	create(project: string, flow: FlowBundle): Promise<{ automation: AutomationDetail }>;
	trash(id: string): Promise<unknown>;
	restore(id: string): Promise<unknown>;
	/** Gives a secret of the project a value. */
	setSecret?(project: string, name: string, value: string): Promise<void>;
	/** A flow in the project changed (an agent wrote one, a list read found one); returns how to stop. */
	follow?(project: string, on: () => void): () => void;
}

/** Gives a secret of the project a value: the one there is of that name for the whole project, else a new one. */
async function setSecret(project: string, name: string, value: string): Promise<void> {
	const { secrets } = await unwrap(api.GET("/v1/workspaces/{ws}/action-secrets", { params: { path: { ws: project } } }));
	const had = secrets.find((s) => s.name === name && s.scope === "workspace");
	await withSealed(
		(fresh) => sealForWorkspace(project, value, { fresh }),
		(sealed) => (had ? unwrap(api.PUT("/v1/action-secrets/{id}", { params: { path: { id: had.id } }, body: { name, sealed, scope: "workspace", actionIds: [] } })) : unwrap(api.POST("/v1/workspaces/{ws}/action-secrets", { params: { path: { ws: project } }, body: { name, sealed, scope: "workspace", actionIds: [] } }))),
	);
}

/** A runner an automation can be pinned to. */
export interface RunnerChoice {
	id: string;
	name: string;
	online: boolean;
}

export const automationsApi: AutomationsClient = {
	list: (project) => unwrap(api.GET("/v1/projects/{project}/automations", { params: { path: { project } } })),
	runs: (id) => unwrap(api.GET("/v1/automations/{id}/runs", { params: { path: { id } } })),
	run: (id, inputs, test) => unwrap(api.POST("/v1/automations/{id}/run", { params: { path: { id } }, body: { inputs, test } })),
	setEnabled: (id, enabled) => unwrap(api.POST("/v1/automations/{id}/enabled", { params: { path: { id } }, body: { enabled } })),
	move: (id, runnerId) => unwrap(api.POST("/v1/automations/{id}/move", { params: { path: { id } }, body: { runnerId } })),
	runners: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/runners", { params: { path: { org } } }))).runners.map((r) => ({ id: r.id, name: r.name, online: r.online })),
	detail: (id) => unwrap(api.GET("/v1/automations/{id}", { params: { path: { id } } })) as Promise<AutomationDetail>,
	files: readTree,
	create: (project, flow) => unwrap(api.POST("/v1/projects/{project}/automations", { params: { path: { project } }, body: { flow } })) as Promise<{ automation: AutomationDetail }>,
	trash: (id) => unwrap(api.POST("/v1/objects/{id}/trash", { params: { path: { id } } })),
	restore: (id) => unwrap(api.POST("/v1/objects/{id}/restore", { params: { path: { id } } })),
	setSecret,
	follow: (project, on) => hub.subscribe(`ws:${project}`, (event) => void (event.name === "fs.changed" && ((event.payload as { paths?: string[] }).paths ?? []).some((p) => p.includes(".yard/automations/")) && on())),
};

export type KindFilter = "all" | AutomationSummary["kind"];
/** The Trigger filter: what starts it. */
export type TriggerFilter = "any" | "schedule" | "webhook" | "event" | "manual";
/** The Owner filter: agents (an owner who is not a member, or none), people (members), mine (the signed-in user's). */
export type OwnerFilter = "all" | "agents" | "people" | "mine";
/** The + Filter menu's flags. */
export type FlagFilter = "failing" | "paused" | "drafts";
export type GroupBy = "project" | "none";
export type SortBy = "next" | "last" | "name";

export const TRIGGER_FILTERS: { value: TriggerFilter; label: string }[] = [
	{ value: "any", label: "Any" },
	{ value: "schedule", label: "Schedule" },
	{ value: "webhook", label: "Webhook" },
	{ value: "event", label: "Event" },
	{ value: "manual", label: "Manual" },
];
export const OWNER_FILTERS: { value: OwnerFilter; label: string }[] = [
	{ value: "all", label: "Agents and people" },
	{ value: "agents", label: "Agents" },
	{ value: "people", label: "People" },
	{ value: "mine", label: "Mine" },
];
export const FLAG_WORDS: Record<FlagFilter, string> = { failing: "Failing", paused: "Paused", drafts: "Drafts" };

/** Whether it starts on that kind of trigger (a ping counts as a schedule; tags and files as events). */
export function hasTrigger(a: Pick<AutomationSummary, "triggers">, t: TriggerFilter): boolean {
	if (t === "any") return true;
	if (t === "manual") return !a.triggers.length || a.triggers.some((x) => x.type === "manual");
	const of: Record<string, TriggerFilter> = { schedule: "schedule", ping: "schedule", webhook: "webhook", event: "event", tag: "event", files: "event" };
	return a.triggers.some((x) => of[x.type] === t);
}

const time = (at: string | null) => (at ? Date.parse(at) : NaN);

/** Why an automation does not run, or did not work, in a line for its row; null when nothing is in the way. */
export function standing(a: AutomationSummary): { text: string; tone: "danger" | "warning" | "quiet" } | null {
	if (!a.indexed) return { text: "Runs the old way until it is moved to the new engine", tone: "quiet" };
	const problem = a.problems[0];
	if (problem) return { text: a.draft ? `flow.yaml: ${problem}` : problem, tone: "danger" };
	if (a.needs.length) return { text: `Needs ${a.needs.join(", ")}`, tone: "warning" };
	if (a.lastError) return { text: `Last run failed: ${a.lastError}`, tone: "danger" };
	if (a.bundleState === "pending" && a.steps.some((s) => s.type === "script")) return { text: "Waiting for the project's computer to get its folder", tone: "warning" };
	return null;
}

/** `sorted` with what was listed kept in the order it had: a live change puts new ones in, and moves nothing. */
export function steadyOrder(order: readonly string[], sorted: readonly { id: string }[]): string[] {
	const ids = new Set(sorted.map((s) => s.id));
	const known = new Set(order);
	const out = order.filter((id) => ids.has(id));
	sorted.forEach((s, i) => {
		if (!known.has(s.id)) out.splice(i ? out.indexOf(sorted[i - 1]!.id) + 1 : 0, 0, s.id);
	});
	return out;
}

/** The list's order: next run soonest first (drafts to look at before them, none last), last run newest first (never last), or by title. */
export function sortAutomations<T extends Pick<AutomationSummary, "title" | "nextRunAt" | "lastRunAt"> & { draft?: boolean }>(list: readonly T[], by: SortBy): T[] {
	const byTitle = (a: T, b: T) => a.title.localeCompare(b.title);
	const out = [...list];
	if (by === "name") return out.sort(byTitle);
	const key = by === "next" ? (a: T) => time(a.nextRunAt) : (a: T) => -time(a.lastRunAt);
	return out.sort((a, b) => {
		if (by === "next" && !!a.draft !== !!b.draft) return a.draft ? -1 : 1;
		const x = key(a);
		const y = key(b);
		if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) === Number.isNaN(y) ? byTitle(a, b) : Number.isNaN(x) ? 1 : -1;
		return x - y || byTitle(a, b);
	});
}

/** How long a run took, in seconds; null while it runs. */
export const runSeconds = (r: Pick<AutomationRun, "startedAt" | "finishedAt">): number | null => (r.finishedAt ? Math.max(0, (Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000) : null);

/** The median time of the finished runs, in seconds; null when none has finished. */
export function medianSeconds(runs: readonly Pick<AutomationRun, "startedAt" | "finishedAt">[]): number | null {
	const s = runs.flatMap((r) => {
		const x = runSeconds(r);
		return x == null ? [] : [x];
	});
	if (!s.length) return null;
	s.sort((a, b) => a - b);
	const m = s.length >> 1;
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Plain words for a time in seconds: "42 s", "2 min 10 s", "1 h 5 min". */
export const durationText = (seconds: number): string => formatDuration(seconds * 1000, { units: "spaced", from: "s" });

/** One bar of Pane's `.p-runbars`, oldest first: its height against the slowest, failed (`d`), slow (`w`), running. */
export interface RunBar {
	id: string;
	h: number;
	tone: "" | "d" | "w";
	cur: boolean;
}

/** The last runs as bars: failed ones red, ones over twice the median amber, the newest marked. */
export function runBars(runs: readonly AutomationRun[], n = CHART_RUNS): RunBar[] {
	const last = runs.slice(0, n).reverse();
	const secs = last.map(runSeconds);
	const max = Math.max(1, ...secs.map((s) => s ?? 0));
	const median = medianSeconds(last);
	return last.map((r, i) => {
		const s = secs[i];
		const failed = r.status === "failed" || r.status === "error";
		const slow = s != null && median != null && median > 0 && s > median * 2;
		return { id: r.id, h: s == null ? 100 : Math.max(6, Math.round((s / max) * 100)), tone: failed ? "d" : slow ? "w" : "", cur: i === last.length - 1 };
	});
}

/** Who a notify step posts to, each once, in flow order. */
export function postsTo(flow: Pick<FlowBundle, "steps"> | null | undefined): string[] {
	const out = new Set<string>();
	for (const s of flow?.steps ?? []) if (s.type === "notify") for (const to of s.to) out.add(to);
	return [...out];
}

/** The copy Duplicate makes: a free-ish folder name (the API makes it free if taken) and "… copy". */
export function copyOf(flow: FlowBundle): FlowBundle {
	const name = `${flow.name.slice(0, 58)}-copy`;
	const { legacy: _legacy, ...rest } = flow;
	return { ...rest, name, title: `${flow.title} copy`.slice(0, 200), ...(flow.button ? { button: { ...flow.button, label: `${flow.button.label} copy`.slice(0, 100), toolName: undefined } } : {}) };
}

/** A group of the list: a project's automations (its id; null is the org's own, which has none yet). */
export interface AutomationGroup {
	project: string | null;
	automations: AutomationSummary[];
}

/** How many runs the inspector's chart shows. */
export const CHART_RUNS = 14;

/** An input's starting value: its default, else empty of its type. */
export function initialValue(input: ActionInput): unknown {
	if (input.default !== undefined) return input.default;
	if (input.type === "bool") return false;
	if (input.type === "files") return [];
	if (input.type === "choice") return input.options?.[0] ?? "";
	return "";
}

/** The inputs a run is sent with: numbers as numbers, files split into paths; what is missing, by name. */
export function runInputs(inputs: readonly ActionInput[], values: Record<string, unknown>): { values: Record<string, unknown>; missing: string[] } {
	const out: Record<string, unknown> = {};
	const missing: string[] = [];
	for (const i of inputs) {
		let v = values[i.name];
		if (i.type === "number" && typeof v === "string") v = v.trim() === "" ? undefined : Number(v);
		if (i.type === "files" && typeof v === "string") v = v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
		const empty = v === undefined || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "number" && Number.isNaN(v));
		if (empty) {
			if (i.required) missing.push(i.label ?? i.name);
			continue;
		}
		out[i.name] = v;
	}
	return { values: out, missing };
}

export const KIND_ICON: Record<AutomationSummary["kind"], IconName> = { workflow: "workflow", healthcheck: "activity", heartbeat: "heart" };
export const KIND_WORDS: Record<AutomationSummary["kind"], string> = { workflow: "Workflow", healthcheck: "Health check", heartbeat: "Heartbeat" };
const TRIGGER_ICON: Record<string, IconName> = { manual: "hand", schedule: "clock", webhook: "webhook", ping: "radio", event: "zap", tag: "tag", files: "folder" };

/** The first trigger's icon. */
export const triggerIcon = (a: Pick<AutomationSummary, "triggers">): IconName => TRIGGER_ICON[a.triggers[0]?.type ?? "manual"] ?? "zap";

/** Plain words for a trigger, as the list and the inspector show it. */
export function triggerText(a: Pick<AutomationSummary, "triggers">): string {
	const t = a.triggers[0];
	if (!t) return "Manual";
	const more = a.triggers.length > 1 ? ` +${a.triggers.length - 1}` : "";
	switch (t.type) {
		case "manual":
			return `Manual${more}`;
		case "schedule":
			return `${t.every ? `Every ${t.every}` : t.cron ? cronText(t.cron, t.timezone) : "Scheduled"}${more}`;
		case "webhook":
			return `Webhook${more}`;
		case "ping":
			return `Ping, ${/\s/.test(t.schedule.trim()) ? cronText(t.schedule, t.timezone).replace(/^Every/, "every") : t.schedule}${more}`;
		case "event":
			return `On ${t.on.join(", ")}${more}`;
		case "tag":
			return `Tag ${t.pattern} on ${t.repo}${more}`;
		case "files":
			return `Files in ${t.folder}${more}`;
		default:
			return `${(t as { type: string }).type}${more}`;
	}
}

export class AutomationsState {
	automations = $state.raw<AutomationSummary[]>([]);
	loaded = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);
	selected = $state<string | null>(null);
	query = $state("");
	kind = $state<KindFilter>("all");
	trigger = $state<TriggerFilter>("any");
	owner = $state<OwnerFilter>("all");
	flags = $state.raw<FlagFilter[]>([]);
	/** The sidebar's Runs on filter: a runner's id, "" for the project's own computer, null for any. */
	runner = $state<string | null>(null);
	groupBy = $state<GroupBy>("project");
	sort = $state<SortBy>("next");
	busy = $state<string | null>(null);
	/** At All projects: which project each automation was read from. */
	projectOf = $state.raw<Record<string, string>>({});

	/** The selected automation's flow (its steps' targets) and its folder's files. */
	detail = $state.raw<AutomationDetail | null>(null);
	files = $state.raw<BundleTree["files"] | null>(null);

	/** The selected automation's last runs, newest first. */
	runs = $state.raw<AutomationRun[]>([]);
	runsLoading = $state(false);

	/** Run now with inputs (A61): the automation the form is open for, the values typed, test or real. */
	running = $state.raw<AutomationSummary | null>(null);
	values = $state<Record<string, unknown>>({});
	test = $state(false);
	formError = $state<string | null>(null);

	/** Move: the automation the dialog is open for, and the runner picked ("" is the project's own computer). */
	moving = $state.raw<AutomationSummary | null>(null);
	moveTo = $state("");
	runners = $state.raw<RunnerChoice[]>([]);

	readonly #client: AutomationsClient;
	readonly #notify: Notice;
	readonly #ontestrun: (run: AutomationRun, a: AutomationSummary) => void;
	readonly #isPerson: (id: string) => boolean;
	readonly #me: () => string | null;
	#seq = 0;
	#runsSeq = 0;
	/** The order the list is in: sorted when it was opened or the sort picked, and kept on live changes. */
	#order = $state.raw<string[]>([]);
	/** What the list shows, by the projects it is of: where its last answer is kept. */
	#key = "";

	/**
	 * `project` is the scope's project; at All projects it is null and `projects` lists the org's, each read in turn
	 * (in that order, which the groups keep).
	 */
	constructor(
		private readonly scope: () => { project: string | null; org: string | null; projects?: readonly string[] },
		deps: { client?: AutomationsClient; notify?: Notice; ontestrun?: (run: AutomationRun, a: AutomationSummary) => void; isPerson?: (id: string) => boolean; me?: () => string | null } = {},
	) {
		this.#client = deps.client ?? automationsApi;
		this.#notify = deps.notify ?? (() => {});
		this.#ontestrun = deps.ontestrun ?? (() => {});
		this.#isPerson = deps.isPerson ?? (() => true);
		this.#me = deps.me ?? (() => null);
	}

	/** Whether any filter but the search is on (the empty state says "nothing matches"). */
	get filtered(): boolean {
		return this.kind !== "all" || this.trigger !== "any" || this.owner !== "all" || this.runner !== null || this.flags.length > 0 || this.query.trim() !== "";
	}

	/** Whether `a` passes the Owner filter `o`. */
	ownedBy(a: AutomationSummary, o: OwnerFilter): boolean {
		if (o === "all") return true;
		if (o === "mine") return !!a.ownerId && a.ownerId === this.#me();
		return (o === "people") === (!!a.ownerId && this.#isPerson(a.ownerId));
	}

	get shown(): AutomationSummary[] {
		const q = this.query.trim().toLowerCase();
		const flags = this.flags;
		const list = this.automations.filter(
			(a) =>
				(this.kind === "all" || a.kind === this.kind) &&
				hasTrigger(a, this.trigger) &&
				this.ownedBy(a, this.owner) &&
				(this.runner === null || (a.runsOn ?? "") === this.runner) &&
				(!flags.includes("failing") || a.health === "down" || a.health === "degraded") &&
				(!flags.includes("paused") || !a.enabled) &&
				(!flags.includes("drafts") || a.draft) &&
				(!q || a.title.toLowerCase().includes(q) || a.slug.includes(q) || a.description.toLowerCase().includes(q) || a.steps.some((s) => s.name.toLowerCase().includes(q))),
		);
		const at = new Map(this.#order.map((id, i) => [id, i]));
		return sortAutomations(list, this.sort).sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
	}

	/** The shown automations by project, in the projects' order; one group of all when not grouped or in one project. */
	get groups(): AutomationGroup[] {
		const shown = this.shown;
		const { project, projects } = this.scope();
		if (this.groupBy === "none" || project) return [{ project, automations: shown }];
		const by = new Map<string, AutomationSummary[]>();
		for (const a of shown) {
			const p = this.projectOf[a.id] ?? "";
			by.set(p, [...(by.get(p) ?? []), a]);
		}
		return (projects ?? [...by.keys()]).flatMap((p) => (by.get(p)?.length ? [{ project: p, automations: by.get(p)! }] : []));
	}

	/** The head's counts: all, failing (down), and warning (degraded). */
	get summary(): { total: number; failing: number; warning: number } {
		const a = this.automations;
		return { total: a.length, failing: a.filter((x) => x.health === "down").length, warning: a.filter((x) => x.health === "degraded").length };
	}

	/** The soonest next run of an automation that is on: the status bar's "next 02:00". */
	get nextRun(): string | null {
		let best: string | null = null;
		for (const a of this.automations) if (a.enabled && a.nextRunAt && (!best || Date.parse(a.nextRunAt) < Date.parse(best))) best = a.nextRunAt;
		return best;
	}

	/** The selected one's median run, its bars, and who its notify steps post to. */
	get median(): number | null {
		return medianSeconds(this.runs.slice(0, CHART_RUNS));
	}
	get bars(): RunBar[] {
		return runBars(this.runs);
	}
	get postsTo(): string[] {
		return this.detail?.id === this.selected ? postsTo(this.detail?.flow) : [];
	}

	setTrigger(t: TriggerFilter): void {
		this.trigger = t;
	}
	setOwner(o: OwnerFilter): void {
		this.owner = o;
	}
	toggleFlag(f: FlagFilter): void {
		this.flags = this.flags.includes(f) ? this.flags.filter((x) => x !== f) : [...this.flags, f];
	}
	setGroupBy(g: GroupBy): void {
		this.groupBy = g;
	}
	setSort(s: SortBy): void {
		this.sort = s;
		this.#order = sortAutomations(this.automations, s).map((a) => a.id);
	}
	setRunner(r: string | null): void {
		this.runner = r;
	}
	clearFilters(): void {
		this.runner = null;
		this.kind = "all";
		this.trigger = "any";
		this.owner = "all";
		this.flags = [];
		this.query = "";
	}

	get selectedAutomation(): AutomationSummary | null {
		return this.automations.find((a) => a.id === this.selected) ?? null;
	}


	/** How many of each kind, for the filter's labels. */
	counts(kind: KindFilter): number {
		return kind === "all" ? this.automations.length : this.automations.filter((a) => a.kind === kind).length;
	}

	/** Reads the list, and again when a flow changes in one of its projects; returns how to stop. */
	follow(): () => void {
		const { project, projects } = this.scope();
		// Only the scope is followed: the order a read starts from is not (the read sets it, and would start again).
		untrack(() => void this.load());
		let waiting: ReturnType<typeof setTimeout> | undefined;
		const offs = (project ? [project] : (projects ?? [])).map((p) =>
			this.#client.follow?.(p, () => {
				clearTimeout(waiting);
				waiting = setTimeout(() => void this.load(), 300);
			}),
		);
		return () => {
			clearTimeout(waiting);
			for (const off of offs) off?.();
		};
	}

	/** What an answer puts on the page, in the order it is in. */
	#show(all: AutomationSummary[], projectOf: Record<string, string>): void {
		this.automations = all;
		this.projectOf = projectOf;
		this.#order = steadyOrder(this.#order, sortAutomations(all, this.sort));
	}

	async load(): Promise<void> {
		const { project, projects } = this.scope();
		const read = project ? [project] : (projects ?? []);
		if (!project && !projects) return;
		const key = `automations:${read.join(",")}`;
		if (key !== this.#key) {
			// Another project's list: what it showed last time, at once, and never the one before's.
			this.#key = key;
			this.#order = [];
			const had = recall<{ all: AutomationSummary[]; projectOf: Record<string, string> }>(key);
			this.#show(had?.all ?? [], had?.projectOf ?? {});
			this.loaded = !!had;
		}
		const seq = ++this.#seq;
		this.loading = true;
		try {
			// At All projects each project is read on its own; one that cannot be read (no access, its computer away)
			// leaves its group out rather than the page.
			const lists = await Promise.all(read.map((p) => this.#client.list(p).then((l) => ({ p, list: l.automations }), (err: unknown) => (read.length === 1 ? Promise.reject(err) : { p, list: [] as AutomationSummary[] }))));
			if (seq !== this.#seq) return;
			const all = lists.flatMap((l) => l.list);
			const got = remember(key, { all, projectOf: Object.fromEntries(lists.flatMap((l) => l.list.map((a) => [a.id, l.p]))) });
			this.#show(got.all, got.projectOf);
			this.error = null;
			if (this.selected && !all.some((a) => a.id === this.selected)) this.select(null);
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	select(id: string | null): void {
		if (id === this.selected) return;
		this.selected = id;
		this.runs = [];
		this.detail = null;
		this.files = null;
		if (id) {
			void this.loadRuns();
			void this.#loadDetail(id);
		}
	}

	/** The selected one's flow (for Posts to) and its folder's files, each on its own: either may be away. */
	async #loadDetail(id: string): Promise<void> {
		const a = this.selectedAutomation;
		if (!a?.indexed) return;
		await Promise.all([
			this.#client.detail(id).then(
				(d) => void (this.selected === id && (this.detail = d)),
				() => {},
			),
			this.#client.files(id).then(
				(t) => void (this.selected === id && (this.files = t.files)),
				() => void (this.selected === id && (this.files = [])),
			),
		]);
	}

	/** Duplicate: a copy of its flow in the same project, paused so the two do not both run, then selected. */
	async duplicate(a: AutomationSummary): Promise<void> {
		const project = this.scope().project ?? this.projectOf[a.id];
		if (this.busy || !a.indexed || !project) return;
		this.busy = a.id;
		try {
			const flow = this.detail?.id === a.id ? this.detail.flow : (await this.#client.detail(a.id)).flow;
			const { automation } = await this.#client.create(project, copyOf(flow));
			await this.#client.setEnabled(automation.id, false).catch(() => {});
			this.busy = null;
			await this.load();
			this.select(automation.id);
			this.#notify(`Made ${automation.title}, paused`);
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	/** Delete: paused, then its folder to the project's Trash; Undo brings it back as it was. */
	async remove(a: AutomationSummary): Promise<void> {
		if (this.busy || !a.indexed) return;
		this.busy = a.id;
		try {
			if (a.enabled) await this.#client.setEnabled(a.id, false);
			await this.#client.trash(a.id);
			this.automations = this.automations.filter((x) => x.id !== a.id);
			if (this.selected === a.id) this.select(null);
			this.#notify(`Moved ${a.title} to the Trash`, "default", { label: "Undo", icon: "undo-2", run: () => void this.#restore(a) });
		} catch (err) {
			this.#notify(errorText(err), "error");
			void this.load();
		} finally {
			this.busy = null;
		}
	}

	async #restore(a: AutomationSummary): Promise<void> {
		try {
			await this.#client.restore(a.id);
			if (a.enabled) await this.#client.setEnabled(a.id, true);
			await this.load();
			this.#notify(`${a.title} is back`);
		} catch (err) {
			this.#notify(errorText(err), "error");
		}
	}

	setQuery(q: string): void {
		this.query = q;
	}

	setKind(kind: KindFilter): void {
		this.kind = kind;
	}

	async loadRuns(): Promise<void> {
		const a = this.selectedAutomation;
		if (!a?.indexed) return;
		const seq = ++this.#runsSeq;
		this.runsLoading = true;
		try {
			const { runs } = await this.#client.runs(a.id);
			if (seq === this.#runsSeq) this.runs = runs;
		} catch {
			// The inspector shows no runs; the list's own error says when the API is away.
		} finally {
			if (seq === this.#runsSeq) this.runsLoading = false;
		}
	}

	/** Run now: straight away when it asks for nothing, else the inputs form first. */
	startRun(a: AutomationSummary, test = false): void {
		if (!a.indexed) return this.#notify("This automation runs the old way until it is moved to the new engine.", "error");
		if (a.draft) return this.#notify("This is a draft: look at it and turn it on first.", "error");
		if (!a.inputs.length && !test) return void this.#run(a, {}, false);
		this.running = a;
		this.test = test;
		this.formError = null;
		this.values = Object.fromEntries(a.inputs.map((i) => [i.name, initialValue(i)]));
	}

	setValue(name: string, value: unknown): void {
		this.values = { ...this.values, [name]: value };
		this.formError = null;
	}

	setTest(on: boolean): void {
		this.test = on;
	}

	closeRun(): void {
		this.running = null;
		this.formError = null;
	}

	async submitRun(): Promise<void> {
		const a = this.running;
		if (!a) return;
		const { values, missing } = runInputs(a.inputs, this.values);
		if (missing.length) {
			this.formError = `Fill in ${missing.join(", ")}.`;
			return;
		}
		if (await this.#run(a, values, this.test)) this.closeRun();
	}

	/** The automation being turned on whose secrets have no value yet: `TurnOnDialog` asks for them. */
	asking = $state.raw<AutomationSummary | null>(null);

	closeAsk(): void {
		this.asking = null;
	}

	/** Saves the values asked for, then turns it on; one that is not kept leaves it off and the question open. */
	async turnOnWith(values: Record<string, string>): Promise<void> {
		const a = this.asking;
		if (!a) return;
		for (const [name, value] of Object.entries(values)) if (!(await this.saveSecret(a, name, value))) return;
		const now = this.automations.find((x) => x.id === a.id);
		this.asking = now?.needs.length ? now : null;
		if (now && !this.asking) await this.setEnabled(now, true);
	}

	async setEnabled(a: AutomationSummary, enabled: boolean): Promise<void> {
		if (this.busy || !a.indexed) return;
		if (enabled && a.needs.length) {
			this.asking = a;
			return;
		}
		this.busy = a.id;
		try {
			const saved = (await this.#client.setEnabled(a.id, enabled)) as Partial<AutomationSummary> | undefined;
			this.#put({ ...a, enabled, draft: a.draft && !enabled, ...(saved?.id === a.id ? saved : {}) });
			this.#notify(enabled ? `${a.title} is on` : `Paused ${a.title}`);
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	/** A value for a secret its steps need, sealed for the project; the row then no longer asks for it. */
	async saveSecret(a: AutomationSummary, name: string, value: string): Promise<boolean> {
		const project = this.scope().project ?? this.projectOf[a.id];
		if (this.busy || !project || !this.#client.setSecret) return false;
		this.busy = a.id;
		try {
			await this.#client.setSecret(project, name, value);
			this.#notify(`${name} is set`);
			await this.load();
			return true;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	async openMove(a: AutomationSummary): Promise<void> {
		if (!a.indexed) return;
		this.moving = a;
		this.moveTo = a.runsOn ?? "";
		await this.loadRunners();
	}

	/** The org's runners, once: the Move dialog's choices and the sidebar's Runs on names. */
	async loadRunners(): Promise<void> {
		const { org } = this.scope();
		if (org && !this.runners.length) {
			try {
				this.runners = await this.#client.runners(org);
			} catch (err) {
				this.#notify(errorText(err), "error");
			}
		}
	}

	pickMove(id: string): void {
		this.moveTo = id;
	}

	closeMove(): void {
		this.moving = null;
	}

	async move(): Promise<void> {
		const a = this.moving;
		if (!a || this.busy) return;
		const to = this.moveTo || null;
		this.busy = a.id;
		try {
			this.#put(await this.#client.move(a.id, to));
			this.#notify(to ? `${a.title} now runs on ${this.runners.find((r) => r.id === to)?.name ?? "that runner"}` : `${a.title} now runs on the project's computer`);
			this.closeMove();
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	runnerName(id: string | null): string {
		if (!id) return "The project's computer";
		return this.runners.find((r) => r.id === id)?.name ?? id;
	}

	async #run(a: AutomationSummary, inputs: Record<string, unknown>, test: boolean): Promise<boolean> {
		if (this.busy) return false;
		this.busy = a.id;
		try {
			const run = await this.#client.run(a.id, inputs, test);
			this.#notify(test ? `Test run of ${a.title} started: notifications go only to you` : `Running ${a.title}`);
			if (this.selected === a.id) this.runs = [run, ...this.runs.filter((r) => r.id !== run.id)];
			this.#put({ ...a, lastRunAt: run.startedAt });
			if (test) this.#ontestrun(run, a);
			return true;
		} catch (err) {
			if (this.running) this.formError = errorText(err);
			else this.#notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	#put(a: AutomationSummary): void {
		this.automations = this.automations.map((x) => (x.id === a.id ? a : x));
		if (this.running?.id === a.id) this.running = a;
	}
}
