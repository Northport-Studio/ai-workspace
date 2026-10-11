import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";
import { copyText, errorText } from "#lib/state/nav.ts";

type S = components["schemas"];
export type FeedbackEntry = S["FeedbackEntry"];
export type FeedbackForm = S["FeedbackForm"];
export type FeedbackEmailField = S["FeedbackEmailField"];
export type FeedbackConnection = S["FeedbackConnection"];
export type FeedbackView = "inbox" | "archived";

interface Host {
	workspaceId: string;
	workspaceName: string;
	canEdit: () => boolean;
	/** An instance admin: the one who may bring Yard's in-app feedback into a workspace. */
	isInstanceAdmin: () => boolean;
	toast: (text: string, tone?: "default" | "error") => void;
}

export interface FormDraft {
	title: string;
	slug: string;
	description: string;
	email: FeedbackEmailField;
	published: boolean;
}

/**
 * A workspace's Feedback page: the inbox and the archive, the hosted form's setup, and whether Yard's own in-app
 * feedback arrives here. One instance per page.
 */
export class FeedbackInbox {
	view = $state<FeedbackView>("inbox");
	entries = $state.raw<FeedbackEntry[] | null>(null);
	counts = $state({ inbox: 0, archived: 0 });
	error = $state<string | null>(null);
	/** The entry or action in flight. */
	busy = $state<string | null>(null);

	form = $state.raw<FeedbackForm | null>(null);
	yardConnected = $state(false);
	/** Instance admins only: where Yard's in-app feedback goes now. */
	connection = $state.raw<FeedbackConnection["workspace"]>(null);
	settingsLoaded = $state(false);

	/** The form dialog's fields while it is open. */
	draft = $state<FormDraft | null>(null);
	draftError = $state<string | null>(null);

	readonly #host: Host;

	constructor(host: Host) {
		this.#host = host;
	}

	get canEdit(): boolean {
		return this.#host.canEdit();
	}

	get isInstanceAdmin(): boolean {
		return this.#host.isInstanceAdmin();
	}

	/** Where an API key sends entries. */
	get apiUrl(): string {
		return `${API_URL}/v1/workspaces/${this.#host.workspaceId}/feedback`;
	}

	async start(): Promise<void> {
		await Promise.all([this.load(), this.loadSettings()]);
	}

	async load(): Promise<void> {
		const view = this.view;
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/feedback", { params: { path: { ws: this.#host.workspaceId }, query: { archived: view === "archived" ? "true" : "false" } } }));
			// A slow answer for the list that was left is dropped.
			if (view !== this.view) return;
			this.entries = found.entries as FeedbackEntry[];
			this.counts = { inbox: found.inbox, archived: found.archived };
			this.error = null;
		} catch (err) {
			if (view === this.view) this.error = errorText(err);
		}
	}

	async loadSettings(): Promise<void> {
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/feedback/settings", { params: { path: { ws: this.#host.workspaceId } } }));
			this.form = found.form;
			this.yardConnected = found.yardConnected;
			if (this.isInstanceAdmin) this.connection = (await unwrap(api.GET("/v1/admin/feedback/connection"))).workspace;
			this.settingsLoaded = true;
		} catch (err) {
			this.#host.toast(errorText(err), "error");
		}
	}

	show(view: FeedbackView): void {
		if (view === this.view) return;
		this.view = view;
		this.entries = null;
		this.error = null;
		void this.load();
	}

	async #run(key: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = key;
		try {
			await work();
			return true;
		} catch (err) {
			this.#host.toast(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	setStatus(id: string, status: FeedbackEntry["status"]): Promise<boolean> {
		return this.#run(id, async () => {
			const next = await unwrap(api.PATCH("/v1/feedback-entries/{id}", { params: { path: { id } }, body: { status } }));
			this.entries = this.entries?.map((e) => (e.id === id ? (next as FeedbackEntry) : e)) ?? null;
		});
	}

	setArchived(id: string, archived: boolean): Promise<boolean> {
		return this.#run(id, async () => {
			await unwrap(api.PATCH("/v1/feedback-entries/{id}", { params: { path: { id } }, body: { archived } }));
			this.entries = this.entries?.filter((e) => e.id !== id) ?? null;
			this.counts = { inbox: this.counts.inbox + (archived ? -1 : 1), archived: this.counts.archived + (archived ? 1 : -1) };
			this.#host.toast(archived ? "Archived" : "Moved back to the inbox");
		});
	}

	remove(id: string): Promise<boolean> {
		return this.#run(id, async () => {
			await unwrap(api.DELETE("/v1/feedback-entries/{id}", { params: { path: { id } } }));
			this.entries = this.entries?.filter((e) => e.id !== id) ?? null;
			this.counts = this.view === "inbox" ? { ...this.counts, inbox: this.counts.inbox - 1 } : { ...this.counts, archived: this.counts.archived - 1 };
			this.#host.toast("Deleted");
		});
	}

	// ── The hosted form ─────────────────────────────────────────────────
	editForm(): void {
		const form = this.form;
		this.draftError = null;
		this.draft = form ? { title: form.title, slug: form.slug, description: form.description ?? "", email: form.email, published: form.published } : { title: `${this.#host.workspaceName} feedback`, slug: "", description: "", email: "optional", published: true };
	}

	closeForm(): void {
		this.draft = null;
	}

	async saveForm(): Promise<void> {
		const draft = this.draft;
		if (!draft || this.busy) return;
		this.busy = "form";
		this.draftError = null;
		try {
			const slug = draft.slug.trim();
			const saved = await unwrap(api.PUT("/v1/workspaces/{ws}/feedback/form", { params: { path: { ws: this.#host.workspaceId } }, body: { title: draft.title.trim(), description: draft.description.trim() || null, email: draft.email, published: draft.published, ...(slug ? { slug } : {}) } }));
			if (!saved) return;
			this.form = saved;
			this.draft = null;
			this.#host.toast(saved.published ? "Form saved and published" : "Form saved as a draft");
		} catch (err) {
			this.draftError = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	async copy(text: string, what: string): Promise<void> {
		this.#host.toast((await copyText(text)) ? `Copied ${what}` : "Could not copy. Select the text and copy it yourself.", "default");
	}

	// ── Yard's in-app feedback ──────────────────────────────────────────
	connectYard(on: boolean): Promise<boolean> {
		return this.#run("connection", async () => {
			const next = await unwrap(api.PUT("/v1/admin/feedback/connection", { body: { workspaceId: on ? this.#host.workspaceId : null } }));
			this.connection = next.workspace;
			this.yardConnected = next.workspace?.id === this.#host.workspaceId;
			if (on) {
				this.#host.toast(next.imported ? `Connected. ${next.imported} from the admin inbox ${next.imported === 1 ? "was" : "were"} brought along.` : "Connected");
				await this.load();
			} else this.#host.toast("Disconnected. What already arrived stays here.");
		});
	}
}
