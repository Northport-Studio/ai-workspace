/**
 * The Actions page: its tabs (All, Workflows, Actions, Drafts, Runs, Tools & files, Secrets; the tab is in the address),
 * the list's filters, the Runs tab's filters and counts, the describe box (a composer: what is described becomes a draft
 * action the agent writes) and what a row's menu does (run, duplicate, pause, archive, delete…).
 */
import { ACTION_DESCRIBE_MAX, type ActionRunSummary, type ActionSummary } from "@yard/shared/contract";
import type { PasteTextRule } from "@yard/shared";
import { pasteTextRule } from "@yard/web/lib/chat/paste-text.ts";
import type { ComposerAttachment, ComposerChip, WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";
import { contextFields, sendContext } from "@yard/web/lib/chat/send-context.ts";
import { uploadFile } from "@yard/web/lib/uploads.ts";
import { titleOf } from "./format.ts";
import { actionHref } from "./rows.ts";
import { actionsOf, type WorkspaceActions } from "@yard/web/lib/actions/store.svelte.ts";

export const ACTION_TABS = ["all", "workflows", "actions", "drafts", "runs", "tools", "secrets"] as const;
export type ActionsTab = (typeof ACTION_TABS)[number];
export type ActionFilter = "any" | "script" | "agent" | "tool";
export type RunFilter = "all" | "waiting" | "failed" | "agents" | "mine";

export const parseActionsTab = (value: string | null): ActionsTab => (ACTION_TABS as readonly string[]).includes(value ?? "") ? (value as ActionsTab) : "all";

export interface ActionsPageOptions {
	workspaceId: string;
	base: () => string;
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void;
	goto: (href: string) => Promise<unknown>;
	copy: (text: string) => Promise<boolean>;
	/** Puts words in the page's chat for the person to finish ("Ask an agent to change it"). */
	askAgent: (action: ActionSummary, text: string) => void;
	/** The workspace's organization, for the runners the describe box offers. */
	orgId?: () => string | null | undefined;
}

/** A file attached to the description: uploaded to `uploads/`, named by its path in the text. */
interface Attached extends ComposerAttachment {
	path?: string;
}

export class ActionsPageState {
	get store(): WorkspaceActions {
		return actionsOf(this.options.workspaceId);
	}
	query = $state("");
	filter = $state<ActionFilter>("any");

	// ── Runs ──
	runFilter = $state<RunFilter>("all");
	runQuery = $state("");
	runs = $state.raw<ActionRunSummary[]>([]);
	runsLoaded = $state(false);
	runsError = $state<string | null>(null);
	counts = $state<{ waiting: number; failed: number }>({ waiting: 0, failed: 0 });

	// ── Describe ──
	draft = $state("");
	refs = $state.raw<WorkRef[]>([]);
	attached = $state.raw<Attached[]>([]);
	sending = $state(false);
	/** Who builds what is described ("" = the workspace's rules) and where its runs start ("" = the workspace's runner). */
	agentId = $state("");
	runnerId = $state("");
	agentOptions = $state.raw<{ value: string; label: string }[]>([{ value: "", label: "Agent: the workspace's rules" }]);
	runnerOptions = $state.raw<{ value: string; label: string }[]>([{ value: "", label: "Computer: the workspace's" }]);

	/** The agents and runners the describe box offers; best effort (the defaults stay when they cannot be read). */
	async loadPickers(): Promise<void> {
		try {
			const { agents } = await unwrap(api.GET("/v1/workspaces/{ws}/agents", { params: { path: { ws: this.options.workspaceId } } }));
			this.agentOptions = [{ value: "", label: "Agent: the workspace's rules" }, ...agents.filter((a) => a.enabled).map((a) => ({ value: a.id, label: `Agent: ${a.name}` }))];
		} catch {
			// the rules pick one
		}
		const org = this.options.orgId?.();
		if (!org) return;
		try {
			const { runners } = await unwrap(api.GET("/v1/orgs/{org}/runners", { params: { path: { org } } }));
			this.runnerOptions = [{ value: "", label: "Computer: the workspace's" }, ...runners.map((r) => ({ value: r.id, label: `Computer: ${r.name}` }))];
		} catch {
			// the workspace's runner
		}
	}

	// ── A row's menu ──
	menu = $state<{ id: string; anchor: HTMLElement; point?: { x: number; y: number } } | null>(null);
	deleting = $state<ActionSummary | null>(null);
	busy = $state(false);

	constructor(readonly options: ActionsPageOptions) {
		// Make the workspace's store here, not first inside `visible`'s `$derived`: state made inside a derived is not
		// tracked by it, so the list read later would never show (the page opened by its address listed nothing).
		actionsOf(options.workspaceId);
	}

	/** Keeps the list live and reads the runs when they change; what an `$effect` returns stops it. */
	start(): () => void {
		const stop = this.store.use();
		const off = this.store.onEvent((event) => {
			if (event.type === "action.run" || event.type === "action.changed") this.#soonRuns();
		});
		void this.loadCounts();
		if (this.options.canEdit()) void this.loadPickers();
		return () => {
			stop();
			off();
		};
	}

	#timer: ReturnType<typeof setTimeout> | null = null;
	#soonRuns(): void {
		if (this.#timer) return;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			if (this.runsLoaded) void this.loadRuns();
			void this.loadCounts();
		}, 300);
	}

	// ── The list ──
	readonly visible = $derived(this.store.actions.filter((a) => !a.archivedAt));
	readonly tabCounts = $derived({
		all: this.visible.length,
		workflows: this.visible.filter((a) => a.kind === "workflow").length,
		actions: this.visible.filter((a) => a.kind === "action").length,
		drafts: this.visible.filter((a) => a.draft).length,
	});

	rows(tab: ActionsTab): ActionSummary[] {
		const needle = this.query.trim().toLowerCase();
		return this.visible.filter((a) => {
			if (tab === "workflows" && a.kind !== "workflow") return false;
			if (tab === "actions" && a.kind !== "action") return false;
			if (tab === "drafts" && !a.draft) return false;
			if (this.filter === "script" && a.agentSteps > 0) return false;
			if (this.filter === "agent" && a.agentSteps === 0) return false;
			if (this.filter === "tool" && !a.toolEnabled) return false;
			return !needle || a.title.toLowerCase().includes(needle) || a.description.toLowerCase().includes(needle) || a.slug.includes(needle);
		});
	}

	// ── Runs ──
	async loadRuns(): Promise<void> {
		try {
			this.runs = (await unwrap(api.GET("/v1/workspaces/{ws}/action-runs", { params: { path: { ws: this.options.workspaceId }, query: { filter: this.runFilter, limit: 100 } } }))).runs;
			this.runsError = null;
		} catch (err) {
			this.runsError = errorText(err);
		}
		this.runsLoaded = true;
	}

	async loadCounts(): Promise<void> {
		const count = async (filter: "waiting" | "failed") => {
			try {
				return (await unwrap(api.GET("/v1/workspaces/{ws}/action-runs", { params: { path: { ws: this.options.workspaceId }, query: { filter, limit: 100 } } }))).runs.length;
			} catch {
				return 0;
			}
		};
		const [waiting, failed] = await Promise.all([count("waiting"), count("failed")]);
		this.counts = { waiting, failed };
	}

	setRunFilter(filter: RunFilter): void {
		this.runFilter = filter;
		void this.loadRuns();
	}

	readonly shownRuns = $derived.by(() => {
		const needle = this.runQuery.trim().toLowerCase();
		return needle ? this.runs.filter((r) => `${r.actionTitle} ${r.label ?? ""} ${r.startedByName ?? ""} ${r.caller?.title ?? ""}`.toLowerCase().includes(needle)) : this.runs;
	});

	// ── Describe ──
	readonly chips = $derived<ComposerChip[]>(this.refs.map((ref) => ({ id: `${ref.kind}:${ref.id}`, label: ref.label })));
	readonly attachments = $derived<ComposerAttachment[]>(this.attached.map(({ path: _path, ...rest }) => rest));

	addRefs(refs: WorkRef[]): void {
		const known = new Set(this.refs.map((r) => `${r.kind}:${r.id}`));
		this.refs = [...this.refs, ...refs.filter((r) => !known.has(`${r.kind}:${r.id}`))];
	}

	removeChip(id: string): void {
		this.refs = this.refs.filter((r) => `${r.kind}:${r.id}` !== id);
	}

	/** Long pasted text goes in as a file: at the person's threshold, or past what a description may hold. */
	get pasteText(): PasteTextRule {
		return pasteTextRule(ACTION_DESCRIBE_MAX);
	}

	attach(files: File[]): void {
		for (const file of files) {
			const id = `${Date.now()}-${Math.random().toString(36).slice(2)}-${file.name}`;
			this.attached = [...this.attached, { id, name: file.name, progress: 0 }];
			const set = (patch: Partial<Attached>) => (this.attached = this.attached.map((a) => (a.id === id ? { ...a, ...patch } : a)));
			uploadFile(this.options.workspaceId, file, { purpose: "uploads", onProgress: (progress) => set({ progress }) })
				.then((made) => set({ progress: undefined, path: made.path }))
				.catch((err) => set({ progress: undefined, error: errorText(err) }));
		}
	}

	removeAttachment(id: string): void {
		this.attached = this.attached.filter((a) => a.id !== id);
	}

	/** The description as the agent reads it: the text, then the context as paths and names. */
	describeText(): string {
		const lines = [this.draft.trim()];
		const context = [
			...this.attached.filter((a) => a.path).map((a) => `- ${a.path}`),
			...this.refs.map((ref) => `- ${ref.kind === "file" ? (ref.path ?? ref.id) : ref.kind === "action" ? `actions/${ref.id}` : `${ref.kind}: ${ref.label}${ref.path ? ` (${ref.path})` : ""}`} `.trimEnd()),
		];
		if (context.length) lines.push("", "Context:", ...context);
		return lines.join("\n");
	}

	readonly uploading = $derived(this.attached.some((a) => a.progress !== undefined));

	/** Sends the description: a draft action is made with it, and its page opens. */
	async describe(): Promise<void> {
		const text = this.draft.trim();
		if (!text || this.sending) return;
		if (this.uploading) return this.options.toast("Wait until the files are uploaded.");
		this.sending = true;
		try {
			const made = await unwrap(api.POST("/v1/workspaces/{ws}/actions", { params: { path: { ws: this.options.workspaceId } }, body: { title: titleOf(text), kind: "action", files: [], describe: this.describeText(), ...contextFields(sendContext(this.refs, this.attached.flatMap((a) => (a.path ? [a.path] : [])))), ...(this.agentId ? { agentId: this.agentId } : {}), ...(this.runnerId ? { runnerId: this.runnerId } : {}) } }));
			this.draft = "";
			this.refs = [];
			this.attached = [];
			void this.store.load();
			await this.options.goto(actionHref(this.options.base(), made));
		} catch (err) {
			this.options.toast(`The action could not be made: ${errorText(err)}`, "error");
		} finally {
			this.sending = false;
		}
	}

	/** "New script": an empty action, opened in the editor. */
	async newScript(): Promise<void> {
		if (this.sending) return;
		this.sending = true;
		try {
			const made = await unwrap(api.POST("/v1/workspaces/{ws}/actions", { params: { path: { ws: this.options.workspaceId } }, body: { title: "New script", kind: "action", files: [] } }));
			void this.store.load();
			await this.options.goto(`${actionHref(this.options.base(), made)}/edit`);
		} catch (err) {
			this.options.toast(`The script could not be made: ${errorText(err)}`, "error");
		} finally {
			this.sending = false;
		}
	}

	// ── What a row does ──
	/** Run: at once when the form needs nothing; else its form. */
	async run(action: ActionSummary): Promise<void> {
		const base = this.options.base();
		if (action.inputs.some((input) => input.required && input.default === undefined)) return void this.options.goto(actionHref(base, action, "run"));
		try {
			const run = await unwrap(api.POST("/v1/actions/{id}/runs", { params: { path: { id: action.id } }, body: { inputs: {}, skip: [], preview: false } }));
			await this.options.goto(`${actionHref(base, action)}/runs/${run.id}`);
		} catch (err) {
			this.options.toast(`${action.title} could not be started: ${errorText(err)}`, "error");
		}
	}

	async duplicate(action: ActionSummary): Promise<void> {
		try {
			const made = await unwrap(api.POST("/v1/actions/{id}/duplicate", { params: { path: { id: action.id } } }));
			void this.store.load();
			this.options.toast(`Duplicated as "${made.title}"`, "default", { label: "Open", run: () => void this.options.goto(actionHref(this.options.base(), made)) });
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	async copyToolName(action: ActionSummary): Promise<void> {
		this.options.toast((await this.options.copy(action.toolName)) ? `Copied ${action.toolName}` : "Could not copy", "default");
	}

	async pause(action: ActionSummary, paused: boolean): Promise<void> {
		try {
			await unwrap(api.POST("/v1/actions/{id}/pause", { params: { path: { id: action.id } }, body: { paused } }));
			void this.store.load();
			this.options.toast(paused ? `Triggers of ${action.title} paused; it still runs by hand` : `Triggers of ${action.title} resumed`);
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	async archive(action: ActionSummary): Promise<void> {
		try {
			await unwrap(api.POST("/v1/actions/{id}/archive", { params: { path: { id: action.id } }, body: { archived: true } }));
			void this.store.load();
			this.options.toast(`${action.title} archived`, "default", { label: "Undo", run: () => void api.POST("/v1/actions/{id}/archive", { params: { path: { id: action.id } }, body: { archived: false } }).then(() => this.store.load()) });
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	async remove(): Promise<void> {
		const action = this.deleting;
		if (!action) return;
		this.busy = true;
		try {
			await unwrap(api.DELETE("/v1/actions/{id}", { params: { path: { id: action.id } } }));
			this.deleting = null;
			void this.store.load();
			this.options.toast(`${action.title} deleted`);
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.busy = false;
		}
	}

	/** The ⋯ menu's items for an action, in the order the design has them. */
	menuItems(action: ActionSummary): { id: string; label: string; hint?: string; tone?: "danger"; divider?: boolean; disabled?: boolean; run: () => void }[] {
		const base = this.options.base();
		const edit = this.options.canEdit();
		const go = (href: string) => () => void this.options.goto(href);
		const paused = !!action.pausedAt;
		return [
			{ id: "run", label: "Run", disabled: !edit || (action.draft && !action.version), run: () => void this.run(action) },
			{ id: "inputs", label: "Run with inputs…", disabled: action.draft && !action.version, run: go(actionHref(base, action, "run")) },
			{ id: "edit", label: "Edit script", hint: "E", disabled: !edit, run: go(`${actionHref(base, action)}/edit`) },
			{ id: "ask", label: "Ask an agent to change it", disabled: !edit, run: () => this.options.askAgent(action, `Change "${action.title}" (actions/${action.slug}/) so that `) },
			{ id: "duplicate", label: "Duplicate", divider: true, disabled: !edit, run: () => void this.duplicate(action) },
			{ id: "tool", label: "Copy tool name", run: () => void this.copyToolName(action) },
			{ id: "pause", label: paused ? "Resume triggers" : "Pause triggers", disabled: !edit || !action.triggers.some((t) => t.kind !== "manual"), run: () => void this.pause(action, !paused) },
			{ id: "history", label: "Version history", divider: true, run: go(actionHref(base, action, "versions")) },
			{ id: "archive", label: "Archive", divider: true, disabled: !edit, run: () => void this.archive(action) },
			{ id: "delete", label: "Delete…", tone: "danger", disabled: !edit, run: () => (this.deleting = action) },
		];
	}
}
