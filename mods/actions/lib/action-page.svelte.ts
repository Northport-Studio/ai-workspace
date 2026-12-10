/**
 * One action's page: the action with its manifest, its form (values, files uploaded to `uploads/`, optional agent
 * steps switched off), its runs, its versions and proposals (diffs read on demand, Apply, Discard, a test run), its
 * settings as a tool, and moving a workflow's steps (a new `action.yaml` committed as a proposal). Kept live from the
 * workspace channel: a change to the action reads it again, a run of it reads its runs again.
 */
import type { ActionDetail, ActionManifest, ActionRunSummary, ActionToolAccess, ActionVersion } from "@yard/shared/contract";
import type { ActionFieldValue } from "@yard/shared/ui";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";
import { uploadFile } from "@yard/web/lib/uploads.ts";
import { cliCommand, manifestYaml, moveStep } from "./format.ts";
import { actionsOf } from "@yard/web/lib/actions/store.svelte.ts";

export type ActionPageTab = "run" | "steps" | "tool" | "runs" | "versions";
export const ACTION_PAGE_TABS: readonly ActionPageTab[] = ["run", "steps", "tool", "runs", "versions"];

export interface ActionPageOptions {
	actionId: string;
	workspaceId: string;
	base: () => string;
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void;
	goto: (href: string) => Promise<unknown>;
	copy: (text: string) => Promise<boolean>;
}

export class ActionPageState {
	action = $state.raw<ActionDetail | null>(null);
	error = $state<string | null>(null);
	missing = $state(false);

	versions = $state.raw<ActionVersion[]>([]);
	versionsLoaded = $state(false);
	/** Diffs read, by version id; a version shown with its diff is in here. */
	diffs = $state.raw<Record<string, string>>({});
	busyVersion = $state<string | null>(null);

	runs = $state.raw<ActionRunSummary[]>([]);
	runsLoaded = $state(false);

	// ── The form ──
	values = $state<Record<string, ActionFieldValue>>({});
	/** Optional steps switched off for this run. */
	skip = $state.raw<string[]>([]);
	uploading = $state<Record<string, number>>({});
	running = $state(false);
	formError = $state<string | null>(null);

	// ── As a tool ──
	tool = $state<{ enabled: boolean; name: string; description: string; access: ActionToolAccess; projects: string[] }>({ enabled: false, name: "", description: "", access: "all", projects: [] });
	savingTool = $state(false);
	toolError = $state<string | null>(null);

	// ── Steps ──
	stepMenu = $state<{ index: number; anchor: HTMLElement; point?: { x: number; y: number } } | null>(null);
	moving = $state(false);
	discarding = $state(false);

	constructor(readonly options: ActionPageOptions) {}

	/** The manifest shown: the applied one, else the draft's. */
	readonly manifest = $derived<ActionManifest | null>(this.action?.manifest ?? this.action?.draftManifest ?? null);
	/** The newest proposal, which "Save action" applies. */
	readonly proposal = $derived(this.versions.find((v) => v.status === "proposed") ?? null);
	readonly cli = $derived(this.action ? cliCommand(this.action.toolName, this.manifest?.inputs ?? []) : "");
	get canRun(): boolean {
		return !!this.action && !!this.action.version && this.options.canEdit();
	}

	start(): () => void {
		const store = actionsOf(this.options.workspaceId);
		const stop = store.use();
		const off = store.onEvent((event) => {
			if (event.actionId !== this.options.actionId) return;
			if (event.type === "action.changed") void Promise.all([this.load(), this.loadVersions()]);
			else if (event.type === "action.run") void this.loadRuns();
		});
		void this.load();
		void this.loadVersions();
		void this.loadRuns();
		return () => {
			stop();
			off();
		};
	}

	async load(): Promise<void> {
		try {
			const action = await unwrap(api.GET("/v1/actions/{id}", { params: { path: { id: this.options.actionId } } }));
			const first = !this.action;
			this.action = action;
			this.error = null;
			if (first) this.#fillForm();
			this.tool = { enabled: action.toolEnabled, name: action.toolName, description: action.toolDescription, access: action.toolAccess, projects: [...action.toolProjects] };
		} catch (err) {
			const status = (err as { status?: number }).status;
			if (status === 404) this.missing = true;
			this.error = errorText(err);
		}
	}

	/** The form's defaults. */
	#fillForm(): void {
		const values: Record<string, ActionFieldValue> = {};
		for (const input of this.manifest?.inputs ?? []) {
			if (input.default !== undefined) values[input.name] = input.default;
			else if (input.type === "files") values[input.name] = [];
			else if (input.type === "bool") values[input.name] = false;
			else if (input.type === "choice") values[input.name] = input.options?.[0] ?? "";
		}
		this.values = values;
		this.skip = (this.manifest?.steps ?? []).filter((s) => s.optional && s.optionalInput && values[s.optionalInput] === false).map((s) => s.id);
	}

	async loadVersions(): Promise<void> {
		try {
			this.versions = (await unwrap(api.GET("/v1/actions/{id}/versions", { params: { path: { id: this.options.actionId } } }))).versions;
		} catch (err) {
			this.options.toast(`The versions could not be read: ${errorText(err)}`, "error");
		}
		this.versionsLoaded = true;
	}

	async loadRuns(): Promise<void> {
		try {
			this.runs = (await unwrap(api.GET("/v1/workspaces/{ws}/action-runs", { params: { path: { ws: this.options.workspaceId }, query: { filter: "all", action: this.options.actionId, limit: 100 } } }))).runs;
		} catch {
			// The list stays as it was; the next event reads it again.
		}
		this.runsLoaded = true;
	}

	// ── The form ──
	setValue(name: string, value: ActionFieldValue): void {
		this.values = { ...this.values, [name]: value };
		// A step switched off by a yes/no input follows it.
		for (const step of this.manifest?.steps ?? []) if (step.optionalInput === name) this.toggleStep(step.id, value === true);
	}

	toggleStep(id: string, on: boolean): void {
		this.skip = on ? this.skip.filter((s) => s !== id) : [...new Set([...this.skip, id])];
		const step = this.manifest?.steps.find((s) => s.id === id);
		if (step?.optionalInput && this.values[step.optionalInput] !== on) this.values = { ...this.values, [step.optionalInput]: on };
	}

	/** Files from this device: uploaded to `uploads/`, their paths added to the field. */
	upload(name: string, files: File[]): void {
		for (const file of files) {
			this.uploading = { ...this.uploading, [name]: (this.uploading[name] ?? 0) + 1 };
			uploadFile(this.options.workspaceId, file, { purpose: "uploads" })
				.then((made) => {
					const have = this.values[name];
					const list = Array.isArray(have) ? have : [];
					this.values = { ...this.values, [name]: [...list.filter((p) => p !== made.path), made.path] };
				})
				.catch((err) => this.options.toast(`${file.name} could not be uploaded: ${errorText(err)}`, "error"))
				.finally(() => (this.uploading = { ...this.uploading, [name]: Math.max(0, (this.uploading[name] ?? 1) - 1) }));
		}
	}

	readonly missingInputs = $derived(
		(this.manifest?.inputs ?? []).filter((input) => {
			if (!input.required) return false;
			const v = this.values[input.name];
			return v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
		}),
	);

	/** Runs the action with the form; goes to the run. `versionId` + `preview`: a test run of a proposal. */
	async run(options: { versionId?: string; preview?: boolean } = {}): Promise<void> {
		const action = this.action;
		if (!action || this.running) return;
		if (this.missingInputs.length && !options.preview) {
			this.formError = `Fill in ${this.missingInputs.map((i) => i.label ?? i.name).join(", ")} first.`;
			return;
		}
		if (Object.values(this.uploading).some((n) => n > 0)) return void (this.formError = "Wait until the files are uploaded.");
		this.formError = null;
		this.running = true;
		const inputs: Record<string, string | number | boolean | string[]> = {};
		for (const [k, v] of Object.entries(this.values)) if (v !== "") inputs[k] = v;
		try {
			const run = await unwrap(api.POST("/v1/actions/{id}/runs", { params: { path: { id: action.id } }, body: { inputs, skip: this.skip, preview: options.preview ?? false, ...(options.versionId ? { versionId: options.versionId } : {}) } }));
			await this.options.goto(`${this.options.base()}/actions/${encodeURIComponent(action.slug)}/runs/${run.id}`);
		} catch (err) {
			this.formError = errorText(err);
			this.options.toast(`${action.title} could not be started: ${errorText(err)}`, "error");
		} finally {
			this.running = false;
		}
	}

	async copyCli(): Promise<void> {
		this.options.toast((await this.options.copy(this.cli)) ? "Copied the command" : "Could not copy");
	}

	// ── Versions ──
	async toggleDiff(version: ActionVersion): Promise<void> {
		if (this.diffs[version.id] !== undefined) {
			const { [version.id]: _gone, ...rest } = this.diffs;
			this.diffs = rest;
			return;
		}
		try {
			const detail = await unwrap(api.GET("/v1/action-versions/{id}", { params: { path: { id: version.id } } }));
			this.diffs = { ...this.diffs, [version.id]: detail.diff || "No changes." };
		} catch (err) {
			this.options.toast(`The diff could not be read: ${errorText(err)}`, "error");
		}
	}

	async apply(version: ActionVersion): Promise<boolean> {
		this.busyVersion = version.id;
		try {
			const applied = await unwrap(api.POST("/v1/action-versions/{id}/apply", { params: { path: { id: version.id } } }));
			this.options.toast(`Applied as v${applied.number}. Runs in progress keep their version.`);
			await Promise.all([this.load(), this.loadVersions()]);
			void actionsOf(this.options.workspaceId).load();
			return true;
		} catch (err) {
			this.options.toast(`Not applied: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busyVersion = null;
		}
	}

	async discard(version: ActionVersion): Promise<void> {
		this.busyVersion = version.id;
		try {
			await unwrap(api.POST("/v1/action-versions/{id}/discard", { params: { path: { id: version.id } } }));
			await Promise.all([this.load(), this.loadVersions()]);
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.busyVersion = null;
		}
	}

	/** "Save action" on a draft: its newest proposal applied. */
	async saveDraft(): Promise<void> {
		if (!this.versionsLoaded) await this.loadVersions();
		const proposal = this.proposal;
		if (!proposal) return this.options.toast("Nothing to save yet: the agent has not proposed a version.", "error");
		await this.apply(proposal);
	}

	/** "Discard" on a draft: its proposal goes; a draft never applied goes with it. */
	async discardDraft(): Promise<void> {
		const action = this.action;
		if (!action) return;
		this.discarding = true;
		try {
			if (!action.version) {
				await unwrap(api.DELETE("/v1/actions/{id}", { params: { path: { id: action.id } } }));
				void actionsOf(this.options.workspaceId).load();
				this.options.toast(`Draft "${action.title}" discarded`);
				await this.options.goto(`${this.options.base()}/actions`);
				return;
			}
			if (this.proposal) await this.discard(this.proposal);
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.discarding = false;
		}
	}

	// ── As a tool ──
	async saveTool(patch: Partial<ActionPageState["tool"]>): Promise<void> {
		const action = this.action;
		if (!action) return;
		this.tool = { ...this.tool, ...patch };
		if (this.tool.name && !/^[a-z][a-z0-9_]*$/.test(this.tool.name)) return void (this.toolError = "Use lowercase letters, digits and underscores, starting with a letter.");
		this.toolError = null;
		this.savingTool = true;
		try {
			this.action = await unwrap(
				api.PATCH("/v1/actions/{id}", {
					params: { path: { id: action.id } },
					body: { toolEnabled: this.tool.enabled, ...(this.tool.name ? { toolName: this.tool.name } : {}), toolDescription: this.tool.description, toolAccess: this.tool.access, toolProjects: this.tool.projects },
				}),
			);
		} catch (err) {
			this.toolError = errorText(err);
		} finally {
			this.savingTool = false;
		}
	}

	// ── Steps ──
	/** Moves a step up (-1) or down (+1): the manifest with the new order is committed as a proposal. */
	async moveStep(index: number, by: number): Promise<void> {
		const action = this.action;
		const manifest = this.manifest;
		if (!action || !manifest || this.moving) return;
		const steps = moveStep(manifest.steps, index, by);
		if (steps.every((s, i) => s === manifest.steps[i])) return;
		this.moving = true;
		try {
			if (!this.versionsLoaded) await this.loadVersions();
			const prefix = `edit/${action.slug}-`;
			const branch = `${prefix}${this.versions.filter((v) => v.branch.startsWith(prefix)).length + 1}`;
			const moved = manifest.steps[index]!;
			const version = await unwrap(
				api.POST("/v1/actions/{id}/commit", { params: { path: { id: action.id } }, body: { branch, files: [{ path: "action.yaml", content: manifestYaml({ ...manifest, steps }) }], message: `Move "${moved.name}" ${by < 0 ? "up" : "down"}`, propose: true } }),
			);
			await this.loadVersions();
			this.options.toast(`Saved as a proposed version on ${version.branch}`, "default", { label: "Apply", run: () => void this.apply(version) });
		} catch (err) {
			this.options.toast(`The step could not be moved: ${errorText(err)}`, "error");
		} finally {
			this.moving = false;
		}
	}
}
