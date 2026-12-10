/**
 * A status page's editor: the page and its components, maintenance windows and subscribers. Status pages publish no
 * live events, so the page reads again when a run finishes in the workspace (a component's state may have changed).
 */
import type { MaintenanceWindow, PatchStatusComponentBody, PatchStatusPageBody, StatusComponent, StatusPage } from "@yard/shared/contract";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { hub } from "@yard/web/lib/realtime/hub.ts";
import { fromLocalInput, toLocalInput } from "@yard/web/lib/monitors/format.ts";

export interface Subscriber {
	id: string;
	email: string;
	confirmed: boolean;
	confirmedAt: string | null;
	createdAt: string;
}

/** The maintenance form: a new window (`id` null) or one being changed. */
export interface MaintenanceDraft {
	id: string | null;
	title: string;
	body: string;
	startsAt: string;
	endsAt: string;
	componentIds: string[];
}

export class StatusPageEditorState {
	page = $state.raw<StatusPage | null>(null);
	maintenance = $state.raw<MaintenanceWindow[]>([]);
	subscribers = $state.raw<Subscriber[]>([]);
	loading = $state(true);
	missing = $state(false);

	// The details form: saved together.
	title = $state("");
	description = $state("");
	slug = $state("");
	detailsError = $state<string | null>(null);
	savingDetails = $state(false);

	newComponent = $state("");
	adding = $state(false);
	/** The maintenance form, open or not. */
	window = $state<MaintenanceDraft | null>(null);
	windowError = $state<string | null>(null);
	savingWindow = $state(false);

	#off: () => void;

	constructor(
		readonly workspaceId: string,
		readonly id: string,
		private readonly toast: (text: string, tone?: "error") => void,
	) {
		this.#off = hub.subscribe(`ws:${workspaceId}`, (event) => {
			const p = event.payload as { type?: string } | undefined;
			if (event.name === "monitor.run" && (p?.type === "monitor.run.finished" || p?.type === "monitor.cron.changed")) void this.#reloadPage();
		});
		void this.load();
	}

	destroy(): void {
		this.#off();
	}

	get dirty(): boolean {
		const p = this.page;
		return !!p && (this.title.trim() !== p.title || (this.description.trim() || null) !== (p.description ?? null) || this.slug.trim() !== p.slug);
	}

	#setPage(page: StatusPage, form = false): void {
		this.page = page;
		if (form) {
			this.title = page.title;
			this.description = page.description ?? "";
			this.slug = page.slug;
		}
	}

	async load(): Promise<void> {
		const path = { params: { path: { id: this.id } } };
		try {
			const [page, maintenance, subscribers] = await Promise.all([
				unwrap(api.GET("/v1/status-pages/{id}", path)),
				unwrap(api.GET("/v1/status-pages/{id}/maintenance", path)),
				unwrap(api.GET("/v1/status-pages/{id}/subscribers", path)).catch(() => ({ subscribers: [] })),
			]);
			this.#setPage(page as StatusPage, true);
			this.maintenance = maintenance.maintenance as MaintenanceWindow[];
			this.subscribers = subscribers.subscribers as Subscriber[];
		} catch (err) {
			if ((err as { status?: number }).status === 404) this.missing = true;
		} finally {
			this.loading = false;
		}
	}

	async #reloadPage(): Promise<void> {
		try {
			const page = (await unwrap(api.GET("/v1/status-pages/{id}", { params: { path: { id: this.id } } }))) as StatusPage;
			// Keep what is being typed in the details form.
			this.page = page;
		} catch {
			// Shown as it was.
		}
	}

	async patch(body: PatchStatusPageBody): Promise<boolean> {
		try {
			const page = (await unwrap(api.PATCH("/v1/status-pages/{id}", { params: { path: { id: this.id } }, body }))) as StatusPage;
			this.page = page;
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		}
	}

	async saveDetails(): Promise<void> {
		const p = this.page;
		if (!p || !this.title.trim()) return;
		this.savingDetails = true;
		this.detailsError = null;
		try {
			const page = (await unwrap(
				api.PATCH("/v1/status-pages/{id}", {
					params: { path: { id: this.id } },
					body: { title: this.title.trim(), description: this.description.trim() || null, ...(this.slug.trim() !== p.slug ? { slug: this.slug.trim() } : {}) },
				}),
			)) as StatusPage;
			this.#setPage(page, true);
		} catch (err) {
			this.detailsError = (err as Error).message;
		} finally {
			this.savingDetails = false;
		}
	}

	resetDetails(): void {
		if (this.page) this.#setPage(this.page, true);
		this.detailsError = null;
	}

	async remove(): Promise<boolean> {
		try {
			await unwrap(api.DELETE("/v1/status-pages/{id}", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		}
	}

	// ── Components ─────────────────────────────────────────────────────

	get components(): StatusComponent[] {
		return [...(this.page?.components ?? [])].sort((a, b) => a.position - b.position);
	}

	#replaceComponent(component: StatusComponent): void {
		if (!this.page) return;
		const exists = this.page.components.some((c) => c.id === component.id);
		this.page = { ...this.page, components: exists ? this.page.components.map((c) => (c.id === component.id ? component : c)) : [...this.page.components, component] };
	}

	async addComponent(): Promise<void> {
		const name = this.newComponent.trim();
		if (!name) return;
		this.adding = true;
		try {
			const position = Math.max(-1, ...this.components.map((c) => c.position)) + 1;
			const component = (await unwrap(api.POST("/v1/status-pages/{id}/components", { params: { path: { id: this.id } }, body: { name, position } }))) as StatusComponent;
			this.#replaceComponent(component);
			this.newComponent = "";
		} catch (err) {
			this.toast((err as Error).message, "error");
		} finally {
			this.adding = false;
		}
	}

	async patchComponent(id: string, body: PatchStatusComponentBody): Promise<void> {
		try {
			this.#replaceComponent((await unwrap(api.PATCH("/v1/status-components/{id}", { params: { path: { id } }, body }))) as StatusComponent);
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	/** Puts a component one place up or down: every component gets its index as position, so ties sort out too. */
	async move(id: string, by: -1 | 1): Promise<void> {
		const list = this.components;
		const from = list.findIndex((c) => c.id === id);
		const to = from + by;
		if (from < 0 || to < 0 || to >= list.length) return;
		const next = [...list];
		[next[from], next[to]] = [next[to]!, next[from]!];
		const changed = next.map((c, i) => ({ c, i })).filter(({ c, i }) => c.position !== i);
		if (this.page) this.page = { ...this.page, components: next.map((c, i) => ({ ...c, position: i })) };
		await Promise.all(changed.map(({ c, i }) => this.patchComponent(c.id, { position: i })));
	}

	async removeComponent(id: string): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/status-components/{id}", { params: { path: { id } } }));
			if (this.page) this.page = { ...this.page, components: this.page.components.filter((c) => c.id !== id) };
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	// ── Maintenance ────────────────────────────────────────────────────

	openWindow(existing?: MaintenanceWindow): void {
		this.windowError = null;
		if (existing) {
			this.window = { id: existing.id, title: existing.title, body: existing.body ?? "", startsAt: toLocalInput(existing.startsAt), endsAt: toLocalInput(existing.endsAt), componentIds: [...existing.componentIds] };
			return;
		}
		// The next full hour, for an hour.
		const start = new Date();
		start.setMinutes(0, 0, 0);
		start.setHours(start.getHours() + 1);
		const end = new Date(start.getTime() + 3_600_000);
		this.window = { id: null, title: "", body: "", startsAt: toLocalInput(start.toISOString()), endsAt: toLocalInput(end.toISOString()), componentIds: [] };
	}

	closeWindow(): void {
		this.window = null;
		this.windowError = null;
	}

	async saveWindow(): Promise<void> {
		const w = this.window;
		if (!w) return;
		const startsAt = fromLocalInput(w.startsAt);
		const endsAt = fromLocalInput(w.endsAt);
		if (!w.title.trim()) return void (this.windowError = "Give the window a title.");
		if (!startsAt || !endsAt) return void (this.windowError = "Set when it starts and ends.");
		if (Date.parse(endsAt) <= Date.parse(startsAt)) return void (this.windowError = "The window must end after it starts.");
		this.savingWindow = true;
		this.windowError = null;
		const body = { title: w.title.trim(), body: w.body.trim() || null, startsAt, endsAt, componentIds: w.componentIds };
		try {
			const saved = (w.id
				? await unwrap(api.PATCH("/v1/maintenance/{id}", { params: { path: { id: w.id } }, body }))
				: await unwrap(api.POST("/v1/status-pages/{id}/maintenance", { params: { path: { id: this.id } }, body }))) as MaintenanceWindow;
			this.maintenance = [saved, ...this.maintenance.filter((m) => m.id !== saved.id)].sort((a, b) => b.startsAt.localeCompare(a.startsAt));
			this.window = null;
		} catch (err) {
			this.windowError = (err as Error).message;
		} finally {
			this.savingWindow = false;
		}
	}

	async removeWindow(id: string): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/maintenance/{id}", { params: { path: { id } } }));
			this.maintenance = this.maintenance.filter((m) => m.id !== id);
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}
}
