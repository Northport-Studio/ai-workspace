/**
 * One automation run (A66): `/[org]/[scope]/automations/<automation>/runs/<run>`, where the inspector's run rows
 * go. It reads the run and its automation, follows a live run, and offers Stop (a live run) and Approve (a run
 * waiting for an approval). Made by the run page and handed to the stateless `RunDetail`; it fits a phone.
 */
import type { AutomationRun, AutomationStepOutcome, AutomationSummary } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "./automations.svelte.ts";
import { elapsedText, POLL_MS } from "./test-run.svelte.ts";

/** What the page shows of the run's automation. */
export type RunAutomation = Pick<AutomationSummary, "id" | "slug" | "title" | "steps">;

export interface RunDetailClient {
	run(run: string): Promise<AutomationRun>;
	automation(id: string): Promise<RunAutomation>;
	stop(run: string): Promise<AutomationRun>;
	resume(run: string): Promise<AutomationRun>;
}

export const runDetailApi: RunDetailClient = {
	run: (run) => unwrap(api.GET("/v1/automation-runs/{run}", { params: { path: { run } } })),
	automation: (id) => unwrap(api.GET("/v1/automations/{id}", { params: { path: { id } } })),
	stop: (run) => unwrap(api.POST("/v1/automation-runs/{run}/stop", { params: { path: { run } } })),
	resume: (run) => unwrap(api.POST("/v1/automation-runs/{run}/resume", { params: { path: { run } } })),
};

const LIVE: ReadonlySet<AutomationRun["status"]> = new Set(["running", "waiting"]);

/** One row of the run's step list: what ran, and the steps of the flow it has not reached yet. */
export interface RunStepRow {
	id: string;
	name: string;
	type: string;
	status: AutomationStepOutcome["status"] | "running" | "waiting" | "pending";
	/** "1.2 s", or "" for a step that has not run. */
	took: string;
	error: string | null;
	/** Why it was skipped, or what a waiting step waits for. */
	note: string | null;
	degraded: boolean;
}

export function tookText(ms: number | null): string {
	if (ms === null) return "";
	return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

/** The run's steps in the flow's order: those that ran with their outcome, the next one live, the rest pending. Pure. */
export function runStepRows(run: AutomationRun, flow: readonly { id: string; name: string; type: string }[]): RunStepRow[] {
	const done = new Map(run.steps.map((s) => [s.id, s]));
	const rows: RunStepRow[] = run.steps.map((s) => ({
		id: s.id,
		name: s.name,
		type: s.type,
		status: s.status,
		took: tookText(s.durationMs),
		error: s.error,
		note: s.skipReason ?? null,
		degraded: s.status === "passed" && s.health === "degraded",
	}));
	let next = true;
	for (const s of flow) {
		if (done.has(s.id)) continue;
		const live = next && LIVE.has(run.status);
		rows.push({
			id: s.id,
			name: s.name,
			type: s.type,
			status: live ? (run.status === "waiting" ? "waiting" : "running") : "pending",
			took: "",
			error: null,
			note: live && run.status === "waiting" ? run.waitingFor : null,
			degraded: false,
		});
		next = false;
	}
	return rows;
}

export class RunDetailState {
	run = $state.raw<AutomationRun | null>(null);
	automation = $state.raw<RunAutomation | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	/** "stop" | "resume" while one is asked. */
	busy = $state<"stop" | "resume" | null>(null);
	/** ui-state: the clock a live run's elapsed time is read against, ticking with the poll. */
	now = $state(Date.now());

	readonly #client: RunDetailClient;
	readonly #notify: Notice;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#want: string | null = null;

	constructor(deps: { client?: RunDetailClient; notify?: Notice } = {}) {
		this.#client = deps.client ?? runDetailApi;
		this.#notify = deps.notify ?? (() => {});
	}

	get live(): boolean {
		return !!this.run && LIVE.has(this.run.status);
	}
	get canResume(): boolean {
		return this.run?.status === "waiting";
	}
	get steps(): RunStepRow[] {
		return this.run ? runStepRows(this.run, this.automation?.steps ?? []) : [];
	}
	get elapsed(): string {
		const r = this.run;
		if (!r) return "";
		return elapsedText((r.finishedAt ? Date.parse(r.finishedAt) : this.now) - Date.parse(r.startedAt));
	}

	/** Reads run `run` of automation `automation` (its id or slug). */
	async load(automation: string, run: string): Promise<void> {
		this.#clear();
		this.#want = run;
		this.loading = true;
		this.error = null;
		try {
			const [r, a] = await Promise.all([this.#client.run(run), this.#client.automation(automation).catch(() => null)]);
			if (this.#want !== run) return;
			this.automation = a;
			this.#show(r);
		} catch (err) {
			if (this.#want !== run) return;
			this.run = null;
			this.error = errorText(err);
		} finally {
			if (this.#want === run) this.loading = false;
		}
	}

	async stop(): Promise<void> {
		await this.#act("stop", "Stopped the run: what is left is skipped");
	}

	async resume(): Promise<void> {
		await this.#act("resume", "Approved: the run goes on");
	}

	async poll(): Promise<void> {
		const r = this.run;
		if (!r) return;
		try {
			this.#show(await this.#client.run(r.id));
		} catch {
			this.#schedule();
		}
	}

	destroy(): void {
		this.#clear();
		this.#want = null;
	}

	async #act(what: "stop" | "resume", done: string): Promise<void> {
		const r = this.run;
		if (!r || this.busy || (what === "stop" ? !this.live : !this.canResume)) return;
		this.busy = what;
		try {
			this.#show(await (what === "stop" ? this.#client.stop(r.id) : this.#client.resume(r.id)));
			this.#notify(done);
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	#show(run: AutomationRun): void {
		this.run = run;
		this.now = Date.now();
		this.#clear();
		if (LIVE.has(run.status)) this.#schedule();
	}

	#schedule(): void {
		this.#clear();
		this.#timer = setTimeout(() => void this.poll(), POLL_MS);
	}

	#clear(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
	}
}
