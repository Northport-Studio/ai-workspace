/**
 * One automation run (A66): `/[org]/[scope]/automations/<automation>/runs/<run>`, where the inspector's run rows
 * go. It reads the run and its automation, follows a live run, and offers Stop (a live run) and Approve (a run
 * waiting for an approval), Run again, Share in the project's channel and Pause schedule. Made by the run page and
 * handed to the stateless `RunDetail`; it fits a phone.
 */
import type { AutomationRun, AutomationStepOutcome, AutomationSummary } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "./automations.svelte.ts";
import { elapsedText, POLL_MS } from "./test-run.svelte.ts";

/** What the page shows of the run's automation. */
export type RunAutomation = Pick<AutomationSummary, "id" | "slug" | "title" | "steps"> & Partial<Pick<AutomationSummary, "enabled" | "path" | "runsOn" | "triggers">>;

/** The channel "Share in #…" posts to: the project's own conversation, else one of its channels. */
export interface RunChannel {
	id: string;
	name: string;
}

export interface RunDetailClient {
	run(run: string): Promise<AutomationRun>;
	automation(id: string): Promise<RunAutomation>;
	stop(run: string): Promise<AutomationRun>;
	resume(run: string): Promise<AutomationRun>;
	/** Run again: a new run of the automation, a test one when this one was. */
	runAgain(id: string, test: boolean): Promise<AutomationRun>;
	setEnabled(id: string, enabled: boolean): Promise<unknown>;
	/** The project the automation's bundle is in. */
	project(id: string): Promise<string | null>;
	channel(project: string): Promise<RunChannel | null>;
	share(channel: string, body: string): Promise<unknown>;
}

export const runDetailApi: RunDetailClient = {
	run: (run) => unwrap(api.GET("/v1/automation-runs/{run}", { params: { path: { run } } })),
	automation: (id) => unwrap(api.GET("/v1/automations/{id}", { params: { path: { id } } })),
	stop: (run) => unwrap(api.POST("/v1/automation-runs/{run}/stop", { params: { path: { run } } })),
	resume: (run) => unwrap(api.POST("/v1/automation-runs/{run}/resume", { params: { path: { run } } })),
	runAgain: (id, test) => unwrap(api.POST("/v1/automations/{id}/run", { params: { path: { id } }, body: { inputs: {}, test } })),
	setEnabled: (id, enabled) => unwrap(api.POST("/v1/automations/{id}/enabled", { params: { path: { id } }, body: { enabled } })),
	project: async (id) => (await unwrap(api.GET("/v1/objects/{id}/tree", { params: { path: { id } } }))).object?.projectId ?? null,
	channel: async (project) => pickChannel(await unwrap(api.GET("/v1/workspaces/{ws}/conversations", { params: { path: { ws: project } } })), project),
	share: (channel, body) => unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id: channel } }, body: { body, attachments: [], alsoInChannel: false } })),
};

/** The project's own conversation, else a channel of the project, else any channel. Pure. */
export function pickChannel(all: readonly { id: string; kind: string; name: string; containerId: string | null }[], project: string): RunChannel | null {
	const c = all.find((x) => x.kind === "project") ?? all.find((x) => x.kind === "channel" && x.containerId === project) ?? all.find((x) => x.kind === "channel");
	return c ? { id: c.id, name: channelName(c.name) } : null;
}

/** "shed" from "Shed": a channel's name as its hashtag. */
export const channelName = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, "-");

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

/** The run's headline (Pane's `.p-mrun-status`): "Done, 1 step skipped", "Failed at Review", and its tone. Pure. */
export function runHeadline(run: AutomationRun, rows: readonly RunStepRow[]): { text: string; tone: "ok" | "warn" | "fail" | "run" } {
	const skipped = rows.filter((r) => r.status === "skipped").length;
	const failedAt = rows.find((r) => r.status === "failed" || r.status === "error" || r.status === "timeout");
	switch (run.status) {
		case "passed":
			if (skipped) return { text: `Done, ${skipped} ${skipped === 1 ? "step" : "steps"} skipped`, tone: "warn" };
			if (rows.some((r) => r.degraded)) return { text: "Done, degraded", tone: "warn" };
			return { text: "Done", tone: "ok" };
		case "failed":
		case "error":
			return { text: failedAt ? `Failed at ${failedAt.name}` : "Failed", tone: "fail" };
		case "waiting":
			return { text: run.waitingFor ? `Waiting for ${run.waitingFor.replace(/^an? /, "")}` : "Waiting", tone: "warn" };
		case "stopped":
			return { text: "Stopped", tone: "warn" };
		default:
			return { text: "Running", tone: "run" };
	}
}

/** What Share posts: the outcome and the link. Pure. */
export function shareText(title: string, run: AutomationRun, elapsed: string, link: string): string {
	const head = runHeadline(run, runStepRows(run, []));
	return `**${title}**${run.test ? " (test run)" : ""}: ${head.text}${elapsed ? ` · ${elapsed}` : ""}\n${link}`;
}

export class RunDetailState {
	run = $state.raw<AutomationRun | null>(null);
	automation = $state.raw<RunAutomation | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	/** "stop" | "resume" | "again" | "pause" | "share" while one is asked. */
	busy = $state<"stop" | "resume" | "again" | "pause" | "share" | null>(null);
	/** The project the bundle is in, and the channel Share posts to (read after the run). */
	project = $state<string | null>(null);
	channel = $state.raw<RunChannel | null>(null);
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
			if (a) void this.#place(a.id);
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

	/** Run again: starts a new run of the automation and returns it (the page goes to it). */
	async runAgain(): Promise<AutomationRun | null> {
		const a = this.automation;
		if (!a || this.busy) return null;
		this.busy = "again";
		try {
			const made = await this.#client.runAgain(a.id, !!this.run?.test);
			this.#notify(`Started a new run of ${a.title}`);
			return made;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return null;
		} finally {
			this.busy = null;
		}
	}

	/** Pause schedule: turns the automation off, so its triggers no longer run it. */
	async pause(): Promise<boolean> {
		const a = this.automation;
		if (!a || this.busy || a.enabled === false) return false;
		this.busy = "pause";
		try {
			await this.#client.setEnabled(a.id, false);
			this.automation = { ...a, enabled: false };
			this.#notify("Paused: it runs only by hand until it is turned on");
			return true;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Share in #channel: posts the run's outcome and its link to the project's channel. */
	async share(link: string): Promise<boolean> {
		const ch = this.channel;
		const r = this.run;
		if (!ch || !r || this.busy) return false;
		this.busy = "share";
		try {
			await this.#client.share(ch.id, shareText(this.automation?.title ?? "An automation", r, this.elapsed, link));
			this.#notify(`Shared to #${ch.name}`);
			return true;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	async #place(id: string): Promise<void> {
		try {
			const project = await this.#client.project(id);
			this.project = project;
			this.channel = project ? await this.#client.channel(project) : null;
		} catch {
			// No project or channel to read: Share and Change this automation stay off.
		}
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
