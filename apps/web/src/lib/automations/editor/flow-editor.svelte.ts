/**
 * The flow editor (A58): one automation's `.flow` bundle as a draft. Its steps in order (add by type, move, remove,
 * edit the selected one), its triggers, inputs and button, checked against `FlowBundle` as it changes; saved as a
 * new automation (`POST /v1/projects/{project}/automations`) or a new version (`PUT /v1/automations/{id}/flow`,
 * naming the version it was opened at). The Files view lists the bundle's files once it is indexed. Made by the
 * `automations/new` and `automations/[automation]/edit` pages and handed to `FlowEditor`.
 */
import { FLOW_SCHEMA, FlowBundle, flowNameOf, type ActionInput, type AutomationDetail, type AutomationRun, type FlowBundleStep, type FlowTrigger, type SaveFlowResult } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "../automations.svelte.ts";

export type StepType = FlowBundleStep["type"];
export type TriggerType = FlowTrigger["type"];
export type EditorView = "steps" | "files";
/** A part of the flow that is not a step: what the panel shows when no step is selected. */
export type FlowSection = "flow" | "triggers" | "inputs" | "button";

/** A step type as the add menu and the cards show it: its icon, the Pane `.p-kind` tint and what it does. */
export interface StepTypeInfo {
	type: StepType;
	label: string;
	icon: IconName;
	kind: string;
	hint: string;
}

export const STEP_TYPES: readonly StepTypeInfo[] = [
	{ type: "script", label: "Script", icon: "terminal", kind: "k-script", hint: "A command or a file under scripts/" },
	{ type: "agent", label: "Agent", icon: "bot", kind: "k-agent", hint: "An agent works on a prompt" },
	{ type: "http", label: "HTTP request", icon: "globe", kind: "k-http", hint: "One request with its checks" },
	{ type: "browser", label: "Browser", icon: "app-window", kind: "k-http", hint: "Loads a page in a headless browser" },
	{ type: "assert", label: "Check", icon: "check-check", kind: "k-format", hint: "Compares two values" },
	{ type: "branch", label: "Branch", icon: "git-branch", kind: "k-format", hint: "Goes on only while a condition holds" },
	{ type: "approval", label: "Approval", icon: "user-lock", kind: "k-people", hint: "Waits for someone to approve" },
	{ type: "wait", label: "Wait", icon: "hourglass", kind: "k-trigger", hint: "Waits for a person outside Yard" },
	{ type: "notify", label: "Notify", icon: "bell", kind: "k-notify", hint: "Posts a message" },
	{ type: "automation", label: "Automation", icon: "workflow", kind: "k-auto", hint: "Runs another automation" },
	{ type: "health", label: "Health", icon: "activity", kind: "k-app", hint: "Turns the steps before it into a health status" },
];
const TYPE_INFO = new Map(STEP_TYPES.map((t) => [t.type, t]));
export const stepTypeInfo = (type: string): StepTypeInfo => TYPE_INFO.get(type as StepType) ?? { type: type as StepType, label: type, icon: "zap", kind: "", hint: "" };

export const TRIGGER_TYPES: readonly { type: TriggerType; label: string; icon: IconName }[] = [
	{ type: "manual", label: "Manual", icon: "hand" },
	{ type: "schedule", label: "Schedule", icon: "clock" },
	{ type: "webhook", label: "Webhook", icon: "webhook" },
	{ type: "ping", label: "Ping (heartbeat)", icon: "radio" },
	{ type: "event", label: "Event", icon: "zap" },
	{ type: "tag", label: "Tag pushed", icon: "tag" },
	{ type: "files", label: "Files added", icon: "folder" },
];

/** A step id not used in `steps`: the type, then a number when it is taken (`script`, `script-2`). */
export function freeStepId(steps: readonly Pick<FlowBundleStep, "id">[], type: string): string {
	const used = new Set(steps.map((s) => s.id));
	if (!used.has(type)) return type;
	let n = 2;
	while (used.has(`${type}-${n}`)) n++;
	return `${type}-${n}`;
}

/** A new step of `type` with what it needs filled in, so the flow stays valid as it is added. */
export function newStep(type: StepType, steps: readonly FlowBundleStep[]): FlowBundleStep {
	const base = { id: freeStepId(steps, type), name: `${stepTypeInfo(type).label} ${steps.length + 1}`, secrets: [], logins: [], alwaysRun: false };
	switch (type) {
		case "script":
			return { ...base, type, run: "echo hello", tools: [], reads: [], writes: [] };
		case "agent":
			return { ...base, type, prompt: "Describe what the agent should do.", optional: false };
		case "approval":
			return { ...base, type, approvers: [] };
		case "wait":
			return { ...base, type, wait: { label: "someone", timeoutMs: 15 * 60_000, keep: [] } };
		case "notify":
			return { ...base, type, message: "Done.", to: [] };
		case "automation":
			return { ...base, type, run: "other-automation", with: {} };
		case "branch":
			return { ...base, type, if: "{{inputs.go}} equals true" };
		case "http":
			return { ...base, type, request: { method: "GET", url: "https://example.com/", headers: {}, bodyType: "json", body: null, bodyWrapped: false, sensitiveBody: false, assertions: [{ type: "status_code", expected: 200 }], logs: [], timeoutMs: 15_000, retries: 0, retryDelayMs: 0, captures: [] } };
		case "browser":
			return { ...base, type, url: "https://example.com/" };
		case "assert":
			return { ...base, type, left: "{{steps.0.status}}", operator: "equals", right: "200" };
		case "health":
			return { ...base, type, from: [] };
	}
}

/** A new trigger of `type` with what it needs. */
export function newTrigger(type: TriggerType): FlowTrigger {
	switch (type) {
		case "schedule":
			return { type, every: "1h", timezone: "UTC" };
		case "ping":
			return { type, schedule: "0 * * * *", timezone: "UTC", graceSeconds: 300 };
		case "event":
			return { type, on: ["run.finished"] };
		case "tag":
			return { type, repo: "origin", pattern: "v*" };
		case "files":
			return { type, folder: "inbox", glob: "*" };
		default:
			return { type } as FlowTrigger;
	}
}

/** The steps with a new one of `type` after `at` (at the end when left out). */
export function addStep(steps: readonly FlowBundleStep[], type: StepType, at = steps.length - 1): FlowBundleStep[] {
	const next = [...steps];
	next.splice(Math.min(Math.max(at + 1, 0), steps.length), 0, newStep(type, steps));
	return next;
}

/** The steps with the one at `from` moved to `to` (clamped); the same array when nothing moves. */
export function moveStep<T>(items: readonly T[], from: number, to: number): T[] {
	const target = Math.min(Math.max(to, 0), items.length - 1);
	if (from < 0 || from >= items.length || from === target) return [...items];
	const next = [...items];
	const [it] = next.splice(from, 1);
	next.splice(target, 0, it!);
	return next;
}

export const removeAt = <T>(items: readonly T[], at: number): T[] => items.filter((_, i) => i !== at);
export const replaceAt = <T>(items: readonly T[], at: number, item: T): T[] => items.map((x, i) => (i === at ? item : x));

/** One line about a step for its card: its command, prompt, request, message… */
export function stepSummary(step: FlowBundleStep): string {
	const one = (s: string) => s.split("\n")[0]!.trim();
	switch (step.type) {
		case "script":
			return one(step.run);
		case "agent":
			return one(step.prompt);
		case "approval":
			return step.approvers.length ? `Approved by ${step.approvers.join(", ")}` : "Anyone in the project approves";
		case "wait":
			return `Waits for ${step.wait.label}`;
		case "notify":
			return one(step.message);
		case "automation":
			return `Runs ${step.run}`;
		case "branch":
			return `Only if ${step.if}`;
		case "http":
			return `${step.request.method} ${step.request.url}`;
		case "browser":
			return step.url;
		case "assert":
			return `${step.left} ${step.operator} ${step.right ?? ""}`.trim();
		case "health":
			return step.from.length ? `From ${step.from.join(", ")}` : "From every step before it";
	}
}

/** A problem `FlowBundle` found, with the step it is on (by index) when it is on one. */
export interface FlowProblem {
	path: string;
	message: string;
	step: number | null;
}

/** The draft checked against `FlowBundle`: each problem with its field and its step. */
export function flowProblems(flow: unknown): FlowProblem[] {
	const r = FlowBundle.safeParse(flow);
	if (r.success) return [];
	return r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message, step: i.path[0] === "steps" && typeof i.path[1] === "number" ? i.path[1] : null }));
}

/** A new automation's flow: one script step and a manual trigger. */
export function blankFlow(title = "New automation"): FlowBundle {
	return { schema: FLOW_SCHEMA, name: flowNameOf(title), title, description: "", kind: "workflow", triggers: [{ type: "manual" }], inputs: [], steps: [newStep("script", [])], outputs: [], repos: [] };
}

/** A new input not named like one in `inputs`. */
export function newInput(inputs: readonly ActionInput[]): ActionInput {
	const used = new Set(inputs.map((i) => i.name));
	let n = inputs.length + 1;
	while (used.has(`input_${n}`)) n++;
	return { name: `input_${n}`, label: `Input ${n}`, type: "text", required: false };
}

/** The steps with a copy of the one at `index` after it, under a free id and "(copy)" in its name. */
export function duplicateStep(steps: readonly FlowBundleStep[], index: number): FlowBundleStep[] {
	const step = steps[index];
	if (!step) return [...steps];
	const copy = { ...structuredClone(step), id: freeStepId(steps, step.id), name: `${step.name} (copy)` } as FlowBundleStep;
	const next = [...steps];
	next.splice(index + 1, 0, copy);
	return next;
}

/** The file under `scripts/` a script step runs (`scripts/build.sh --fast` → `scripts/build.sh`), else null. */
export function scriptFileOf(step: FlowBundleStep): string | null {
	if (step.type !== "script") return null;
	const first = step.run.trim().split(/\s+/)[0] ?? "";
	return /^(\.\/)?scripts\/\S+\.\w+$/.test(first) ? first.replace(/^\.\//, "") : null;
}

/** A file the hidden toggle hides: a dot segment in its path (`.meta/runs`, `.state.json`). */
export const isHiddenPath = (path: string): boolean => path.split("/").some((seg) => seg.startsWith("."));

const TRIGGER_HANDOFF: Partial<Record<TriggerType, string>> = { schedule: "trigger time", webhook: "request body", event: "the event", tag: "the tag", files: "the new files", ping: "the ping" };

/**
 * What goes from one step to the next, for the label on the line between them (`.p-pconn-label`): the outputs of
 * step `index - 1` that step `index` reads (`{{steps.<id>.summary}}` → "summary"), else the files the earlier step
 * writes or the later one reads, else nothing. Before the first step: the run's inputs, or what its trigger brings.
 */
export function handoffLabel(flow: Pick<FlowBundle, "steps" | "inputs" | "triggers">, index: number): string {
	const next = flow.steps[index];
	if (!next) return "";
	const text = JSON.stringify(next);
	if (index === 0) {
		const used = flow.inputs.filter((i) => text.includes(`inputs.${i.name}`)).map((i) => i.label ?? i.name);
		if (used.length) return clip(used);
		if (flow.inputs.length) return clip(flow.inputs.map((i) => i.label ?? i.name));
		const t = flow.triggers.find((x) => TRIGGER_HANDOFF[x.type]);
		return t ? TRIGGER_HANDOFF[t.type]! : "";
	}
	const prev = flow.steps[index - 1]!;
	const keys = new Set<string>();
	const ref = new RegExp(`\\{\\{\\s*steps\\.${prev.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.([A-Za-z0-9_]+)`, "g");
	for (const m of text.matchAll(ref)) keys.add(m[1]!);
	if (keys.size) return clip([...keys]);
	const writes = "writes" in prev && Array.isArray(prev.writes) ? (prev.writes as string[]) : [];
	if (writes.length) return clip(writes.map((w) => w.split("/").pop()!));
	const reads = "reads" in next && Array.isArray(next.reads) ? (next.reads as string[]) : [];
	if (reads.length) return clip(reads.map((r) => r.split("/").pop()!));
	return "";
}
const clip = (parts: readonly string[]) => (parts.length > 2 ? `${parts.slice(0, 2).join(" · ")} +${parts.length - 2}` : parts.join(" · "));

/** A step's result on its card (`.p-pstep-res`): how the last or the test run went, with a note under it. */
export interface StepResult {
	tone: "ok" | "warn" | "err" | "run" | "skip";
	text: string;
	/** What went wrong or why it was skipped (`.p-pstep-out`). */
	note: string | null;
}

const SKIP_WORDS: Record<string, string> = { previous_failure: "An earlier step failed", condition: "Its condition was false", branch: "A branch went the other way", stopped: "The run was stopped" };

/** Each step's result in `run`, by step id; the step after the last outcome is running while the run is live. Pure. */
export function stepResults(run: Pick<AutomationRun, "status" | "steps" | "waitingFor"> | null, steps: readonly { id: string }[]): Record<string, StepResult> {
	if (!run) return {};
	const out: Record<string, StepResult> = {};
	for (const s of run.steps) {
		const took = s.durationMs === null ? "" : s.durationMs < 1000 ? `${Math.round(s.durationMs)} ms` : elapsedOf(s.durationMs);
		if (s.status === "passed") out[s.id] = s.health === "degraded" ? { tone: "warn", text: took || "degraded", note: "Passed, but slow or degraded" } : { tone: "ok", text: took || "passed", note: null };
		else if (s.status === "skipped") out[s.id] = { tone: "skip", text: "skipped", note: s.skipReason ? (SKIP_WORDS[s.skipReason] ?? s.skipReason) : null };
		else if (s.status === "timeout") out[s.id] = { tone: "warn", text: took ? `timed out · ${took}` : "timed out", note: s.error };
		else out[s.id] = { tone: "err", text: took || s.status, note: s.error };
	}
	if (run.status === "running" || run.status === "waiting") {
		const next = steps.find((s) => !out[s.id]);
		if (next) out[next.id] = run.status === "waiting" ? { tone: "warn", text: "waiting", note: run.waitingFor } : { tone: "run", text: "running", note: null };
	}
	return out;
}
const elapsedOf = (ms: number) => {
	const s = ms / 1000;
	if (s < 10) return `${s.toFixed(1)} s`;
	if (s < 60) return `${Math.round(s)} s`;
	const m = Math.floor(s / 60);
	const rest = Math.round(s % 60);
	return rest ? `${m} min ${String(rest).padStart(2, "0")} s` : `${m} min`;
};

/** A file of the bundle as the Files view lists it. */
export interface FlowFile {
	path: string;
	dir: boolean;
	size: number;
}

/** An open file tab's text. */
export interface FlowFileText {
	content: string | null;
	loading: boolean;
	error: string | null;
	truncated?: boolean;
}

/** The panel beside the steps: Ask Claude, or what is selected. */
export type PanelTab = "ask" | "step";

export interface FlowEditorClient {
	load(id: string): Promise<AutomationDetail>;
	create(project: string, flow: FlowBundle): Promise<SaveFlowResult>;
	save(id: string, flow: FlowBundle, baseVersion: number): Promise<SaveFlowResult>;
	files(id: string): Promise<{ object?: { projectId: string | null }; files: { path: string; dir: boolean; size: number }[] }>;
	file(id: string, path: string): Promise<{ content: string; encoding?: string; truncated?: boolean }>;
	setEnabled(id: string, enabled: boolean): Promise<unknown>;
	/** The newest runs, newest first: the steps show how the last one went. */
	runs(id: string): Promise<{ runs: AutomationRun[] }>;
	/** A test run from step `fromStep`: the steps before it are skipped. */
	runFrom(id: string, fromStep: string): Promise<AutomationRun>;
	/** Pins it to runner `runnerId`; null runs it on the project's own computer. */
	move(id: string, runnerId: string | null): Promise<unknown>;
	/** The org's runners, the project's agents and the org's login vault (null when it is hidden from you). */
	choices(org: string | null, project: string | null): Promise<FlowChoices>;
}

/** What the step panel picks from: each list empty when it could not be read. */
export interface FlowChoices {
	runners: { id: string; name: string; online: boolean }[];
	agents: { id: string; name: string; model?: string | null }[];
	/** Null: the vault is hidden from you (403). */
	logins: { id: string; label: string | null; domain: string }[] | null;
}

export const flowEditorApi: FlowEditorClient = {
	load: (id) => unwrap(api.GET("/v1/automations/{id}", { params: { path: { id } } })) as Promise<AutomationDetail>,
	create: (project, flow) => unwrap(api.POST("/v1/projects/{project}/automations", { params: { path: { project } }, body: { flow } })) as Promise<SaveFlowResult>,
	save: (id, flow, baseVersion) => unwrap(api.PUT("/v1/automations/{id}/flow", { params: { path: { id } }, body: { flow, baseVersion } })) as Promise<SaveFlowResult>,
	files: (id) => unwrap(api.GET("/v1/objects/{id}/tree", { params: { path: { id } } })),
	file: (id, path) => unwrap(api.GET("/v1/objects/{id}/file", { params: { path: { id }, query: { path } } })),
	setEnabled: (id, enabled) => unwrap(api.POST("/v1/automations/{id}/enabled", { params: { path: { id } }, body: { enabled } })),
	runs: (id) => unwrap(api.GET("/v1/automations/{id}/runs", { params: { path: { id } } })) as Promise<{ runs: AutomationRun[] }>,
	runFrom: (id, fromStep) => {
		// `fromStep` is new in RunAutomationBody: a variable, so the generated body type takes it before codegen has run.
		const body = { inputs: {}, test: true, fromStep };
		return unwrap(api.POST("/v1/automations/{id}/run", { params: { path: { id } }, body }));
	},
	move: (id, runnerId) => unwrap(api.POST("/v1/automations/{id}/move", { params: { path: { id } }, body: { runnerId } })),
	choices: async (org, project) => {
		const [runners, agents, logins] = await Promise.all([
			org ? unwrap(api.GET("/v1/orgs/{org}/runners", { params: { path: { org } } })).then((r) => r.runners.map((x) => ({ id: x.id, name: x.name, online: x.online })), () => []) : [],
			project ? unwrap(api.GET("/v1/workspaces/{ws}/agents", { params: { path: { ws: project } } })).then((r) => r.agents.map((a) => ({ id: a.id, name: a.name, model: a.model })), () => []) : [],
			org ? unwrap(api.GET("/v1/orgs/{org}/vault/logins", { params: { path: { org }, query: {} } })).then((r) => r.logins.map((l) => ({ id: l.id, label: l.label ?? null, domain: l.domain })), (e: { status?: number }) => (e?.status === 403 ? null : [])) : [],
		]);
		return { runners, agents, logins };
	},
};

const BUNDLE_WORDS: Record<SaveFlowResult["bundle"], string> = {
	written: "Saved",
	pending: "Saved; its files are written when the project's computer is online",
	offline: "Saved; the project's computer is offline, so flow.yaml is written when it is back",
	failed: "Saved, but its files could not be written",
};

export class FlowEditorState {
	/** The flow as edited; `null` until it is loaded. */
	flow = $state.raw<FlowBundle | null>(null);
	/** The automation's id (its object's) once it is saved; null for a new one. */
	id = $state<string | null>(null);
	/** The version the draft started from: what a save names as its base. */
	version = $state(0);
	loading = $state(false);
	loadError = $state<string | null>(null);
	/** The step open in the panel, or -1 for one of the flow's own sections. */
	selected = $state(0);
	section = $state<FlowSection>("flow");
	view = $state<EditorView>("steps");
	dirty = $state(false);
	saving = $state(false);
	saveError = $state<string | null>(null);
	/** What the newest save said of the bundle's files. */
	bundleNote = $state<string | null>(null);
	files = $state.raw<FlowFile[]>([]);
	filesLoading = $state(false);
	filesError = $state<string | null>(null);
	/** On: its triggers fire. Off, it runs only by hand. */
	enabled = $state(false);
	toggling = $state(false);
	/** The project the bundle is in (from its object), for Ask Claude's draft. */
	projectId = $state<string | null>(null);
	/** The tab over the editor: "steps", or the path of an open file. */
	tab = $state("steps");
	/** The files open as tabs, in order. */
	openFiles = $state.raw<string[]>([]);
	fileTexts = $state.raw<Record<string, FlowFileText>>({});
	/** Shows the bundle's dot files (`.meta`, run state) in Raw and as tabs. */
	showHidden = $state(false);
	panel = $state<PanelTab>("step");
	/** The newest run: the steps show how it went. */
	lastRun = $state.raw<AutomationRun | null>(null);
	/** The step a "Run from this step" is starting at. */
	runningFrom = $state<string | null>(null);
	/** The runner it is pinned to; null runs on the project's own computer. */
	runsOn = $state<string | null>(null);
	moving = $state(false);
	choices = $state.raw<FlowChoices>({ runners: [], agents: [], logins: [] });

	readonly problems = $derived(this.flow ? flowProblems(this.flow) : []);
	readonly step = $derived(this.flow && this.selected >= 0 ? (this.flow.steps[this.selected] ?? null) : null);

	constructor(
		private readonly target: () => { project: string | null; id: string | null },
		private readonly opts: { notify?: Notice; client?: FlowEditorClient; onsaved?: (id: string) => void; onrun?: (run: AutomationRun) => void } = {},
	) {}

	get client(): FlowEditorClient {
		return this.opts.client ?? flowEditorApi;
	}

	/** Opens the automation `target().id`, or a blank flow when there is none. */
	async load(): Promise<void> {
		const { id } = this.target();
		this.loadError = null;
		this.dirty = false;
		if (!id) {
			this.flow = blankFlow();
			this.id = null;
			this.version = 0;
			return;
		}
		this.loading = true;
		try {
			const detail = await this.client.load(id);
			this.flow = detail.flow;
			this.id = detail.id;
			this.version = detail.version;
			this.enabled = detail.enabled;
			this.runsOn = detail.runsOn;
			this.selected = 0;
			// The bundle's files (its tabs, and its project) and the last run's results, beside the flow: neither blocks it.
			void this.loadFiles();
			void this.loadLastRun();
		} catch (e) {
			this.loadError = errorText(e);
		} finally {
			this.loading = false;
		}
	}

	/** Opens a flow given whole (the design system's story). */
	open(flow: FlowBundle, id: string | null = null, version = 0): void {
		this.flow = flow;
		this.id = id;
		this.version = version;
		this.dirty = false;
	}

	#edit(change: (f: FlowBundle) => FlowBundle): void {
		if (!this.flow) return;
		this.flow = change(this.flow);
		this.dirty = true;
		this.saveError = null;
	}

	set(patch: Partial<Pick<FlowBundle, "title" | "description" | "kind" | "name">>): void {
		this.#edit((f) => ({ ...f, ...patch, ...(patch.title !== undefined && !this.id ? { name: flowNameOf(patch.title) } : {}) }));
	}

	select(index: number): void {
		this.selected = index;
		this.panel = "step";
	}

	openSection(section: FlowSection): void {
		this.selected = -1;
		this.section = section;
		this.panel = "step";
	}

	addStep(type: StepType, after = this.flow ? this.flow.steps.length - 1 : 0): void {
		this.#edit((f) => ({ ...f, steps: addStep(f.steps, type, after) }));
		this.selected = Math.min(after + 1, (this.flow?.steps.length ?? 1) - 1);
	}

	moveStep(from: number, to: number): void {
		if (!this.flow || to < 0 || to >= this.flow.steps.length) return;
		this.#edit((f) => ({ ...f, steps: moveStep(f.steps, from, to) }));
		if (this.selected === from) this.selected = to;
	}

	/** Takes a step out; the last one stays (a flow has at least one). */
	removeStep(index: number): void {
		if (!this.flow || this.flow.steps.length <= 1) return;
		this.#edit((f) => ({ ...f, steps: removeAt(f.steps, index) }));
		this.selected = Math.min(this.selected, (this.flow?.steps.length ?? 1) - 1);
	}

	updateStep(index: number, patch: Partial<FlowBundleStep>): void {
		this.#edit((f) => ({ ...f, steps: replaceAt(f.steps, index, { ...f.steps[index]!, ...patch } as FlowBundleStep) }));
	}

	addTrigger(type: TriggerType): void {
		this.#edit((f) => ({ ...f, triggers: [...f.triggers, newTrigger(type)] }));
	}
	updateTrigger(index: number, trigger: FlowTrigger): void {
		this.#edit((f) => ({ ...f, triggers: replaceAt(f.triggers, index, trigger) }));
	}
	removeTrigger(index: number): void {
		this.#edit((f) => ({ ...f, triggers: removeAt(f.triggers, index) }));
	}

	addInput(): void {
		this.#edit((f) => ({ ...f, inputs: [...f.inputs, newInput(f.inputs)] }));
	}
	updateInput(index: number, patch: Partial<ActionInput>): void {
		this.#edit((f) => ({ ...f, inputs: replaceAt(f.inputs, index, { ...f.inputs[index]!, ...patch }) }));
	}
	removeInput(index: number): void {
		this.#edit((f) => ({ ...f, inputs: removeAt(f.inputs, index) }));
	}

	/** Gives the automation a button (or changes it); `null` takes it away. */
	setButton(button: Partial<NonNullable<FlowBundle["button"]>> | null): void {
		this.#edit((f) => {
			if (!button) return { ...f, button: undefined };
			const was = f.button ?? { label: f.title, appliesTo: [], palette: true, agentTool: false };
			return { ...f, button: { ...was, ...button } };
		});
	}

	setView(view: EditorView): void {
		this.view = view;
		if (view === "files" && this.id && !this.files.length) void this.loadFiles();
	}

	async loadFiles(): Promise<void> {
		if (!this.id) return;
		this.filesLoading = true;
		this.filesError = null;
		try {
			const tree = await this.client.files(this.id);
			this.files = tree.files.map((f) => ({ path: f.path, dir: f.dir, size: f.size }));
			this.projectId = tree.object?.projectId ?? this.projectId;
			if (!this.openFiles.length && this.files.some((f) => f.path === "flow.yaml")) this.openFiles = ["flow.yaml"];
		} catch (e) {
			this.filesError = errorText(e);
		} finally {
			this.filesLoading = false;
		}
	}

	async loadLastRun(): Promise<void> {
		if (!this.id) return;
		try {
			this.lastRun = (await this.client.runs(this.id)).runs[0] ?? null;
		} catch {
			// No runs to show: the cards go without results.
		}
	}

	/** Shows run `run`'s results on the steps (a test run as it goes). */
	showRun(run: AutomationRun | null): void {
		if (run) this.lastRun = run;
	}

	/** Turns the automation on or off; it goes back when the server refuses. */
	async setEnabled(on: boolean): Promise<boolean> {
		if (!this.id || this.toggling) return false;
		const was = this.enabled;
		this.enabled = on;
		this.toggling = true;
		try {
			await this.client.setEnabled(this.id, on);
			this.opts.notify?.(on ? "Turned on: its triggers run it" : "Turned off: it runs only by hand");
			return true;
		} catch (e) {
			this.enabled = was;
			this.opts.notify?.(errorText(e), "error");
			return false;
		} finally {
			this.toggling = false;
		}
	}

	/** Save and turn on: saves the draft, then turns it on. */
	async saveAndTurnOn(): Promise<boolean> {
		if (this.dirty || !this.id) {
			if (!(await this.save())) return false;
		}
		return this.enabled ? true : this.setEnabled(true);
	}

	duplicateStep(index: number): void {
		if (!this.flow?.steps[index]) return;
		this.#edit((f) => ({ ...f, steps: duplicateStep(f.steps, index) }));
		this.selected = index + 1;
	}

	/** A test run from step `index`: the steps before it are skipped; `onrun` follows it. */
	async runFrom(index: number): Promise<AutomationRun | null> {
		const step = this.flow?.steps[index];
		if (!this.id || !step || this.runningFrom) return null;
		if (this.dirty) {
			this.opts.notify?.("Save first: a run runs the saved flow", "error");
			return null;
		}
		this.runningFrom = step.id;
		try {
			const run = await this.client.runFrom(this.id, step.id);
			this.lastRun = run;
			this.opts.notify?.(`Test run from ${step.name}: notifications post only to you`);
			this.opts.onrun?.(run);
			return run;
		} catch (e) {
			this.opts.notify?.(errorText(e), "error");
			return null;
		} finally {
			this.runningFrom = null;
		}
	}

	/** Reads what the step panel picks from (runners, agents, logins); none of it blocks the editor. */
	async loadChoices(org: string | null): Promise<void> {
		try {
			this.choices = await this.client.choices(org, this.projectId);
		} catch {
			// The vault failed some other way than hidden: the fields fall back to text.
		}
	}

	/** Runs on: pins the automation to a runner, or back to the project's computer. */
	async moveTo(runnerId: string | null): Promise<boolean> {
		if (!this.id || this.moving || runnerId === this.runsOn) return false;
		const was = this.runsOn;
		this.runsOn = runnerId;
		this.moving = true;
		try {
			await this.client.move(this.id, runnerId);
			this.opts.notify?.(runnerId ? `Runs on ${this.choices.runners.find((r) => r.id === runnerId)?.name ?? "the runner"}` : "Runs on the project's computer");
			return true;
		} catch (e) {
			this.runsOn = was;
			this.opts.notify?.(errorText(e), "error");
			return false;
		} finally {
			this.moving = false;
		}
	}

	setPanel(panel: PanelTab): void {
		this.panel = panel;
	}

	toggleHidden(): void {
		this.showHidden = !this.showHidden;
		if (!this.showHidden && isHiddenPath(this.tab)) this.tab = "steps";
	}

	/** Opens `path` as a tab (reading it the first time) and shows it; "steps" goes back to the steps. */
	selectTab(path: string): void {
		this.tab = path;
		if (path === "steps") return;
		if (!this.openFiles.includes(path)) this.openFiles = [...this.openFiles, path];
		if (this.view === "files") this.view = "steps";
		if (!this.fileTexts[path]?.content && !this.fileTexts[path]?.loading) void this.readFile(path);
	}

	closeFile(path: string): void {
		this.openFiles = this.openFiles.filter((p) => p !== path);
		if (this.tab === path) this.tab = "steps";
	}

	async readFile(path: string): Promise<void> {
		if (!this.id) return;
		this.fileTexts = { ...this.fileTexts, [path]: { content: null, loading: true, error: null } };
		try {
			const f = await this.client.file(this.id, path);
			const content = f.encoding === "base64" ? null : f.content;
			this.fileTexts = { ...this.fileTexts, [path]: { content, loading: false, error: content === null ? "A binary file: open it in Files" : null, truncated: f.truncated } };
		} catch (e) {
			this.fileTexts = { ...this.fileTexts, [path]: { content: null, loading: false, error: errorText(e) } };
		}
	}

	/** Saves the draft: a new automation in the project, or a new version over the one it was opened at. */
	async save(): Promise<boolean> {
		const flow = this.flow;
		if (!flow || this.saving) return false;
		const parsed = FlowBundle.safeParse(flow);
		if (!parsed.success) {
			this.saveError = `Fix ${this.problems.length === 1 ? "the problem" : `the ${this.problems.length} problems`} first.`;
			return false;
		}
		const { project } = this.target();
		if (!this.id && !project) {
			this.saveError = "Open a project to make an automation in.";
			return false;
		}
		this.saving = true;
		this.saveError = null;
		try {
			const r = this.id ? await this.client.save(this.id, parsed.data, this.version) : await this.client.create(project!, parsed.data);
			const fresh = !this.id;
			this.id = r.automation.id;
			this.version = r.version;
			this.flow = r.automation.flow;
			this.dirty = false;
			this.bundleNote = r.bundle === "written" ? null : `${BUNDLE_WORDS[r.bundle]}${r.problem ? `: ${r.problem}` : "."}`;
			this.fileTexts = {};
			void this.loadFiles();
			if (this.tab !== "steps") void this.readFile(this.tab);
			this.opts.notify?.(BUNDLE_WORDS[r.bundle], r.bundle === "failed" ? "error" : "default");
			if (fresh) this.opts.onsaved?.(r.automation.id);
			return true;
		} catch (e) {
			this.saveError = errorText(e);
			return false;
		} finally {
			this.saving = false;
		}
	}

	/** What `FlowEditor` takes, read now (spread in a template, so it is read again as the draft changes). */
	props(flow: FlowBundle, backHref: string | null = null) {
		return {
			flow,
			selected: this.selected,
			section: this.section,
			view: this.view,
			problems: this.problems,
			fresh: !this.id,
			dirty: this.dirty,
			saving: this.saving,
			saveError: this.saveError,
			bundleNote: this.bundleNote,
			files: this.files,
			filesLoading: this.filesLoading,
			filesError: this.filesError,
			backHref,
			enabled: this.enabled,
			toggling: this.toggling,
			tab: this.tab,
			openFiles: this.openFiles,
			fileTexts: this.fileTexts,
			showHidden: this.showHidden,
			panel: this.panel,
			results: stepResults(this.lastRun, flow.steps),
			runningFrom: this.runningFrom,
			agents: this.choices.agents.length ? this.choices.agents.map((a) => ({ value: a.name, label: a.model ? `${a.name} · ${a.model}` : a.name })) : null,
			logins: this.choices.logins ? this.choices.logins.map((l) => ({ value: l.id, label: l.label ? `${l.label} · ${l.domain}` : l.domain })) : null,
			runsOn: this.id
				? {
						value: this.runsOn ?? "",
						busy: this.moving,
						options: [{ value: "", label: "Project's computer", icon: "laptop" as const }, ...this.choices.runners.map((r) => ({ value: r.id, label: r.name, icon: "server" as const, ...(r.online ? {} : { title: `${r.name} is offline` }) }))],
						onchange: (v: string) => void this.moveTo(v || null),
					}
				: null,
			onenabled: (on: boolean) => void this.setEnabled(on),
			onsaveon: () => void this.saveAndTurnOn(),
			ontab: (path: string) => this.selectTab(path),
			onclosefile: (path: string) => this.closeFile(path),
			onhidden: () => this.toggleHidden(),
			onpanel: (tab: PanelTab) => this.setPanel(tab),
			onduplicatestep: (i: number) => this.duplicateStep(i),
			onrunfrom: (i: number) => void this.runFrom(i),
			onset: (patch: Partial<Pick<FlowBundle, "title" | "description" | "kind">>) => this.set(patch),
			onselect: (i: number) => this.select(i),
			onsection: (s: FlowSection) => this.openSection(s),
			onaddstep: (type: StepType, after: number) => this.addStep(type, after),
			onmovestep: (from: number, to: number) => this.moveStep(from, to),
			onremovestep: (i: number) => this.removeStep(i),
			onupdatestep: (i: number, patch: Partial<FlowBundleStep>) => this.updateStep(i, patch),
			onaddtrigger: (type: TriggerType) => this.addTrigger(type),
			onupdatetrigger: (i: number, t: FlowTrigger) => this.updateTrigger(i, t),
			onremovetrigger: (i: number) => this.removeTrigger(i),
			onaddinput: () => this.addInput(),
			onupdateinput: (i: number, patch: Partial<ActionInput>) => this.updateInput(i, patch),
			onremoveinput: (i: number) => this.removeInput(i),
			onbutton: (b: Partial<NonNullable<FlowBundle["button"]>> | null) => this.setButton(b),
			onview: (v: EditorView) => this.setView(v),
			onsave: () => void this.save(),
		};
	}
}
