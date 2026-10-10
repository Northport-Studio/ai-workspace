/**
 * The flow editor (`monitors/flows/[id]`): the flow's steps as a draft that saves itself shortly after each change,
 * the step open in the panel and its tab, testing one step, running the flow, and its environment, schedule and
 * alert settings.
 */
import { untrack } from "svelte";
import type { Assertion, Capture, Flow, FlowRunSummary, FlowStep, MonitorAlertSettings, StepResult } from "@yard/shared/contract";
import type { TemplateSuggestion } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { WorkspaceMonitors } from "./store.svelte.ts";

export type StepTab = "request" | "assertions" | "captures" | "execution";

const SAVE_MS = 700;

let counter = 0;
/** A step id: unique in its flow, stable while it is edited. */
export const stepId = (): string => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A new step: a GET of the environment's host, with a status check. */
export function newStep(index: number): FlowStep {
	return {
		id: stepId(),
		name: `Step ${index + 1}`,
		method: "GET",
		url: "{{env.HOST}}/",
		headers: {},
		bodyType: "json",
		body: null,
		bodyWrapped: false,
		sensitiveBody: false,
		assertions: [{ type: "status_code", expected: 200 }],
		logs: [],
		timeoutMs: 15_000,
		retries: 0,
		retryDelayMs: 0,
		runIf: null,
		alwaysRun: false,
		captures: [],
	};
}

/** "2 checks, captures token", "Cleanup, always runs". */
export function stepSummary(step: FlowStep): string {
	const parts: string[] = [];
	if (step.alwaysRun) parts.push("Cleanup, always runs");
	if (step.assertions.length) parts.push(`${step.assertions.length} ${step.assertions.length === 1 ? "check" : "checks"}`);
	if (step.captures.length) parts.push(`captures ${step.captures.map((c) => c.name).join(", ")}`);
	if (step.retries) parts.push(`retries ${step.retries === 1 ? "once" : step.retries === 2 ? "twice" : `${step.retries} times`}`);
	if (step.runIf) parts.push("runs if a condition holds");
	return parts.join(", ") || "No checks";
}

export class FlowEditorState {
	flow = $state.raw<Flow | null>(null);
	steps = $state.raw<FlowStep[]>([]);
	loading = $state(true);
	missing = $state(false);
	selected = $state(0);
	tab = $state<StepTab>("request");
	/** Changes not saved yet; `saving` while a save is on its way. */
	dirty = $state(false);
	saving = $state(false);
	saveError = $state<string | null>(null);
	/** The result of "Test this step", by step id. */
	tested = $state.raw<Record<string, StepResult>>({});
	testing = $state<string | null>(null);
	/** The last run's results (from running here, or as the flow was loaded). */
	lastRun = $state.raw<{ summary: FlowRunSummary; steps: StepResult[] } | null>(null);
	runs = $state.raw<FlowRunSummary[]>([]);
	alertsOpen = $state(false);

	#timer: ReturnType<typeof setTimeout> | null = null;
	#stops: (() => void)[] = [];

	constructor(
		readonly store: WorkspaceMonitors,
		readonly id: string,
		private readonly toast: (text: string, tone?: "error") => void,
	) {
		this.#stops.push(store.use(["environments", "channels"]));
		this.#stops.push(
			store.onFinished((flowId, run) => {
				if (flowId !== this.id) return;
				void this.#loadRuns();
				if (run.id !== this.lastRun?.summary.id) void this.#loadRun(run);
			}),
		);
		void this.load();
	}

	destroy(): void {
		if (this.dirty) void this.save();
		for (const stop of this.#stops) stop();
		if (this.#timer) clearTimeout(this.#timer);
	}

	async load(): Promise<void> {
		this.loading = true;
		const flow = await this.store.loadFlow(this.id);
		this.loading = false;
		if (!flow) {
			this.missing = this.store.details.get(this.id) === null;
			return;
		}
		this.flow = flow;
		if (!this.dirty) this.steps = flow.steps;
		if (flow.lastRun) void this.#loadRun(flow.lastRun);
		void this.#loadRuns();
	}

	async #loadRun(summary: FlowRunSummary): Promise<void> {
		try {
			const run = await unwrap(api.GET("/v1/monitors/runs/{id}", { params: { path: { id: summary.id } } }));
			this.lastRun = { summary, steps: run.steps as StepResult[] };
		} catch {
			// The panel shows no last result.
		}
	}

	async #loadRuns(): Promise<void> {
		try {
			this.runs = (await unwrap(api.GET("/v1/monitors/flows/{id}/runs", { params: { path: { id: this.id }, query: { limit: 20 } } }))).runs as FlowRunSummary[];
		} catch {
			// Listed as none.
		}
	}

	get step(): FlowStep | null {
		return this.steps[this.selected] ?? null;
	}

	/** What a template in the open step can name: the environment's variables, earlier captures and steps. */
	get suggestions(): TemplateSuggestion[] {
		const env = this.store.environment(this.flow?.environmentId);
		const vars = (env?.vars ?? []).map((v) => ({ name: `env.${v.name}`, hint: v.secret ? "Secret" : (v.value ?? "") }));
		const before = this.steps.slice(0, this.selected);
		const captures = before.flatMap((s, i) => s.captures.map((c) => ({ name: `captures.${c.name}`, hint: `from step ${i + 1}` })));
		const earlier = before.flatMap((s, i) => [
			{ name: `steps.${i}.status`, hint: s.name || `step ${i + 1}` },
			{ name: `steps.${i}.body`, hint: s.name || `step ${i + 1}` },
		]);
		return [...vars, ...captures, ...earlier];
	}

	/** The result the side panel shows for the open step: tested here, or from the last run. */
	get result(): StepResult | null {
		const step = this.step;
		if (!step) return null;
		const live = this.store.live.get(this.id)?.steps.find((s) => s.stepId === step.id || s.index === this.selected);
		return live ?? this.tested[step.id] ?? this.lastRun?.steps.find((s) => s.stepId === step.id) ?? this.lastRun?.steps.find((s) => s.index === this.selected && !s.stepId) ?? null;
	}

	/** The result of a step in the list, for its status. */
	resultOf(step: FlowStep, index: number): StepResult | null {
		const live = this.store.live.get(this.id);
		if (live) return live.steps.find((s) => s.stepId === step.id || (!s.stepId && s.index === index)) ?? null;
		return this.lastRun?.steps.find((s) => s.stepId === step.id) ?? null;
	}

	// ── Editing the steps ──────────────────────────────────────────────

	#change(steps: FlowStep[]): void {
		this.steps = steps;
		this.dirty = true;
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.save(), SAVE_MS);
	}

	patchStep(patch: Partial<FlowStep>): void {
		const index = this.selected;
		this.#change(this.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)));
	}

	setAssertions(assertions: Assertion[]): void {
		this.patchStep({ assertions });
	}

	setCaptures(captures: Capture[]): void {
		this.patchStep({ captures });
	}

	setHeaders(rows: [string, string][]): void {
		this.patchStep({ headers: Object.fromEntries(rows.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v])) });
	}

	addStep(): void {
		const steps = [...this.steps, newStep(this.steps.length)];
		this.#change(steps);
		this.selected = steps.length - 1;
		this.tab = "request";
	}

	removeStep(index: number): void {
		this.#change(this.steps.filter((_, i) => i !== index));
		this.selected = Math.max(0, Math.min(this.selected, this.steps.length - 1));
	}

	duplicateStep(index: number): void {
		const step = this.steps[index];
		if (!step) return;
		const copy = { ...structuredClone($state.snapshot(step) as FlowStep), id: stepId(), name: `${step.name} copy` };
		this.#change([...this.steps.slice(0, index + 1), copy, ...this.steps.slice(index + 1)]);
		this.selected = index + 1;
	}

	moveStep(index: number, by: -1 | 1): void {
		const to = index + by;
		if (to < 0 || to >= this.steps.length) return;
		const steps = [...this.steps];
		[steps[index], steps[to]] = [steps[to]!, steps[index]!];
		this.#change(steps);
		this.selected = to;
	}

	async save(): Promise<boolean> {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		if (!this.dirty || this.saving) return !this.dirty;
		const steps = this.steps;
		this.saving = true;
		this.saveError = null;
		try {
			const flow = await this.store.patchFlow(this.id, { steps });
			this.flow = flow;
			// Edited again while it saved: those edits stay and save next.
			if (this.steps === steps) this.dirty = false;
			return true;
		} catch (err) {
			this.saveError = (err as Error).message || "The flow could not be saved.";
			return false;
		} finally {
			this.saving = false;
			// Edited while it saved: those edits go next. A failed save waits for the next edit (or Run).
			if (this.steps !== steps) untrack(() => this.#change(this.steps));
		}
	}

	// ── The flow's settings ────────────────────────────────────────────

	async #patch(body: Parameters<WorkspaceMonitors["patchFlow"]>[1], what: string): Promise<void> {
		try {
			this.flow = await this.store.patchFlow(this.id, body);
		} catch (err) {
			this.toast(`${what} did not change: ${(err as Error).message}`, "error");
		}
	}

	rename(name: string): Promise<void> {
		const next = name.trim();
		if (!next || next === this.flow?.name) return Promise.resolve();
		return this.#patch({ name: next }, "The name");
	}

	setEnvironment(environmentId: string | null): Promise<void> {
		return this.#patch({ environmentId }, "The environment");
	}

	/** A schedule turns the flow on; "On demand" turns scheduled runs off. */
	setSchedule(schedule: string | null): Promise<void> {
		return this.#patch({ schedule, active: !!schedule }, "The schedule");
	}

	setActive(active: boolean): Promise<void> {
		return this.#patch({ active }, "The schedule");
	}

	setAlerts(alerts: Partial<MonitorAlertSettings>): Promise<void> {
		return this.#patch({ alerts }, "The alerts");
	}

	async remove(): Promise<boolean> {
		try {
			await this.store.deleteFlow(this.id);
			this.dirty = false;
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		}
	}

	// ── Running ────────────────────────────────────────────────────────

	get running(): boolean {
		return this.store.live.has(this.id);
	}

	async run(): Promise<void> {
		if (!(await this.save())) return;
		try {
			const run = await this.store.runFlow(this.id);
			this.lastRun = { summary: run, steps: run.steps };
			this.tested = {};
			void this.#loadRuns();
			const failed = run.steps.findIndex((s) => s.status !== "passed" && s.status !== "skipped");
			if (failed >= 0) this.selected = failed;
		} catch (err) {
			this.toast(`The flow could not run: ${(err as Error).message}`, "error");
		}
	}

	/** Runs the open step alone (after the earlier ones, so templates resolve); the panel shows its answer. */
	async testStep(): Promise<void> {
		const step = this.step;
		if (!step) return;
		this.testing = step.id;
		try {
			const result = await unwrap(api.POST("/v1/monitors/flows/{id}/test-step", { params: { path: { id: this.id } }, body: { step: $state.snapshot(step) as FlowStep, index: this.selected, withPrevious: this.selected > 0, environmentId: this.flow?.environmentId ?? null } }));
			this.tested = { ...this.tested, [step.id]: result as StepResult };
		} catch (err) {
			this.toast(`The step could not run: ${(err as Error).message}`, "error");
		} finally {
			this.testing = null;
		}
	}
}
