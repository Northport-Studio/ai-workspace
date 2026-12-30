/**
 * A status page's incidents (A63): the list, the open incident with its timeline of updates, and its postmortem as it
 * is being written. Made by the Status page and handed to `IncidentTimeline` and `PostmortemEditor`. The AI drafts
 * of a brief or postmortem stay on the incident's own page for now.
 */
import type { Incident, IncidentImpact, IncidentStatus, Postmortem } from "@yard/shared/contract";
import type { PostmortemValue } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export const EMPTY_POSTMORTEM: PostmortemValue = { summary: null, impact: null, rootCause: null, contributingFactors: null, resolution: null, lessons: null, actionItems: [] };

/** The postmortem's fields as the editor edits them. */
export function postmortemValue(pm: Postmortem): PostmortemValue {
	return { summary: pm.summary, impact: pm.impact, rootCause: pm.rootCause, contributingFactors: pm.contributingFactors, resolution: pm.resolution, lessons: pm.lessons, actionItems: pm.actionItems.map((a) => ({ ...a })) };
}

/** The update form: the status it moves the incident to and what it says. */
export interface UpdateDraft {
	status: IncidentStatus;
	body: string;
}

/** The new-incident form. */
export interface IncidentDraftForm {
	title: string;
	body: string;
	impact: IncidentImpact;
	componentIds: string[];
	published: boolean;
}

export class IncidentsState {
	incidents = $state.raw<Incident[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);

	incident = $state.raw<Incident | null>(null);
	postmortem = $state.raw<Postmortem | null>(null);
	/** The postmortem as it is being written. */
	pm = $state.raw<PostmortemValue>(EMPTY_POSTMORTEM);
	pmDirty = $state(false);
	update = $state<UpdateDraft>({ status: "investigating", body: "" });
	/** The new-incident form, open or not. */
	form = $state<IncidentDraftForm | null>(null);

	constructor(
		private readonly page: () => string | null,
		private readonly notify: (text: string, tone?: "default" | "error") => void = () => {},
	) {}

	get open(): Incident[] {
		return this.incidents.filter((i) => i.status !== "resolved");
	}

	get resolved(): Incident[] {
		return this.incidents.filter((i) => i.status === "resolved");
	}

	async load(): Promise<void> {
		const id = this.page();
		if (!id) return;
		try {
			this.incidents = (await unwrap(api.GET("/v1/status-pages/{id}/incidents", { params: { path: { id } } }))).incidents as Incident[];
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async #act<T>(key: string, run: () => Promise<T>): Promise<T | null> {
		this.busy = key;
		try {
			return await run();
		} catch (err) {
			this.notify(errorText(err), "error");
			return null;
		} finally {
			this.busy = null;
		}
	}

	#setIncident(incident: Incident): void {
		this.incident = incident;
		this.incidents = this.incidents.some((i) => i.id === incident.id) ? this.incidents.map((i) => (i.id === incident.id ? incident : i)) : [incident, ...this.incidents];
		if (!this.update.body) this.update = { status: incident.status, body: "" };
	}

	#setPostmortem(pm: Postmortem): void {
		this.postmortem = pm;
		this.pm = postmortemValue(pm);
		this.pmDirty = false;
	}

	async select(id: string | null): Promise<void> {
		if (!id) {
			this.incident = null;
			this.postmortem = null;
			return;
		}
		this.incident = this.incidents.find((i) => i.id === id) ?? null;
		this.update = { status: this.incident?.status ?? "investigating", body: "" };
		const path = { params: { path: { id } } };
		const got = await this.#act("open", () => Promise.all([unwrap(api.GET("/v1/incidents/{id}", path)), unwrap(api.GET("/v1/incidents/{id}/postmortem", path))]));
		if (!got) return;
		this.#setIncident(got[0] as Incident);
		this.#setPostmortem(got[1] as Postmortem);
	}

	openForm(): void {
		this.form = { title: "", body: "", impact: "minor", componentIds: [], published: true };
	}

	editForm(patch: Partial<IncidentDraftForm>): void {
		if (this.form) this.form = { ...this.form, ...patch };
	}

	closeForm(): void {
		this.form = null;
	}

	/** Reports the incident on the page (emailing subscribers when published); its id, or null when refused. */
	async report(): Promise<string | null> {
		const id = this.page();
		const f = this.form;
		if (!id || !f || !f.title.trim() || !f.body.trim()) return null;
		const incident = await this.#act("report", async () => (await unwrap(api.POST("/v1/status-pages/{id}/incidents", { params: { path: { id } }, body: { title: f.title.trim(), body: f.body.trim(), impact: f.impact, componentIds: f.componentIds, published: f.published } }))) as Incident);
		if (!incident) return null;
		this.form = null;
		this.#setIncident(incident);
		return incident.id;
	}

	editUpdate(patch: Partial<UpdateDraft>): void {
		this.update = { ...this.update, ...patch };
	}

	async postUpdate(): Promise<void> {
		const id = this.incident?.id;
		const { status, body } = this.update;
		if (!id || !body.trim()) return;
		const ok = await this.#act("update", () => unwrap(api.POST("/v1/incidents/{id}/updates", { params: { path: { id } }, body: { status, body: body.trim() } })));
		if (!ok) return;
		this.update = { status, body: "" };
		const incident = await this.#act("open", async () => (await unwrap(api.GET("/v1/incidents/{id}", { params: { path: { id } } }))) as Incident);
		if (incident) this.#setIncident(incident);
	}

	async publish(published: boolean): Promise<void> {
		const id = this.incident?.id;
		if (!id) return;
		const incident = await this.#act("publish", async () => (await unwrap(api.PATCH("/v1/incidents/{id}", { params: { path: { id } }, body: { published } }))) as Incident);
		if (incident) this.#setIncident(incident);
	}

	// ── Postmortem ─────────────────────────────────────────────────────

	editPostmortem(next: PostmortemValue): void {
		this.pm = next;
		this.pmDirty = true;
	}

	async savePostmortem(): Promise<boolean> {
		const id = this.incident?.id;
		if (!id) return false;
		const items = this.pm.actionItems.filter((a) => a.title.trim()).map((a) => ({ ...a, title: a.title.trim() }));
		const pm = await this.#act("pm", async () => (await unwrap(api.PUT("/v1/incidents/{id}/postmortem", { params: { path: { id } }, body: { ...this.pm, actionItems: items } }))) as Postmortem);
		if (pm) this.#setPostmortem(pm);
		return !!pm;
	}

	/** Saves what is typed, then shows it on the public incident page. */
	async publishPostmortem(): Promise<void> {
		const id = this.incident?.id;
		if (!id || (this.pmDirty && !(await this.savePostmortem()))) return;
		const pm = await this.#act("pm", async () => (await unwrap(api.POST("/v1/incidents/{id}/postmortem/publish", { params: { path: { id } } }))) as Postmortem);
		if (!pm) return;
		this.#setPostmortem(pm);
		this.notify("The postmortem is on the public incident page.");
	}

	async unpublishPostmortem(): Promise<void> {
		const id = this.incident?.id;
		if (!id) return;
		const pm = await this.#act("pm", async () => (await unwrap(api.PUT("/v1/incidents/{id}/postmortem", { params: { path: { id } }, body: { published: false } }))) as Postmortem);
		if (pm) this.#setPostmortem(pm);
	}
}
