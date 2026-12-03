/**
 * Remote runs of a project (docs/runner.md → Remote runs): what it needs from a machine, the organization's runners
 * that could meet it, the one picked, and the runs that went there. Read when something shows it (the Needs card in
 * the chat, the project's chip) and again whenever the project's channel says a run or the need changed. One
 * instance per project, shared by everything that shows it.
 */
import type { ProjectNeeds, RemoteRunDto } from "@yard/shared/contract";
import { channels } from "@yard/shared/protocol";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";

/** How many log lines a run keeps on screen. */
const LOG_LINES = 400;

export class ProjectRemote {
	needs = $state.raw<ProjectNeeds | null>(null);
	runs = $state.raw<RemoteRunDto[]>([]);
	loaded = $state(false);
	/** What is in flight: `choose:<runner>`, `probe:<runner>`, `cancel:<run>`. */
	busy = $state<string | null>(null);
	error = $state<string | null>(null);
	/** The run whose log is open, and its lines as they come. */
	openRun = $state<string | null>(null);
	log = $state.raw<string[]>([]);
	/** The picker dialog (from the project's chip). */
	picking = $state(false);

	private watchers = 0;
	private off: (() => void) | null = null;
	private logTotal = 0;

	constructor(readonly containerId: string) {}

	/** Reads now, and on every change of the project's need or runs until the returned function is called. */
	watch(): () => void {
		this.watchers += 1;
		if (this.watchers === 1) {
			void this.refresh();
			this.off = hub.subscribe(channels.container(this.containerId), (event) => {
				if (event.name !== "remote.run") return;
				const p = event.payload as { needs?: boolean; run?: RemoteRunDto; runId?: string; lines?: string[] };
				if (p.needs) void this.refresh();
				if (p.run) this.upsert(p.run);
				if (p.lines && p.runId === this.openRun) {
					this.log = [...this.log, ...p.lines].slice(-LOG_LINES);
					this.logTotal += p.lines.length;
				}
			});
		}
		let done = false;
		return () => {
			if (done) return;
			done = true;
			this.watchers -= 1;
			if (this.watchers === 0) {
				this.off?.();
				this.off = null;
			}
		};
	}

	async refresh(): Promise<void> {
		const path = { params: { path: { id: this.containerId } } };
		try {
			const [needs, runs] = await Promise.all([unwrap(api.GET("/v1/containers/{id}/needs", path)), unwrap(api.GET("/v1/containers/{id}/remote-runs", path))]);
			this.needs = needs;
			this.runs = runs.runs;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	private upsert(run: RemoteRunDto): void {
		const at = this.runs.findIndex((r) => r.id === run.id);
		this.runs = at === -1 ? [run, ...this.runs] : this.runs.map((r, i) => (i === at ? run : r));
		// A passed run may have confirmed its runner for the need.
		if (run.state === "passed") void this.refresh();
	}

	/** The latest probe on a runner, for its row. */
	probeOn(runnerId: string): RemoteRunDto | null {
		return this.runs.find((r) => r.probe && r.runnerId === runnerId) ?? null;
	}

	/** Where Connect on the card allows a runner: the whole workspace, or this project only. */
	scope = $state<"workspace" | "project">("workspace");

	/** Connect (allows the runner where `scope` says, and picks it) or Use this one; null drops the pick. */
	async choose(runnerId: string | null, scope: "workspace" | "project" = this.scope): Promise<void> {
		this.busy = `choose:${runnerId ?? "none"}`;
		this.error = null;
		try {
			this.needs = await unwrap(api.PUT("/v1/containers/{id}/remote-runner", { params: { path: { id: this.containerId } }, body: { runnerId, scope } }));
			this.picking = false;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	/** A probe on one runner: the OS and a screenshot of its screen, shown on the runner's row. */
	async probe(runnerId: string): Promise<void> {
		this.busy = `probe:${runnerId}`;
		this.error = null;
		try {
			this.upsert(await unwrap(api.POST("/v1/containers/{id}/remote-runs", { params: { path: { id: this.containerId } }, body: { probe: true, runnerId, command: "" } })));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	async cancel(runId: string): Promise<void> {
		this.busy = `cancel:${runId}`;
		try {
			this.upsert(await unwrap(api.POST("/v1/containers/{id}/remote-runs/{run}/cancel", { params: { path: { id: this.containerId, run: runId } } })));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	/** Opens a run's log (closing it when it is open), then follows its new lines. */
	async toggleLog(runId: string): Promise<void> {
		if (this.openRun === runId) {
			this.openRun = null;
			this.log = [];
			return;
		}
		this.openRun = runId;
		this.log = [];
		try {
			const res = await unwrap(api.GET("/v1/containers/{id}/remote-runs/{run}", { params: { path: { id: this.containerId, run: runId }, query: {} } }));
			if (this.openRun !== runId) return;
			this.log = res.lines.slice(-LOG_LINES);
			this.logTotal = res.total;
			this.upsert(res.run);
		} catch (err) {
			this.error = errorText(err);
		}
	}
}

const shared = new Map<string, ProjectRemote>();

/** The one remote-runs state of a project. */
export function projectRemote(containerId: string): ProjectRemote {
	let found = shared.get(containerId);
	if (!found) {
		found = new ProjectRemote(containerId);
		shared.set(containerId, found);
	}
	return found;
}
