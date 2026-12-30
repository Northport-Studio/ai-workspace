/**
 * The flow editor (A58): one automation's `.flow` bundle as a draft. Its steps in order (add by type, move, remove,
 * edit the selected one), its triggers, inputs and button, checked against `FlowBundle` as it changes; saved as a
 * new automation (`POST /v1/projects/{project}/automations`) or a new version (`PUT /v1/automations/{id}/flow`,
 * naming the version it was opened at). The Files view lists the bundle's files once it is indexed. Made by the
 * `automations/new` and `automations/[automation]/edit` pages and handed to `FlowEditor`.
 */
import { FLOW_SCHEMA, FlowBundle, flowNameOf, type ActionInput, type AutomationDetail, type FlowBundleStep, type FlowTrigger, type SaveFlowResult } from "@yard/shared/contract";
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

/** A file of the bundle as the Files view lists it. */
export interface FlowFile {
	path: string;
	dir: boolean;
	size: number;
}

export interface FlowEditorClient {
	load(id: string): Promise<AutomationDetail>;
	create(project: string, flow: FlowBundle): Promise<SaveFlowResult>;
	save(id: string, flow: FlowBundle, baseVersion: number): Promise<SaveFlowResult>;
	files(id: string): Promise<{ files: { path: string; dir: boolean; size: number }[] }>;
}

export const flowEditorApi: FlowEditorClient = {
	load: (id) => unwrap(api.GET("/v1/automations/{id}", { params: { path: { id } } })) as Promise<AutomationDetail>,
	create: (project, flow) => unwrap(api.POST("/v1/projects/{project}/automations", { params: { path: { project } }, body: { flow } })) as Promise<SaveFlowResult>,
	save: (id, flow, baseVersion) => unwrap(api.PUT("/v1/automations/{id}/flow", { params: { path: { id } }, body: { flow, baseVersion } })) as Promise<SaveFlowResult>,
	files: (id) => unwrap(api.GET("/v1/objects/{id}/tree", { params: { path: { id } } })),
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

	readonly problems = $derived(this.flow ? flowProblems(this.flow) : []);
	readonly step = $derived(this.flow && this.selected >= 0 ? (this.flow.steps[this.selected] ?? null) : null);

	constructor(
		private readonly target: () => { project: string | null; id: string | null },
		private readonly opts: { notify?: Notice; client?: FlowEditorClient; onsaved?: (id: string) => void } = {},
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
			this.selected = 0;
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
	}

	openSection(section: FlowSection): void {
		this.selected = -1;
		this.section = section;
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
		} catch (e) {
			this.filesError = errorText(e);
		} finally {
			this.filesLoading = false;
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
			this.files = [];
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
