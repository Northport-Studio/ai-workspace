/**
 * An incident's page: the incident with its updates, its status page (for component names), the postmortem being
 * written, and the AI drafts of a brief or a postmortem with their evidence. Incidents publish no live events: the
 * page reads again when a run finishes in the workspace, and polls while a draft is being written.
 */
import { SvelteMap } from "svelte/reactivity";
import type { DraftField, Incident, IncidentDraft, IncidentDraftDetail, IncidentStatus, PatchIncidentBody, Postmortem, StatusPage } from "@yard/shared/contract";
import type { PostmortemValue } from "@yard/shared/ui";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { hub } from "@yard/web/lib/realtime/hub.ts";

const POLL_MS = 2500;

const EMPTY: PostmortemValue = { summary: null, impact: null, rootCause: null, contributingFactors: null, resolution: null, lessons: null, actionItems: [] };

/** What a refused draft request says, in words. */
function draftRefusal(err: unknown): string {
	const e = err as { code?: string; message?: string };
	switch (e.code) {
		case "agent_required":
			return "Connect an agent account (Claude Code) under Account → Agents first: drafts are written by your own agent.";
		case "agent_unsupported":
			return "Drafts are written by Claude Code: connect a Claude Code account under Account → Agents.";
		case "runner_offline":
			return "This workspace's computer is offline, so no agent can write a draft now.";
		case "workspace_not_ready":
			return "This workspace is not ready yet.";
		case "rate_limited":
			return "Too many drafts in a short time. Try again in a few minutes.";
		default:
			return e.message || "The draft could not be started.";
	}
}

export class IncidentState {
	incident = $state.raw<Incident | null>(null);
	statusPage = $state.raw<StatusPage | null>(null);
	postmortem = $state.raw<Postmortem | null>(null);
	/** The postmortem as it is being written. */
	pm = $state.raw<PostmortemValue>(EMPTY);
	pmDirty = $state(false);
	savingPm = $state(false);
	publishingPm = $state(false);
	drafts = $state.raw<IncidentDraft[]>([]);
	/** Drafts with their evidence, by id. */
	readonly details = new SvelteMap<string, IncidentDraftDetail>();
	/** The draft shown, by id. */
	openDraft = $state<string | null>(null);
	/** The fields chosen to apply, by draft id. */
	selected = $state<Record<string, DraftField[]>>({});
	/** An action on a draft under way. */
	draftBusy = $state<{ id: string; action: "review" | "apply" } | null>(null);
	requesting = $state<"brief" | "postmortem" | null>(null);
	draftError = $state<string | null>(null);
	loading = $state(true);
	missing = $state(false);

	// The update form.
	updateStatus = $state<IncidentStatus>("investigating");
	updateBody = $state("");
	posting = $state(false);
	// The title, edited in place.
	title = $state("");

	#off: () => void;
	#poll: ReturnType<typeof setTimeout> | null = null;
	#gone = false;

	constructor(
		readonly workspaceId: string,
		readonly id: string,
		private readonly toast: (text: string, tone?: "error") => void,
	) {
		this.#off = hub.subscribe(`ws:${workspaceId}`, (event) => {
			const p = event.payload as { type?: string } | undefined;
			if (event.name === "monitor.run" && p?.type === "monitor.run.finished") void this.#reloadIncident();
		});
		void this.load();
	}

	destroy(): void {
		this.#gone = true;
		this.#off();
		if (this.#poll) clearTimeout(this.#poll);
	}

	async load(): Promise<void> {
		const path = { params: { path: { id: this.id } } };
		try {
			const [incident, postmortem, drafts] = await Promise.all([
				unwrap(api.GET("/v1/incidents/{id}", path)),
				unwrap(api.GET("/v1/incidents/{id}/postmortem", path)),
				unwrap(api.GET("/v1/incidents/{id}/drafts", path)),
			]);
			this.#setIncident(incident as Incident, true);
			this.#setPostmortem(postmortem as Postmortem);
			this.#setDrafts(drafts.drafts as IncidentDraft[]);
			if (this.drafts[0]) void this.showDraft(this.drafts[0].id);
			try {
				this.statusPage = (await unwrap(api.GET("/v1/status-pages/{id}", { params: { path: { id: this.incident!.pageId } } }))) as StatusPage;
			} catch {
				// Components are named "All components" without it.
			}
		} catch (err) {
			if ((err as { status?: number }).status === 404) this.missing = true;
		} finally {
			this.loading = false;
		}
	}

	#setIncident(incident: Incident, form = false): void {
		const before = this.incident;
		this.incident = incident;
		if (form || before?.title === this.title) this.title = incident.title;
		// The update form starts at the incident's status.
		if (form || !this.updateBody) this.updateStatus = incident.status;
	}

	#setPostmortem(pm: Postmortem): void {
		this.postmortem = pm;
		this.pm = { summary: pm.summary, impact: pm.impact, rootCause: pm.rootCause, contributingFactors: pm.contributingFactors, resolution: pm.resolution, lessons: pm.lessons, actionItems: pm.actionItems.map((a) => ({ ...a })) };
		this.pmDirty = false;
	}

	async #reloadIncident(): Promise<void> {
		try {
			this.#setIncident((await unwrap(api.GET("/v1/incidents/{id}", { params: { path: { id: this.id } } }))) as Incident);
		} catch {
			// Shown as it was.
		}
	}

	async patch(body: PatchIncidentBody): Promise<boolean> {
		try {
			this.#setIncident((await unwrap(api.PATCH("/v1/incidents/{id}", { params: { path: { id: this.id } }, body }))) as Incident);
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		}
	}

	async saveTitle(): Promise<void> {
		const title = this.title.trim();
		if (!this.incident) return;
		if (!title || title === this.incident.title) return void (this.title = this.incident.title);
		await this.patch({ title });
	}

	async postUpdate(status = this.updateStatus, body = this.updateBody.trim()): Promise<void> {
		if (!body) return;
		this.posting = true;
		try {
			await unwrap(api.POST("/v1/incidents/{id}/updates", { params: { path: { id: this.id } }, body: { status, body } }));
			if (body === this.updateBody.trim()) this.updateBody = "";
			await this.#reloadIncident();
			this.updateStatus = this.incident?.status ?? status;
		} catch (err) {
			this.toast((err as Error).message, "error");
		} finally {
			this.posting = false;
		}
	}

	/** Every monitor recovered and a person agrees: resolved, with an update saying so. */
	acceptResolve(): Promise<void> {
		return this.postUpdate("resolved", "Every affected check is passing again. This incident is resolved.");
	}

	dismissResolve(): Promise<boolean> {
		return this.patch({ dismissResolveProposal: true });
	}

	async remove(): Promise<boolean> {
		try {
			await unwrap(api.DELETE("/v1/incidents/{id}", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		}
	}

	// ── Postmortem ─────────────────────────────────────────────────────

	editPostmortem(next: PostmortemValue): void {
		this.pm = next;
		this.pmDirty = true;
	}

	async savePostmortem(): Promise<boolean> {
		this.savingPm = true;
		try {
			const items = this.pm.actionItems.filter((a) => a.title.trim()).map((a) => ({ ...a, title: a.title.trim() }));
			this.#setPostmortem((await unwrap(api.PUT("/v1/incidents/{id}/postmortem", { params: { path: { id: this.id } }, body: { ...this.pm, actionItems: items } }))) as Postmortem);
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		} finally {
			this.savingPm = false;
		}
	}

	/** Saves what is typed, then publishes it on the public incident page. */
	async publishPostmortem(): Promise<void> {
		this.publishingPm = true;
		try {
			if (this.pmDirty && !(await this.savePostmortem())) return;
			this.#setPostmortem((await unwrap(api.POST("/v1/incidents/{id}/postmortem/publish", { params: { path: { id: this.id } } }))) as Postmortem);
			this.toast("The postmortem is on the public incident page.");
		} catch (err) {
			this.toast((err as Error).message, "error");
		} finally {
			this.publishingPm = false;
		}
	}

	async unpublishPostmortem(): Promise<void> {
		try {
			this.#setPostmortem((await unwrap(api.PUT("/v1/incidents/{id}/postmortem", { params: { path: { id: this.id } }, body: { published: false } }))) as Postmortem);
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	// ── AI drafts ──────────────────────────────────────────────────────

	#setDrafts(drafts: IncidentDraft[]): void {
		this.drafts = drafts;
		this.#schedulePoll();
	}

	#schedulePoll(): void {
		if (this.#poll) clearTimeout(this.#poll);
		this.#poll = null;
		if (this.#gone || !this.drafts.some((d) => d.status === "pending")) return;
		this.#poll = setTimeout(() => void this.#pollDrafts(), POLL_MS);
	}

	async #pollDrafts(): Promise<void> {
		const pending = new Set(this.drafts.filter((d) => d.status === "pending").map((d) => d.id));
		try {
			const drafts = (await unwrap(api.GET("/v1/incidents/{id}/drafts", { params: { path: { id: this.id } } }))).drafts as IncidentDraft[];
			if (this.#gone) return;
			this.drafts = drafts;
			for (const d of drafts) if (pending.has(d.id) && d.status !== "pending" && (this.details.has(d.id) || this.openDraft === d.id)) void this.loadDraft(d.id);
		} catch {
			// Tried again on the next tick.
		}
		this.#schedulePoll();
	}

	async loadDraft(id: string): Promise<void> {
		try {
			const detail = (await unwrap(api.GET("/v1/incident-drafts/{id}", { params: { path: { id } } }))) as IncidentDraftDetail;
			this.details.set(id, detail);
			this.drafts = this.drafts.map((d) => (d.id === id ? { ...d, ...withoutEvidence(detail) } : d));
		} catch {
			// The list still shows it.
		}
	}

	async showDraft(id: string): Promise<void> {
		this.openDraft = id;
		if (!this.details.has(id) || this.details.get(id)!.status === "pending") await this.loadDraft(id);
	}

	/** The draft with what was chosen: its loaded detail, or the list's row without evidence. */
	draft(id: string): IncidentDraftDetail | null {
		const detail = this.details.get(id);
		const row = this.drafts.find((d) => d.id === id);
		if (!row) return detail ?? null;
		return { ...row, evidence: detail?.evidence ?? [] };
	}

	async requestDraft(kind: "brief" | "postmortem"): Promise<void> {
		this.requesting = kind;
		this.draftError = null;
		try {
			const draft = (await unwrap(api.POST("/v1/incidents/{id}/drafts", { params: { path: { id: this.id } }, body: { kind } }))) as IncidentDraft;
			this.#setDrafts([draft, ...this.drafts.filter((d) => d.id !== draft.id)]);
			await this.showDraft(draft.id);
		} catch (err) {
			this.draftError = draftRefusal(err);
		} finally {
			this.requesting = null;
		}
	}

	select(id: string, fields: DraftField[]): void {
		this.selected = { ...this.selected, [id]: fields };
	}

	async review(id: string): Promise<void> {
		this.draftBusy = { id, action: "review" };
		try {
			await unwrap(api.POST("/v1/incident-drafts/{id}/review", { params: { path: { id } } }));
			await this.loadDraft(id);
		} catch (err) {
			this.toast((err as Error).message, "error");
		} finally {
			this.draftBusy = null;
		}
	}

	/** Copies the chosen fields into the postmortem (which stays unpublished); what is typed and unsaved is kept first. */
	async apply(id: string): Promise<void> {
		const fields = this.selected[id] ?? [];
		if (!fields.length) return;
		this.draftBusy = { id, action: "apply" };
		try {
			if (this.pmDirty && !(await this.savePostmortem())) return;
			await unwrap(api.POST("/v1/incident-drafts/{id}/apply", { params: { path: { id } }, body: { fields } }));
			this.#setPostmortem((await unwrap(api.GET("/v1/incidents/{id}/postmortem", { params: { path: { id: this.id } } }))) as Postmortem);
			await this.loadDraft(id);
			this.selected = { ...this.selected, [id]: [] };
			this.toast(`Applied ${fields.length} ${fields.length === 1 ? "field" : "fields"} to the postmortem. It is not published.`);
		} catch (err) {
			this.toast((err as Error).message, "error");
		} finally {
			this.draftBusy = null;
		}
	}
}

const withoutEvidence = (detail: IncidentDraftDetail): IncidentDraft => {
	const { evidence: _evidence, ...rest } = detail;
	return rest;
};
