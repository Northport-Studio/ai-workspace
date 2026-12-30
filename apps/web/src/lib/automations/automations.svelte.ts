/**
 * The Automations page (A57, A61): a project's automations (the index, and what the migration has not indexed
 * yet), the selected one with its last runs, Run now with its inputs (or as a test), Pause, and Move to another
 * runner. Made by `routes/(app)/[org]/[scope]/automations/+page.svelte` and handed to `AutomationsList`,
 * `AutomationInspector` and `RunInputsForm`.
 */
import type { ActionInput, AutomationList, AutomationRun, AutomationRunList, AutomationSummary } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type Notice = (text: string, tone?: "default" | "error") => void;

export interface AutomationsClient {
	list(project: string): Promise<AutomationList>;
	runs(id: string): Promise<AutomationRunList>;
	run(id: string, inputs: Record<string, unknown>, test: boolean): Promise<AutomationRun>;
	setEnabled(id: string, enabled: boolean): Promise<unknown>;
	move(id: string, runnerId: string | null): Promise<AutomationSummary>;
	runners(org: string): Promise<RunnerChoice[]>;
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
};

export type KindFilter = "all" | AutomationSummary["kind"];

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
			return `${t.every ? `Every ${t.every}` : (t.cron ?? "Scheduled")}${more}`;
		case "webhook":
			return `Webhook${more}`;
		case "ping":
			return `Ping, ${t.schedule}${more}`;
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
	busy = $state<string | null>(null);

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
	#seq = 0;
	#runsSeq = 0;

	constructor(
		private readonly scope: () => { project: string | null; org: string | null },
		deps: { client?: AutomationsClient; notify?: Notice; ontestrun?: (run: AutomationRun, a: AutomationSummary) => void } = {},
	) {
		this.#client = deps.client ?? automationsApi;
		this.#notify = deps.notify ?? (() => {});
		this.#ontestrun = deps.ontestrun ?? (() => {});
	}

	get shown(): AutomationSummary[] {
		const q = this.query.trim().toLowerCase();
		return this.automations.filter((a) => (this.kind === "all" || a.kind === this.kind) && (!q || a.title.toLowerCase().includes(q) || a.slug.includes(q) || a.description.toLowerCase().includes(q)));
	}

	get selectedAutomation(): AutomationSummary | null {
		return this.automations.find((a) => a.id === this.selected) ?? null;
	}


	/** How many of each kind, for the filter's labels. */
	counts(kind: KindFilter): number {
		return kind === "all" ? this.automations.length : this.automations.filter((a) => a.kind === kind).length;
	}

	/** The chart's last runs, oldest first: seconds each took, and which failed. */
	get chart(): { x: string[]; seconds: (number | null)[]; failed: number[] } {
		const last = this.runs.slice(0, CHART_RUNS).reverse();
		return {
			x: last.map((r) => r.startedAt),
			seconds: last.map((r) => (r.finishedAt ? Math.max(0, (Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000) : null)),
			failed: last.flatMap((r, i) => (r.status === "failed" || r.status === "error" ? [i] : [])),
		};
	}

	async load(): Promise<void> {
		const { project } = this.scope();
		if (!project) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const list = await this.#client.list(project);
			if (seq !== this.#seq) return;
			this.automations = list.automations;
			this.error = null;
			if (this.selected && !list.automations.some((a) => a.id === this.selected)) this.select(null);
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
		if (id) void this.loadRuns();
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
		if (!a.indexed) return this.#notify("This automation runs from its old page until it is moved to the new engine.", "error");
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

	async setEnabled(a: AutomationSummary, enabled: boolean): Promise<void> {
		if (this.busy || !a.indexed) return;
		this.busy = a.id;
		try {
			await this.#client.setEnabled(a.id, enabled);
			this.#put({ ...a, enabled });
			this.#notify(enabled ? `${a.title} is on` : `Paused ${a.title}`);
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	async openMove(a: AutomationSummary): Promise<void> {
		if (!a.indexed) return;
		this.moving = a;
		this.moveTo = a.runsOn ?? "";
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
