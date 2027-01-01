/**
 * A test run (A59): the automation runs for real, but its Notify steps post only to the person testing it (the
 * engine's sandbox, `test: true`). The banner shows which step it is on, how long it has run, where it runs, its
 * pass and warn counts, and Stop. Made by the Automations page and the flow editor's page; handed to `TestRunBanner`.
 */
import { formatDuration } from "@yard/shared";
import type { AutomationRun, AutomationStepOutcome } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "./automations.svelte.ts";

export interface TestRunClient {
	start(id: string, inputs: Record<string, unknown>): Promise<AutomationRun>;
	get(run: string): Promise<AutomationRun>;
	stop(run: string): Promise<AutomationRun>;
}

export const testRunApi: TestRunClient = {
	start: (id, inputs) => unwrap(api.POST("/v1/automations/{id}/run", { params: { path: { id } }, body: { inputs, test: true } })),
	get: (run) => unwrap(api.GET("/v1/automation-runs/{run}", { params: { path: { run } } })),
	stop: (run) => unwrap(api.POST("/v1/automation-runs/{run}/stop", { params: { path: { run } } })),
};

/** How often a live test run is read again. */
export const POLL_MS = 2000;

const LIVE: ReadonlySet<AutomationRun["status"]> = new Set(["running", "waiting"]);

/** The banner's words and counts, from the run and the flow's step count. Pure, so the tests read it. */
export interface TestRunView {
	live: boolean;
	/** "step 3 of 6": the step running now (or the last one done), 1-based. */
	step: number;
	of: number;
	/** "16 min", "40 s". */
	elapsed: string;
	passed: number;
	warned: number;
	failed: number;
	status: AutomationRun["status"];
	/** The step it is on, by name. */
	current: string | null;
}

const WARN: ReadonlySet<AutomationStepOutcome["status"]> = new Set(["timeout", "skipped"]);
const FAIL: ReadonlySet<AutomationStepOutcome["status"]> = new Set(["failed", "error"]);

/** `40 s`, then whole minutes: `12 min`, `1 h 5 min`. */
export const elapsedText = (ms: number): string => formatDuration(Math.max(0, ms), { units: "spaced", from: ms < 59_500 ? "s" : "min" });

export function testRunView(run: AutomationRun, steps: readonly { id: string; name: string }[], now: number): TestRunView {
	const live = LIVE.has(run.status);
	const done = run.steps.length;
	const of = Math.max(steps.length, done);
	const step = Math.min(of, live ? done + 1 : done) || (of ? 1 : 0);
	const end = run.finishedAt ? Date.parse(run.finishedAt) : now;
	const currentId = live ? steps[done]?.id : run.steps.at(-1)?.id;
	return {
		live,
		step,
		of,
		elapsed: elapsedText(end - Date.parse(run.startedAt)),
		passed: run.steps.filter((s) => s.status === "passed" && s.health !== "degraded").length,
		warned: run.steps.filter((s) => WARN.has(s.status) || (s.status === "passed" && s.health === "degraded")).length,
		failed: run.steps.filter((s) => FAIL.has(s.status)).length,
		status: run.status,
		current: steps.find((s) => s.id === currentId)?.name ?? run.steps.find((s) => s.id === currentId)?.name ?? null,
	};
}

export class TestRunState {
	run = $state.raw<AutomationRun | null>(null);
	/** The flow's steps, for "step 3 of 6" and the step's name. */
	steps = $state.raw<{ id: string; name: string }[]>([]);
	busy = $state(false);
	error = $state<string | null>(null);
	/** ui-state: the clock the elapsed time is read against, ticking with the poll. */
	now = $state(Date.now());

	readonly #client: TestRunClient;
	readonly #notify: Notice;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(deps: { client?: TestRunClient; notify?: Notice } = {}) {
		this.#client = deps.client ?? testRunApi;
		this.#notify = deps.notify ?? (() => {});
	}

	/** The banner's view, or null when there is no test run to show. */
	get view(): TestRunView | null {
		return this.run ? testRunView(this.run, this.steps, this.now) : null;
	}

	/** Starts a test run of automation `id` with steps `steps`; false when refused (the error is said). */
	async start(id: string, steps: readonly { id: string; name: string }[], inputs: Record<string, unknown> = {}): Promise<boolean> {
		if (this.busy || (this.run && LIVE.has(this.run.status))) return false;
		this.busy = true;
		this.error = null;
		try {
			const run = await this.#client.start(id, inputs);
			this.steps = [...steps];
			this.#show(run);
			this.#notify("Test run started: notifications post only to you");
			return true;
		} catch (err) {
			this.error = errorText(err);
			this.#notify(this.error, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Follows a run already started (by the Run form's "Test run" switch). */
	follow(run: AutomationRun, steps: readonly { id: string; name: string }[]): void {
		if (!run.test) return;
		this.steps = [...steps];
		this.#show(run);
	}

	async stop(): Promise<void> {
		const run = this.run;
		if (!run || this.busy || !LIVE.has(run.status)) return;
		this.busy = true;
		try {
			this.#show(await this.#client.stop(run.id));
			this.#notify("Stopped the test run");
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = false;
		}
	}

	dismiss(): void {
		this.#clear();
		this.run = null;
	}

	/** Called by the page when it goes away. */
	destroy(): void {
		this.#clear();
	}

	async poll(): Promise<void> {
		const run = this.run;
		if (!run) return;
		try {
			this.#show(await this.#client.get(run.id));
		} catch {
			// Read again next time: a blip of the API does not end the test.
			this.#schedule();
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
