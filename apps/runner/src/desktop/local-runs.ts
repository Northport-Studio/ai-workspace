/**
 * Running a project on this computer from Yard for desktop (plan O, O53; it replaces Shed): `/api/state`'s `runs[]`,
 * `/api/runs/start` and `/api/runs/stop`. A run is the project's hosted app (A[apps]) placed on this computer's runner:
 * Start moves it here with its saves (or starts it when it is already here), Stop stops it, and the runner serves it
 * in its sandbox as it serves every hosted app. Nothing of the project runs in this process, and no key reaches the
 * window: the calls go through `LocalRunsApi`, which the host signs with the CLI's key.
 */

/** A hosted app, as much as a run needs of it. */
export interface RunApp {
	id: string;
	projectId: string;
	title: string;
	url: string | null;
	status: "live" | "deploying" | "crashing" | "waiting" | "stopped";
	runsOn: { id: string } | null;
	error?: string | null;
	updatedAt: string;
}

export interface LocalRunsApi {
	/** The hosted apps of every project the caller opens in `org` (`GET /v1/orgs/{org}/apps`). */
	orgApps(org: string): Promise<RunApp[]>;
	/** One project's hosted apps (`GET /v1/projects/{project}/apps`). */
	projectApps(project: string): Promise<RunApp[]>;
	move(app: string, runnerId: string): Promise<RunApp>;
	wake(app: string): Promise<RunApp>;
	stop(app: string): Promise<RunApp>;
}

/** What the window's Run page lists (the desktop's `LocalRun`). */
export interface LocalRun {
	id: string;
	workspace: string;
	kind: "run" | "playtest";
	state: "starting" | "running" | "stopped" | "failed";
	url: string | null;
	startedAt: string;
	note?: string | null;
}

const STATE: Record<RunApp["status"], LocalRun["state"]> = { live: "running", deploying: "starting", waiting: "starting", crashing: "failed", stopped: "stopped" };

export function toLocalRun(app: RunApp, kind: LocalRun["kind"] = "run"): LocalRun {
	return { id: app.id, workspace: app.projectId, kind, state: STATE[app.status], url: app.status === "live" ? app.url : null, startedAt: app.updatedAt, note: app.status === "crashing" ? (app.error ?? "It stopped answering") : null };
}

/** The app a project runs: its live one, else its first. */
export function appToRun(apps: RunApp[]): RunApp | null {
	return apps.find((a) => a.status === "live") ?? apps[0] ?? null;
}

export class LocalRuns {
	/** The runs as last read, so the window's 2-second poll is answered without asking the API each time. */
	private cached: LocalRun[] = [];
	private readAt = 0;
	private reading: Promise<void> | null = null;
	/** What each run was started as (a playtest or a run), by app id; the API only knows the app. */
	private readonly kinds = new Map<string, LocalRun["kind"]>();

	constructor(
		private readonly api: LocalRunsApi,
		/** This computer's runner, once it is connected. */
		private readonly runnerId: () => string | null,
		/** The orgs of the signed-in account. */
		private readonly orgs: () => string[],
		private readonly everyMs = 10_000,
	) {}

	/** The apps running here (or stopped here), read again at most every `everyMs`, in the background. */
	list(): LocalRun[] {
		if (this.runnerId() && !this.reading && Date.now() - this.readAt >= this.everyMs) this.reading = this.refresh().finally(() => (this.reading = null));
		return this.cached;
	}

	async refresh(): Promise<void> {
		const runner = this.runnerId();
		this.readAt = Date.now();
		if (!runner) {
			this.cached = [];
			return;
		}
		const lists = await Promise.all(this.orgs().map((org) => this.api.orgApps(org).catch(() => [] as RunApp[])));
		this.cached = lists.flat().filter((a) => a.runsOn?.id === runner).map((a) => toLocalRun(a, this.kinds.get(a.id) ?? "run"));
	}

	/** Runs `workspace`'s app on this computer: moved here, or started when it is already here. */
	async start(workspace: string, kind: LocalRun["kind"] = "run"): Promise<LocalRun> {
		const runner = this.runnerId();
		if (!runner) throw new Error("this computer is not connected yet");
		const app = appToRun(await this.api.projectApps(workspace));
		if (!app) throw new Error("the project has no app to run yet: deploy a demo from its Apps page first");
		const next = app.runsOn?.id === runner ? await this.api.wake(app.id) : await this.api.move(app.id, runner);
		this.kinds.set(next.id, kind);
		return this.put(toLocalRun(next, kind));
	}

	async stop(id: string): Promise<LocalRun> {
		const app = await this.api.stop(id);
		return this.put(toLocalRun(app, this.kinds.get(id) ?? "run"));
	}

	private put(run: LocalRun): LocalRun {
		this.cached = [run, ...this.cached.filter((r) => r.id !== run.id)];
		return run;
	}
}
