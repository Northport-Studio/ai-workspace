/**
 * A run's page: the run with its steps (updated live as `action.step` events come), the step whose log is shown
 * (the failing or waiting one first), its log (read again while that step runs), and what can be done: approve the
 * step it waits at, cancel it, ask the agent what went wrong, run it again from a step with this run's files.
 */
import type { ActionLog, ActionRunDetail, ActionStepResult } from "@yard/shared/contract";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";
import { actionsOf } from "@yard/web/lib/actions/store.svelte.ts";

export interface RunPageOptions {
	runId: string;
	workspaceId: string;
	base: () => string;
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error") => void;
	goto: (href: string) => Promise<unknown>;
	/** The step asked for in the address (`?step=`). */
	step?: string | null;
}

export class RunPageState {
	run = $state.raw<ActionRunDetail | null>(null);
	error = $state<string | null>(null);
	/** The step whose log is shown; null: the one the run is about (`focus`). */
	picked = $state<string | null>(null);
	log = $state.raw<ActionLog | null>(null);
	logError = $state<string | null>(null);
	logLoading = $state(false);
	busy = $state<"approve" | "cancel" | "diagnose" | "again" | null>(null);
	/** "Ask the agent what went wrong" was asked; its answer comes as the run's diagnosis. */
	diagnosing = $state(false);

	constructor(readonly options: RunPageOptions) {
		this.picked = options.step ?? null;
	}

	/** The step that matters most: the one it waits at or failed at, else the running one, else the last that ran. */
	readonly focus = $derived.by<ActionStepResult | null>(() => {
		const steps = this.run?.steps ?? [];
		return (
			steps.find((s) => s.status === "failed" || s.status === "waiting") ??
			steps.find((s) => s.status === "running") ??
			[...steps].reverse().find((s) => s.status === "passed") ??
			steps[0] ??
			null
		);
	});
	readonly selected = $derived(this.run?.steps.find((s) => s.stepId === this.picked) ?? this.focus);
	readonly active = $derived(this.run?.status === "running" || this.run?.status === "queued" || this.run?.status === "waiting");

	start(): () => void {
		const store = actionsOf(this.options.workspaceId);
		const stop = store.use();
		const off = store.onEvent((event) => {
			if (event.type === "action.changed" || event.runId !== this.options.runId) return;
			if (event.type === "action.step" && this.run) {
				this.run = { ...this.run, steps: this.run.steps.map((s) => (s.stepId === event.step.stepId ? event.step : s)) };
				if (event.step.stepId === this.selected?.stepId) void this.loadLog();
			} else void this.load();
		});
		void this.load().then(() => this.loadLog());
		return () => {
			stop();
			off();
		};
	}

	async load(): Promise<void> {
		try {
			const before = this.selected?.stepId;
			this.run = await unwrap(api.GET("/v1/action-runs/{id}", { params: { path: { id: this.options.runId } } }));
			this.error = null;
			if (this.run.diagnosis) this.diagnosing = false;
			if (this.selected?.stepId !== before) void this.loadLog();
		} catch (err) {
			this.error = errorText(err);
		}
	}

	pick(stepId: string): void {
		this.picked = stepId;
		void this.loadLog();
	}

	async loadLog(): Promise<void> {
		const step = this.selected;
		if (!step) return;
		if (step.status === "pending" || step.status === "not_run") {
			this.log = { stepId: step.stepId, text: "", truncated: false };
			return;
		}
		this.logLoading = true;
		try {
			this.log = await unwrap(api.GET("/v1/action-runs/{id}/log", { params: { path: { id: this.options.runId }, query: { step: step.stepId } } }));
			this.logError = null;
		} catch (err) {
			this.logError = errorText(err);
		} finally {
			this.logLoading = false;
		}
	}

	async approve(): Promise<void> {
		this.busy = "approve";
		try {
			this.run = await unwrap(api.POST("/v1/action-runs/{id}/approve", { params: { path: { id: this.options.runId } } }));
		} catch (err) {
			this.options.toast(`Not approved: ${errorText(err)}`, "error");
		} finally {
			this.busy = null;
		}
	}

	async cancel(): Promise<void> {
		this.busy = "cancel";
		try {
			this.run = await unwrap(api.POST("/v1/action-runs/{id}/cancel", { params: { path: { id: this.options.runId } } }));
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	async diagnose(): Promise<void> {
		this.busy = "diagnose";
		try {
			await unwrap(api.POST("/v1/action-runs/{id}/diagnose", { params: { path: { id: this.options.runId } } }));
			this.diagnosing = true;
			this.options.toast("The agent is looking at it; its answer shows here and in the action's chat.");
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	/** Runs the action again from a step, with the files this run made before it. */
	async again(stepId: string): Promise<void> {
		const run = this.run;
		if (!run) return;
		this.busy = "again";
		try {
			const inputs = Object.fromEntries(Object.entries(run.inputs).filter(([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean" || Array.isArray(v))) as Record<string, string | number | boolean | string[]>;
			const next = await unwrap(api.POST("/v1/actions/{id}/runs", { params: { path: { id: run.actionId } }, body: { inputs, skip: [], preview: run.preview, fromStep: stepId, fromRunId: run.id } }));
			await this.options.goto(`${this.options.base()}/actions/${encodeURIComponent(run.actionSlug)}/runs/${next.id}`);
		} catch (err) {
			this.options.toast(`Not started: ${errorText(err)}`, "error");
		} finally {
			this.busy = null;
		}
	}
}
