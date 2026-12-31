/**
 * The system behind the mod page (`mods/[mod]/+page.svelte` and the tab components in this folder): the mod with its
 * files, drafts and history, its runs and the run picked with Yard's read of it (Report broken, inline), what it
 * keeps in its cache, and the setup and webhooks sections. Made by the page for one mod; made again for another.
 */
import type { ModDetail, ModDraftDto, ModKvList, ModRunList } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { ModSetupState } from "../mod-setup.svelte.ts";
import { ModSwitchAsk } from "../switch-ask.svelte.ts";
import { ModWebhooksState } from "../mod-webhooks.svelte.ts";
import { ReportBrokenState } from "../report-broken.svelte.ts";
import { timeAgo } from "@yard/shared";
import { MOD_TABS, pipelinesOf, type ModTab, type Pipeline } from "./mod-page.ts";

export class ModPageState {
	mod = $state.raw<ModDetail | null>(null);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	/** The draft being sent back, and the note typed for it. */
	refining = $state<string | null>(null);
	note = $state("");
	/** The file shown on the mod.json tab. */
	file = $state<string | null>(null);
	runs = $state.raw<ModRunList | null>(null);
	kv = $state.raw<ModKvList | null>(null);
	/** The run shown with its log, and Yard's read of it when it failed. */
	selectedRun = $state<string | null>(null);
	report = $state.raw<ReportBrokenState | null>(null);
	/** The setup step a fix points at: marked and scrolled to. */
	focusStep = $state<number | null>(null);
	readonly workspaceId: string;
	readonly modId: string;
	readonly projectId: string | null;
	readonly setup: ModSetupState;
	readonly webhooks: ModWebhooksState;

	constructor(workspaceId: string, modId: string, projectId: string | null = null) {
		this.workspaceId = workspaceId;
		this.modId = modId;
		this.projectId = projectId;
		this.setup = new ModSetupState(workspaceId, modId, projectId);
		this.webhooks = new ModWebhooksState(workspaceId, modId);
	}

	get #path() {
		return { ws: this.workspaceId, mod: this.modId };
	}

	get openDrafts(): ModDraftDto[] {
		return this.mod?.drafts.filter((d) => d.status === "open" || d.status === "refining") ?? [];
	}
	get decidedDrafts(): ModDraftDto[] {
		return this.mod?.drafts.filter((d) => d.status === "approved" || d.status === "rejected").slice(0, 10) ?? [];
	}
	get files(): string[] {
		return this.mod ? Object.keys(this.mod.files).sort() : [];
	}
	get pipelines(): Pipeline[] {
		return this.mod ? pipelinesOf(this.mod) : [];
	}
	/** The rules file the agent is given while the mod is on, and its text. */
	get rules(): { path: string; text: string } | null {
		const path = (this.mod?.manifest as { rules?: string } | null)?.rules;
		return path && this.mod ? { path, text: this.mod.files[path] ?? "" } : null;
	}
	/** The settings file the mod names, and the values set where it is on. */
	get settings(): { path: string | null; text: string; values: { where: string; values: Record<string, unknown> }[] } {
		const path = (this.mod?.manifest as { settings?: string } | null)?.settings ?? null;
		const values = (this.mod?.installs ?? []).filter((i) => i.settings && Object.keys(i.settings).length).map((i) => ({ where: i.scope === "project" ? `project ${i.scopeId}` : i.scope, values: i.settings! }));
		return { path, text: path ? (this.mod?.files[path] ?? "") : "", values };
	}
	/** The kv keys mod.json declares, with whose they are. */
	get declaredKv(): { key: string; scope: string }[] {
		const kv = (this.mod?.manifest as { kv?: Record<string, { scope?: string }> } | null)?.kv ?? {};
		return Object.entries(kv).map(([key, v]) => ({ key, scope: v.scope ?? "member" }));
	}
	get hasSetup(): boolean {
		const s = this.setup.setup;
		return !!s && (s.steps.length > 0 || s.oauth.length > 0);
	}
	get run() {
		return this.runs?.runs.find((r) => r.id === this.selectedRun) ?? null;
	}
	/** The tabs shown: Set up only when the mod asks for anything. */
	get tabs(): ModTab[] {
		return MOD_TABS.filter((t) => t !== "setup" || this.hasSetup);
	}
	/** The small words after a tab's name (`1 new`, `2 of 4`, `14 failed`); `warn` for one that needs a look. */
	get counts(): Partial<Record<ModTab, { text: string; warn?: boolean }>> {
		const out: Partial<Record<ModTab, { text: string; warn?: boolean }>> = {};
		const progress = this.setup.progress;
		if (this.openDrafts.length) out.overview = { text: `${this.openDrafts.length} new` };
		if (progress.total) out.setup = { text: `${progress.done} of ${progress.total}`, warn: progress.done < progress.total };
		if (this.pipelines.length) out.how = { text: String(this.pipelines.length) };
		if (this.kv?.entries.length) out.data = { text: String(this.kv.entries.length) };
		const keys = (this.setup.setup?.secrets.length ?? 0) + (this.setup.setup?.oauth.length ?? 0);
		if (this.setup.reauth?.mine.length) out.keys = { text: "Sign in again", warn: true };
		else if (keys) out.keys = { text: String(keys) };
		if (this.webhooks.hooks.length) out.webhooks = { text: String(this.webhooks.hooks.length) };
		if (this.runs?.failedToday) out.runs = { text: `${this.runs.failedToday} failed`, warn: true };
		else if (this.runs?.runs.length) out.runs = { text: String(this.runs.runs.length) };
		return out;
	}
	/** When it last ran, for the header. */
	get lastRun(): { ago: string; ok: boolean } | null {
		const newest = this.runs?.runs[0];
		return newest ? { ago: timeAgo(newest.createdAt), ok: newest.status !== "failed" } : null;
	}

	/** Loads the mod. `pending`: it is still being made, and its editor is where it is. */
	async load(): Promise<"pending" | void> {
		try {
			this.mod = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: this.#path, query: this.projectId ? { project: this.projectId } : {} } }));
			if (this.mod.pending) return "pending";
			this.file ??= this.files.includes("mod.json") ? "mod.json" : (this.files[0] ?? null);
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "This mod could not load.";
		}
	}

	/** The runs, newest first; the newest failed one is picked and read when none is. */
	async loadRuns(): Promise<void> {
		try {
			this.runs = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/runs", { params: { path: this.#path } }));
		} catch {
			this.runs = { runs: [], failedToday: 0 };
		}
		if (!this.selectedRun) {
			const first = this.runs.runs.find((r) => r.status === "failed") ?? this.runs.runs[0];
			if (first) this.selectRun(first.id);
		}
	}

	/** Shows a run's log; a failed one is read by Yard (Report broken) beside it. */
	selectRun(id: string): void {
		this.selectedRun = id;
		const run = this.runs?.runs.find((r) => r.id === id);
		this.report = run?.status === "failed" ? new ReportBrokenState(this.workspaceId, this.modId, { run: id }) : null;
		if (this.report) void this.report.send();
	}

	/** Report broken for the whole mod (no run picked): Yard reads its newest failed run, its webhooks and setup. */
	reportMod(): void {
		this.selectedRun = null;
		this.report = new ReportBrokenState(this.workspaceId, this.modId, {});
		void this.report.send();
	}

	/** Report broken for a webhook that keeps refusing: Yard reads its kept calls. */
	reportWebhook(webhook: string): void {
		this.selectedRun = null;
		this.report = new ReportBrokenState(this.workspaceId, this.modId, { webhook });
		void this.report.send();
	}

	async loadKv(): Promise<void> {
		try {
			this.kv = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/kv", { params: { path: this.#path, query: this.projectId ? { project: this.projectId } : {} } }));
		} catch {
			this.kv = { entries: [], bytes: 0 };
		}
	}

	clearKv = (scope: "member" | "project" | "org") =>
		this.#act(
			`kv:${scope}`,
			async () => {
				this.kv = await unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}/kv", { params: { path: this.#path, query: { scope, ...(this.projectId ? { project: this.projectId } : {}) } } }));
			},
			scope === "member" ? "Your cached values are cleared." : scope === "org" ? "The org's cached values are cleared." : "The project's cached values are cleared.",
			false,
		);

	async #act(key: string, run: () => Promise<unknown>, done: string, reload = true): Promise<boolean> {
		this.busy = key;
		try {
			await run();
			toasts.show(done);
			if (reload) await this.load();
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	async decide(draft: ModDraftDto, decision: "approve" | "reject" | "refine", feedback?: string): Promise<void> {
		const done = await this.#act(
			`${draft.id}:${decision}`,
			() => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/drafts/{draft}/decision", { params: { path: { ...this.#path, draft: draft.id } }, body: { decision, ...(feedback ? { feedback } : {}) } })),
			decision === "approve" ? "Approved: the change is live." : decision === "refine" ? "Sent back with your note." : "Rejected.",
		);
		if (done) {
			this.refining = null;
			this.note = "";
		}
	}

	restore = (rev: number) => this.#act(`rev:${rev}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/restore", { params: { path: this.#path }, body: { rev } })), `Version ${rev} is back, as a new version.`);
	update = () => this.#act("update", () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/update", { params: { path: this.#path } })), "The newer version is a draft to review.");
	/** The question the switch asks before leaving a mod without one it needs. */
	readonly ask = new ModSwitchAsk();
	async turn(scope: "workspace" | "user", enabled: boolean): Promise<boolean> {
		const name = this.mod?.name ?? "The mod";
		this.busy = `on:${scope}`;
		try {
			const sent = await this.ask.run(name, (extra) => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: this.#path }, body: { scope, enabled, ...extra } })));
			if (!sent) return false;
			toasts.show(`${name} is ${enabled ? "on" : "off"} ${scope === "user" ? "for you" : "here"}.`);
			await this.load();
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Removes a mod installed from GitHub. True when it is gone (the page goes back to the list). */
	async remove(): Promise<boolean> {
		const mod = this.mod;
		if (!mod) return false;
		this.busy = "remove";
		try {
			await unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}", { params: { path: this.#path } }));
			toasts.show(`${mod.name} is removed; .yard/mods.lock follows.`);
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}
