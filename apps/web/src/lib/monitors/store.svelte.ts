/**
 * The monitors of one workspace, kept live: flows, cron monitors, environments, insight boards and alert channels.
 * One store per workspace (`monitorsOf`), shared by the Monitors view and the canvas blocks; `use()` reads what a
 * caller needs and follows the workspace channel (`monitor.changed` reloads, `monitor.run` updates runs as they go)
 * until the last user lets go.
 */
import { SvelteMap } from "svelte/reactivity";
import type { SealedSecretInput } from "@yard/shared/vault";
import { sealForWorkspace, withSealed } from "#lib/vault.ts";
import type {
	AlertChannel,
	CreateCronMonitorBody,
	CreateFlowBody,
	CronMonitor,
	Flow,
	FlowListItem,
	FlowRunDetail,
	FlowRunSummary,
	Incident,
	InsightBoard,
	MonitorEnvironment,
	MonitorOutput,
	MonitorRunEvent,
	MonitorSourceList,
	MonitorsWaiting,
	PatchFlowBody,
	StatusPage,
	StepResult,
} from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { allRepoFiles, type RepoFile } from "./repos.ts";

export type InsightBoardItem = Omit<InsightBoard, "cards"> & { cardCount: number };
/** What a list reads. */
export type MonitorKind = "flows" | "cron" | "environments" | "boards" | "channels" | "pages" | "incidents" | "waiting";
/** One monitor that can be a draft and have linked files, as the routes name its kind. */
export type DraftKind = "flow" | "cron" | "environment";
/** How long before the workspace's copies of the repositories with linked files are asked for again (the API throttles too). */
const FETCH_EVERY_MS = 60_000;

/** A run under way, as its steps come in. */
export interface LiveRun {
	runId: string;
	steps: StepResult[];
}

const RECENT = 30;

export class WorkspaceMonitors {
	flows = $state.raw<FlowListItem[]>([]);
	cron = $state.raw<CronMonitor[]>([]);
	environments = $state.raw<MonitorEnvironment[]>([]);
	boards = $state.raw<InsightBoardItem[]>([]);
	channels = $state.raw<AlertChannel[]>([]);
	/** Status pages, with their components' state now. */
	pages = $state.raw<StatusPage[]>([]);
	/** Incidents of every status page, newest first. */
	incidents = $state.raw<Incident[]>([]);
	/** What waits for a person: drafts on board tabs and monitors projects have not merged. `count` is the sidebar's number. */
	waiting = $state.raw<MonitorsWaiting | null>(null);
	/** Drafts being turned on, by id. */
	readonly turningOn = new SvelteMap<string, true>();
	/** Which lists have been read at least once. */
	loaded = $state.raw<ReadonlySet<MonitorKind>>(new Set());
	/** Why the last read failed, per list. */
	errors = $state.raw<Partial<Record<MonitorKind, string>>>({});
	/** Flows with a run under way, by flow id. */
	readonly live = new SvelteMap<string, LiveRun>();
	/** Full flows (with steps) that something asked for, by id: the canvas's flow blocks. Null: it is gone. */
	readonly details = new SvelteMap<string, Flow | null>();
	/** The last run's step results of a flow, by flow id, for the canvas pipeline. */
	readonly lastSteps = new SvelteMap<string, StepResult[]>();
	/** Insight boards with their cards, by id. Null: it is gone. */
	readonly boardDetails = new SvelteMap<string, InsightBoard | null>();

	#users = 0;
	#off: (() => void) | null = null;
	readonly #wanted = new Set<MonitorKind>();
	/** `loaded`, kept outside state for `use()`, which effects call. */
	readonly #read = new Set<MonitorKind>();
	readonly #flowUsers = new Map<string, number>();
	readonly #boardUsers = new Map<string, number>();
	/** Which run the kept step results of a flow are of, by flow id. */
	readonly #stepsOf = new Map<string, string>();
	/** Called after a run of a flow finished (the flow editor reloads its runs). */
	readonly #finished = new Set<(flowId: string, run: FlowRunSummary) => void>();

	constructor(readonly workspaceId: string) {}

	/**
	 * Reads the lists named and keeps them live; call the returned function when done (what an `$effect` returns).
	 * It reads no state: an effect that calls it must not follow `loaded`, or each finished read would run it again,
	 * release the store (emptying `loaded` when it was the last user) and read everything once more (the sidebar's
	 * Monitors row blinked "unconfigured").
	 */
	use(kinds: readonly MonitorKind[]): () => void {
		this.#users++;
		this.#listen();
		for (const kind of kinds) {
			const fresh = !this.#wanted.has(kind);
			this.#wanted.add(kind);
			if (fresh || !this.#read.has(kind)) void this.load(kind);
		}
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.#release();
		};
	}

	/** Follows one flow with its steps (and its last run's step results): what a canvas flow block shows. */
	useFlow(id: string): () => void {
		this.#users++;
		this.#listen();
		this.#flowUsers.set(id, (this.#flowUsers.get(id) ?? 0) + 1);
		if (!this.details.has(id)) void this.loadFlow(id);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const left = (this.#flowUsers.get(id) ?? 1) - 1;
			if (left > 0) this.#flowUsers.set(id, left);
			else this.#flowUsers.delete(id);
			this.#release();
		};
	}

	/** Follows one insight board with its cards. */
	useBoard(id: string): () => void {
		this.#users++;
		this.#listen();
		this.#boardUsers.set(id, (this.#boardUsers.get(id) ?? 0) + 1);
		if (!this.boardDetails.has(id)) void this.loadBoard(id);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const left = (this.#boardUsers.get(id) ?? 1) - 1;
			if (left > 0) this.#boardUsers.set(id, left);
			else this.#boardUsers.delete(id);
			this.#release();
		};
	}

	/** Called with every finished run; the returned function stops it. */
	onFinished(run: (flowId: string, summary: FlowRunSummary) => void): () => void {
		this.#finished.add(run);
		return () => this.#finished.delete(run);
	}

	#release(): void {
		this.#users = Math.max(0, this.#users - 1);
		if (this.#users > 0) return;
		this.#off?.();
		this.#off = null;
		this.#wanted.clear();
		this.#read.clear();
		this.loaded = new Set();
	}

	#listen(): void {
		if (this.#off) return;
		this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name === "monitor.changed") this.#changed(event.payload as { kind?: string; id?: string });
			else if (event.name === "monitor.run") this.#run(event.payload as MonitorRunEvent);
		});
	}

	#changed(change: { kind?: string; id?: string }): void {
		const kind: MonitorKind | null =
			change.kind === "flow" ? "flows" : change.kind === "cron" ? "cron" : change.kind === "environment" ? "environments" : change.kind === "insight-board" ? "boards" : change.kind === "alert-channel" ? "channels" : null;
		if (kind && this.#wanted.has(kind)) void this.load(kind);
		// A draft was made, turned on, merged or deleted: what waits may differ.
		if ((kind === "flows" || kind === "cron" || kind === "environments" || !kind) && this.#wanted.has("waiting")) void this.load("waiting");
		// A flow's missing values depend on its environment's variables.
		if (kind === "environments") for (const id of this.#flowUsers.keys()) void this.loadFlow(id);
		if (change.kind === "flow" && change.id && this.#flowUsers.has(change.id)) void this.loadFlow(change.id);
		if (change.kind === "insight-board" && change.id && this.#boardUsers.has(change.id)) void this.loadBoard(change.id);
		// A flow names its environment: its variables are what the blocks offer to complete.
		if (change.kind === "environment" && this.#flowUsers.size && !this.#wanted.has("environments")) void this.load("environments");
	}

	#run(event: MonitorRunEvent): void {
		switch (event.type) {
			case "monitor.run.started":
				this.live.set(event.flowId, { runId: event.runId, steps: [] });
				return;
			case "monitor.run.step": {
				const current = this.live.get(event.flowId);
				const steps = [...(current?.runId === event.runId ? current.steps : []).filter((s) => s.index !== event.step.index), event.step].sort((a, b) => a.index - b.index);
				this.live.set(event.flowId, { runId: event.runId, steps });
				return;
			}
			case "monitor.run.finished": {
				const steps = this.live.get(event.flowId)?.runId === event.runId ? this.live.get(event.flowId)!.steps : null;
				this.live.delete(event.flowId);
				this.#landed(event.flowId, event.run, steps);
				for (const run of this.#finished) run(event.flowId, event.run);
				this.#statusMayHaveChanged();
				return;
			}
			case "monitor.cron.changed":
				this.cron = this.cron.map((c) => (c.id === event.cronId ? { ...c, status: event.status } : c));
				if (this.#wanted.has("cron")) void this.load("cron");
				this.#statusMayHaveChanged();
				return;
		}
	}

	/**
	 * A run finished or a cron monitor changed: a component's state may differ now, and the alert evaluator may have
	 * opened or extended an incident. Status pages publish no events of their own, so the lists read again.
	 */
	#statusMayHaveChanged(): void {
		if (this.#wanted.has("pages")) void this.load("pages");
		if (this.#wanted.has("incidents")) void this.load("incidents");
	}

	/** A finished run: the lists and the blocks show it at once, without waiting for a reload. */
	#landed(flowId: string, run: FlowRunSummary, steps: StepResult[] | null): void {
		if (this.#tryOut(flowId, run)) return;
		const health = run.status === "passed" ? "passing" : run.status === "inconclusive" ? "unknown" : run.status === "running" ? undefined : "failing";
		this.flows = this.flows.map((f) =>
			f.id === flowId ? { ...f, lastRun: run, health: health ?? f.health, recent: [...f.recent, { status: run.status, responseTimeMs: run.responseTimeMs, at: run.startedAt }].slice(-RECENT) } : f,
		);
		const detail = this.details.get(flowId);
		if (detail) this.details.set(flowId, { ...detail, lastRun: run, health: health ?? detail.health });
		if (steps?.length) {
			this.lastSteps.set(flowId, steps);
			this.#stepsOf.set(flowId, run.id);
		} else if (this.#flowUsers.has(flowId)) void this.loadLastSteps(flowId, run.id);
	}

	/**
	 * A run by hand with another environment than the flow's own (its stored one, else the default) is a try-out
	 * ("Run with"): the API does not count it, and neither do the lists here. Not known while the environments are
	 * unread and the flow names none: then the run counts until the list is read again.
	 */
	#tryOut(flowId: string, run: FlowRunSummary): boolean {
		if (run.triggeredBy !== "manual" && run.triggeredBy !== "agent") return false;
		const flow = this.flow(flowId) ?? this.details.get(flowId);
		if (!flow) return false;
		const own = flow.environmentId ?? (this.loaded.has("environments") ? (this.environments.find((env) => env.isDefault)?.id ?? null) : undefined);
		return own !== undefined && (run.environmentId ?? null) !== own;
	}

	async load(kind: MonitorKind): Promise<void> {
		const ws = this.workspaceId;
		const path = { params: { path: { ws } } };
		try {
			if (kind === "flows") this.flows = (await unwrap(api.GET("/v1/workspaces/{ws}/monitors/flows", path))).flows;
			else if (kind === "cron") this.cron = (await unwrap(api.GET("/v1/workspaces/{ws}/monitors/cron", path))).monitors;
			else if (kind === "environments") this.environments = (await unwrap(api.GET("/v1/workspaces/{ws}/monitors/environments", path))).environments;
			else if (kind === "boards") this.boards = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/boards", path))).boards;
			else if (kind === "pages") this.pages = (await unwrap(api.GET("/v1/workspaces/{ws}/status-pages", path))).pages as StatusPage[];
			else if (kind === "waiting") this.waiting = await unwrap(api.GET("/v1/workspaces/{ws}/monitors/waiting", path));
			else if (kind === "incidents") this.incidents = (await unwrap(api.GET("/v1/workspaces/{ws}/incidents", path))).incidents as Incident[];
			else this.channels = (await unwrap(api.GET("/v1/workspaces/{ws}/monitors/alert-channels", path))).channels;
			const { [kind]: _gone, ...rest } = this.errors;
			this.errors = rest;
		} catch (err) {
			this.errors = { ...this.errors, [kind]: (err as Error).message || "Could not be read." };
		}
		this.#read.add(kind);
		this.loaded = new Set([...this.loaded, kind]);
	}

	async loadFlow(id: string): Promise<Flow | null> {
		try {
			const flow = (await unwrap(api.GET("/v1/monitors/flows/{id}", { params: { path: { id } } }))) as Flow;
			this.details.set(id, flow);
			if (flow.lastRun) void this.loadLastSteps(id, flow.lastRun.id);
			return flow;
		} catch (err) {
			// Gone, or not this workspace's: the block says it is missing. Anything else (offline) leaves what was there.
			if ((err as { status?: number }).status === 404) this.details.set(id, null);
			return null;
		}
	}

	/** Reads what each step of a flow's run answered into `lastSteps` (once per run): the canvas pipeline, and a failing check on the Monitors page. */
	async loadLastSteps(flowId: string, runId: string): Promise<void> {
		if (this.#stepsOf.get(flowId) === runId) return;
		this.#stepsOf.set(flowId, runId);
		try {
			const run = await unwrap(api.GET("/v1/monitors/runs/{id}", { params: { path: { id: runId } } }));
			if (this.#stepsOf.get(flowId) === runId) this.lastSteps.set(flowId, run.steps as StepResult[]);
		} catch {
			if (this.#stepsOf.get(flowId) === runId) this.#stepsOf.delete(flowId);
			// The pipeline shows the steps without their results.
		}
	}

	async loadBoard(id: string): Promise<InsightBoard | null> {
		try {
			const board = await unwrap(api.GET("/v1/insights/boards/{id}", { params: { path: { id } } }));
			this.boardDetails.set(id, board);
			return board;
		} catch (err) {
			if ((err as { status?: number }).status === 404) this.boardDetails.set(id, null);
			return null;
		}
	}

	flow(id: string): FlowListItem | undefined {
		return this.flows.find((f) => f.id === id);
	}

	environment(id: string | null | undefined): MonitorEnvironment | undefined {
		return id ? this.environments.find((e) => e.id === id) : undefined;
	}

	/** The monitor of a kind, from the lists (a flow also from the ones read whole). */
	monitor(kind: DraftKind, id: string): Flow | FlowListItem | CronMonitor | MonitorEnvironment | undefined {
		if (kind === "flow") return this.details.get(id) ?? this.flow(id);
		return kind === "cron" ? this.cron.find((c) => c.id === id) : this.environments.find((e) => e.id === id);
	}

	// ── Drafts ─────────────────────────────────────────────────────────

	#reloadDrafts(kind?: DraftKind, id?: string): void {
		for (const list of ["flows", "cron", "environments", "waiting"] as const) if (this.#wanted.has(list)) void this.load(list);
		if (kind === "flow" && id && this.details.has(id)) void this.loadFlow(id);
		else for (const flowId of this.#flowUsers.keys()) void this.loadFlow(flowId);
	}

	/** Turns one draft on. Rejects with the API's sentence (it names the values still missing). */
	async turnOn(kind: DraftKind, id: string): Promise<void> {
		this.turningOn.set(id, true);
		try {
			if (kind === "flow") this.details.set(id, (await unwrap(api.POST("/v1/monitors/flows/{id}/turn-on", { params: { path: { id } } }))) as Flow);
			else if (kind === "cron") await unwrap(api.POST("/v1/monitors/cron/{id}/turn-on", { params: { path: { id } } }));
			else await unwrap(api.POST("/v1/monitors/environments/{id}/turn-on", { params: { path: { id } } }));
			this.#reloadDrafts(kind, id);
		} finally {
			this.turningOn.delete(id);
		}
	}

	/** "Turn on N ready": every ready draft of a board tab (`sheetId` null: the first tab), or the ones named. */
	async turnOnReady(input: { sheetId?: string | null; ids?: string[] }): Promise<{ turnedOn: MonitorOutput[]; waiting: MonitorOutput[] }> {
		const result = await unwrap(api.POST("/v1/workspaces/{ws}/monitors/turn-on", { params: { path: { ws: this.workspaceId } }, body: input }));
		this.#reloadDrafts();
		return result;
	}

	// ── Linked files ───────────────────────────────────────────────────

	/** Every file of every repository of the workspace, for "Link a file": read the first time a picker opens. */
	repoFiles = $state.raw<RepoFile[] | null>(null);
	repoFilesLoading = $state(false);

	/** Reads `repoFiles` unless already read; throws when the repositories cannot be read. */
	async loadRepoFiles(): Promise<void> {
		if (this.repoFiles || this.repoFilesLoading) return;
		this.repoFilesLoading = true;
		try {
			this.repoFiles = await allRepoFiles(this.workspaceId);
		} finally {
			this.repoFilesLoading = false;
		}
	}

	/** Links a repository file to a monitor ("Link a file"). */
	async linkSource(kind: DraftKind, id: string, repoId: string, path: string): Promise<MonitorSourceList> {
		const body = { repoId, path };
		const list =
			kind === "flow"
				? await unwrap(api.POST("/v1/monitors/flows/{id}/sources", { params: { path: { id } }, body }))
				: kind === "cron"
					? await unwrap(api.POST("/v1/monitors/cron/{id}/sources", { params: { path: { id } }, body }))
					: await unwrap(api.POST("/v1/monitors/environments/{id}/sources", { params: { path: { id } }, body }));
		this.#sourcesChanged(kind, id, list);
		return list;
	}

	async unlinkSource(kind: DraftKind, id: string, sourceId: string): Promise<MonitorSourceList> {
		const list = await unwrap(api.DELETE("/v1/monitors/sources/{id}", { params: { path: { id: sourceId } } }));
		this.#sourcesChanged(kind, id, list);
		return list;
	}

	/** "Still correct": the files as they are now are what the monitor was written from, so the notice goes. */
	async confirmSources(kind: DraftKind, id: string): Promise<MonitorSourceList> {
		const list =
			kind === "flow"
				? await unwrap(api.POST("/v1/monitors/flows/{id}/sources/confirm", { params: { path: { id } } }))
				: kind === "cron"
					? await unwrap(api.POST("/v1/monitors/cron/{id}/sources/confirm", { params: { path: { id } } }))
					: await unwrap(api.POST("/v1/monitors/environments/{id}/sources/confirm", { params: { path: { id } } }));
		this.#sourcesChanged(kind, id, list);
		return list;
	}

	/** The lists and the blocks show a monitor's linked files at once. */
	#sourcesChanged(kind: DraftKind, id: string, list: MonitorSourceList): void {
		const patch = { sources: list.sources, changedCount: list.changedCount };
		if (kind === "flow") {
			this.flows = this.flows.map((f) => (f.id === id ? { ...f, ...patch } : f));
			const detail = this.details.get(id);
			if (detail) this.details.set(id, { ...detail, ...patch });
		} else if (kind === "cron") this.cron = this.cron.map((c) => (c.id === id ? { ...c, ...patch } : c));
		else this.environments = this.environments.map((e) => (e.id === id ? { ...e, ...patch } : e));
	}

	#fetchedAt = 0;
	/**
	 * Asks for a fetch of the workspace's copy of every repository that has linked files (the Monitors page and a tab
	 * with monitor blocks call it when they open). New commits there are what raises "N linked files changed"; the API
	 * says so with `monitor.changed`. At most once a minute here, and the API throttles the fetch itself.
	 */
	checkLinkedFiles(): void {
		const repos = new Set<string>();
		for (const monitor of [...this.flows, ...this.details.values(), ...this.cron, ...this.environments]) for (const source of monitor?.sources ?? []) repos.add(source.repoId);
		if (!repos.size || Date.now() - this.#fetchedAt < FETCH_EVERY_MS) return;
		this.#fetchedAt = Date.now();
		// Whatever goes wrong (the runner is away), the linked files just stay as they were last known.
		for (const id of repos) void api.POST("/v1/workspaces/{ws}/repos/{id}/fetch", { params: { path: { ws: this.workspaceId, id } } }).catch(() => {});
	}

	// ── Changes ────────────────────────────────────────────────────────

	async createFlow(body: CreateFlowBody): Promise<Flow> {
		const flow = (await unwrap(api.POST("/v1/workspaces/{ws}/monitors/flows", { params: { path: { ws: this.workspaceId } }, body: body as never }))) as Flow;
		this.details.set(flow.id, flow);
		void this.load("flows");
		return flow;
	}

	async patchFlow(id: string, body: PatchFlowBody): Promise<Flow> {
		const flow = (await unwrap(api.PATCH("/v1/monitors/flows/{id}", { params: { path: { id } }, body: body as never }))) as Flow;
		this.details.set(id, flow);
		this.flows = this.flows.map((f) => (f.id === id ? { ...f, ...withoutSteps(flow), stepCount: flow.steps.length } : f));
		return flow;
	}

	async deleteFlow(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/monitors/flows/{id}", { params: { path: { id } } }));
		this.details.set(id, null);
		this.flows = this.flows.filter((f) => f.id !== id);
	}

	/**
	 * Runs a flow now; answers when it finished, with its steps. `environmentId` overrides the flow's for this run:
	 * with another environment than its own the run is a try-out, which changes nothing the lists say about the flow.
	 */
	async runFlow(id: string, environmentId?: string | null): Promise<FlowRunDetail> {
		this.live.set(id, this.live.get(id) ?? { runId: "", steps: [] });
		try {
			const run = (await unwrap(api.POST("/v1/monitors/flows/{id}/run", { params: { path: { id } }, body: environmentId === undefined ? {} : { environmentId } }))) as FlowRunDetail;
			this.live.delete(id);
			this.#landed(id, run, run.steps);
			return run;
		} catch (err) {
			this.live.delete(id);
			throw err;
		}
	}

	async createCron(body: CreateCronMonitorBody): Promise<CronMonitor> {
		const monitor = await unwrap(api.POST("/v1/workspaces/{ws}/monitors/cron", { params: { path: { ws: this.workspaceId } }, body: body as never }));
		this.cron = [...this.cron.filter((c) => c.id !== monitor.id), monitor];
		return monitor;
	}

	async deleteCron(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/monitors/cron/{id}", { params: { path: { id } } }));
		this.cron = this.cron.filter((c) => c.id !== id);
	}

	async createEnvironment(name: string): Promise<MonitorEnvironment> {
		const env = await unwrap(api.POST("/v1/workspaces/{ws}/monitors/environments", { params: { path: { ws: this.workspaceId } }, body: { name } }));
		this.environments = [...this.environments.filter((e) => e.id !== env.id), env];
		return env;
	}

	async renameEnvironment(id: string, name: string): Promise<void> {
		const env = await unwrap(api.PATCH("/v1/monitors/environments/{id}", { params: { path: { id } }, body: { name } }));
		this.environments = this.environments.map((e) => (e.id === id ? env : e));
	}

	async makeDefault(id: string): Promise<void> {
		await unwrap(api.PATCH("/v1/monitors/environments/{id}", { params: { path: { id } }, body: { isDefault: true } }));
		await this.load("environments");
	}

	async deleteEnvironment(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/monitors/environments/{id}", { params: { path: { id } } }));
		this.environments = this.environments.filter((e) => e.id !== id);
	}

	/**
	 * Sets a variable; `value: null` on a secret keeps the stored one. A secret's value is sealed here, in the browser,
	 * to the org vault (decision 22): only the envelope goes to the API.
	 */
	async setVar(environmentId: string, name: string, value: string | null, secret: boolean): Promise<void> {
		const put = (body: { value: string | null; secret: boolean; sealed?: SealedSecretInput }) => unwrap(api.PUT("/v1/monitors/environments/{id}/vars/{name}", { params: { path: { id: environmentId, name } }, body }));
		const env = secret && value !== null ? await withSealed((fresh) => sealForWorkspace(this.workspaceId, value, { fresh }), (sealed) => put({ value: null, secret, sealed })) : await put({ value, secret });
		this.environments = this.environments.map((e) => (e.id === environmentId ? env : e));
	}

	async deleteVar(environmentId: string, name: string): Promise<void> {
		const env = await unwrap(api.DELETE("/v1/monitors/environments/{id}/vars/{name}", { params: { path: { id: environmentId, name } } }));
		this.environments = this.environments.map((e) => (e.id === environmentId ? env : e));
	}

	async createBoard(name: string, sourceId: string): Promise<InsightBoard> {
		const board = await unwrap(api.POST("/v1/workspaces/{ws}/insights/boards", { params: { path: { ws: this.workspaceId } }, body: { name, sourceId } as never }));
		this.boardDetails.set(board.id, board);
		void this.load("boards");
		return board;
	}

	async deleteBoard(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/insights/boards/{id}", { params: { path: { id } } }));
		this.boardDetails.set(id, null);
		this.boards = this.boards.filter((b) => b.id !== id);
	}
}

const withoutSteps = (flow: Flow): Omit<Flow, "steps"> => {
	const { steps: _steps, ...rest } = flow;
	return rest;
};

const stores = new Map<string, WorkspaceMonitors>();

/** The one store of a workspace's monitors. */
export function monitorsOf(workspaceId: string): WorkspaceMonitors {
	let store = stores.get(workspaceId);
	if (!store) stores.set(workspaceId, (store = new WorkspaceMonitors(workspaceId)));
	return store;
}
