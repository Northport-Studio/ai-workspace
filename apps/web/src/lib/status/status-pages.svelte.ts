/**
 * A project's status pages (A63), part of Automations: the pages, the open one with its components, maintenance
 * windows and subscribers, and the project's health checks and heartbeats a component can be made of. A component
 * shows the worst of its members: automations with a `health` block (`automationIds`), heartbeats, and the old
 * flows and cron monitors until cut-over. Made by the Status page and handed to the stateless views.
 */
import type { CreateStatusComponentBody, HealthCheckView, HealthOverview, HeartbeatView, MaintenanceWindow, PatchStatusComponentBody, PatchStatusPageBody, StatusComponent, StatusPage } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { fromLocalInput, toLocalInput } from "#lib/monitors/format.ts";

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

/** Something a component can show: a health check or a heartbeat, by where it lives. */
export interface HealthMember {
	id: string;
	kind: "automation" | "flow" | "cron";
	title: string;
	health: HealthCheckView["health"];
	/** The component its health block names, if any. */
	component: string | null;
}

/** The project's checks and heartbeats as members: what "Add health checks" groups, and what a component picks from. */
export function healthMembers(checks: readonly HealthCheckView[], heartbeats: readonly HeartbeatView[]): HealthMember[] {
	return [
		...checks.map((c) => ({ id: c.id, kind: c.source === "flow" ? ("flow" as const) : ("automation" as const), title: c.title, health: c.health, component: c.component ?? null })),
		...heartbeats.map((h) => ({ id: h.id, kind: h.source === "cron" ? ("cron" as const) : ("automation" as const), title: h.title, health: h.health, component: null })),
	];
}

/** A component's members by kind, as the API takes them. */
export function memberIds(members: readonly HealthMember[]): Pick<CreateStatusComponentBody, "automationIds" | "flowIds" | "cronIds"> {
	return {
		automationIds: members.filter((m) => m.kind === "automation").map((m) => m.id),
		flowIds: members.filter((m) => m.kind === "flow").map((m) => m.id),
		cronIds: members.filter((m) => m.kind === "cron").map((m) => m.id),
	};
}

/** The ids a component already shows, of every kind. */
export function componentMemberIds(c: Pick<StatusComponent, "automationIds" | "flowIds" | "cronIds">): Set<string> {
	return new Set([...(c.automationIds ?? []), ...c.flowIds, ...c.cronIds]);
}

/**
 * "Add health checks": the members no component shows yet, grouped into components by the name their health block
 * gives (`component:`), else one component each named after the check. A group whose name a component already has
 * joins that component.
 */
export function planHealthComponents(members: readonly HealthMember[], components: readonly StatusComponent[]): { name: string; members: HealthMember[]; existing: StatusComponent | null }[] {
	const shown = new Set(components.flatMap((c) => [...componentMemberIds(c)]));
	const groups = new Map<string, HealthMember[]>();
	for (const m of members) {
		if (shown.has(m.id)) continue;
		const name = (m.component ?? m.title).trim() || m.title;
		groups.set(name, [...(groups.get(name) ?? []), m]);
	}
	return [...groups].map(([name, list]) => ({ name, members: list, existing: components.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null }));
}

export class StatusPagesState {
	pages = $state.raw<StatusPage[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);

	/** The open page and what it holds. */
	page = $state.raw<StatusPage | null>(null);
	maintenance = $state.raw<MaintenanceWindow[]>([]);
	subscribers = $state.raw<Subscriber[]>([]);
	pageError = $state<string | null>(null);

	/** The project's checks and heartbeats, for components. */
	members = $state.raw<HealthMember[]>([]);

	/** The new-page form. */
	newTitle = $state("");
	newComponent = $state("");
	/** The maintenance form, open or not. */
	window = $state<MaintenanceDraft | null>(null);
	windowError = $state<string | null>(null);

	constructor(
		private readonly project: () => string | null,
		private readonly notify: (text: string, tone?: "default" | "error") => void = () => {},
	) {}

	get components(): StatusComponent[] {
		return [...(this.page?.components ?? [])].sort((a, b) => a.position - b.position);
	}

	/** What "Add health checks" would add now; empty when every check is on a component. */
	get plan(): ReturnType<typeof planHealthComponents> {
		return planHealthComponents(this.members, this.components);
	}

	async load(): Promise<void> {
		const ws = this.project();
		if (!ws) return;
		try {
			const [list, health] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/status-pages", { params: { path: { ws } } })),
				unwrap(api.GET("/v1/projects/{project}/automations/health", { params: { path: { project: ws } } })).catch(() => null),
			]);
			this.pages = list.pages as StatusPage[];
			if (health) {
				const h = health as HealthOverview;
				this.members = healthMembers(h.checks, h.heartbeats);
			}
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async open(id: string | null): Promise<void> {
		if (!id) {
			this.page = null;
			return;
		}
		if (this.page?.id !== id) this.page = this.pages.find((p) => p.id === id) ?? null;
		const path = { params: { path: { id } } };
		try {
			const [page, maintenance, subscribers] = await Promise.all([
				unwrap(api.GET("/v1/status-pages/{id}", path)),
				unwrap(api.GET("/v1/status-pages/{id}/maintenance", path)),
				unwrap(api.GET("/v1/status-pages/{id}/subscribers", path)).catch(() => ({ subscribers: [] })),
			]);
			this.#setPage(page as StatusPage);
			this.maintenance = maintenance.maintenance as MaintenanceWindow[];
			this.subscribers = subscribers.subscribers as Subscriber[];
			this.pageError = null;
		} catch (err) {
			this.pageError = errorText(err);
		}
	}

	#setPage(page: StatusPage): void {
		this.page = page;
		this.pages = this.pages.some((p) => p.id === page.id) ? this.pages.map((p) => (p.id === page.id ? page : p)) : [...this.pages, page];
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

	/** Makes a page (a draft until published) and opens it; its id, or null when refused. */
	async create(): Promise<string | null> {
		const ws = this.project();
		const title = this.newTitle.trim();
		if (!ws || !title) return null;
		const page = await this.#act("create", async () => (await unwrap(api.POST("/v1/workspaces/{ws}/status-pages", { params: { path: { ws } }, body: { title } }))) as StatusPage);
		if (!page) return null;
		this.newTitle = "";
		this.#setPage(page);
		this.maintenance = [];
		this.subscribers = [];
		return page.id;
	}

	async patch(body: PatchStatusPageBody): Promise<void> {
		const id = this.page?.id;
		if (!id) return;
		const page = await this.#act("page", async () => (await unwrap(api.PATCH("/v1/status-pages/{id}", { params: { path: { id } }, body }))) as StatusPage);
		if (page) this.#setPage(page);
	}

	async remove(): Promise<boolean> {
		const id = this.page?.id;
		if (!id) return false;
		const ok = await this.#act("remove", () => unwrap(api.DELETE("/v1/status-pages/{id}", { params: { path: { id } } })));
		if (!ok) return false;
		this.pages = this.pages.filter((p) => p.id !== id);
		this.page = null;
		return true;
	}

	// ── Components ─────────────────────────────────────────────────────

	#replaceComponent(component: StatusComponent): void {
		const p = this.page;
		if (!p) return;
		const exists = p.components.some((c) => c.id === component.id);
		this.#setPage({ ...p, components: exists ? p.components.map((c) => (c.id === component.id ? component : c)) : [...p.components, component] });
	}

	async addComponent(name = this.newComponent.trim(), members: readonly HealthMember[] = []): Promise<void> {
		const id = this.page?.id;
		if (!id || !name) return;
		const position = Math.max(-1, ...this.components.map((c) => c.position)) + 1;
		const body = { name, position, ...memberIds(members) } as CreateStatusComponentBody;
		const component = await this.#act("component", async () => (await unwrap(api.POST("/v1/status-pages/{id}/components", { params: { path: { id } }, body }))) as StatusComponent);
		if (!component) return;
		this.#replaceComponent(component);
		if (name === this.newComponent.trim()) this.newComponent = "";
	}

	async patchComponent(id: string, body: PatchStatusComponentBody): Promise<void> {
		const component = await this.#act(id, async () => (await unwrap(api.PATCH("/v1/status-components/{id}", { params: { path: { id } }, body }))) as StatusComponent);
		if (component) this.#replaceComponent(component);
	}

	/** Shows a check or heartbeat on a component, or stops showing it. */
	async toggleMember(component: StatusComponent, member: HealthMember): Promise<void> {
		const has = componentMemberIds(component).has(member.id);
		const current = this.members.filter((m) => componentMemberIds(component).has(m.id) && m.id !== member.id);
		// Members the project no longer lists stay as they are.
		const keep = { automationIds: (component.automationIds ?? []).filter((id) => !this.members.some((m) => m.id === id)), flowIds: component.flowIds.filter((id) => !this.members.some((m) => m.id === id)), cronIds: component.cronIds.filter((id) => !this.members.some((m) => m.id === id)) };
		const next = memberIds(has ? current : [...current, member]);
		await this.patchComponent(component.id, { automationIds: [...keep.automationIds, ...next.automationIds!], flowIds: [...keep.flowIds, ...next.flowIds!], cronIds: [...keep.cronIds, ...next.cronIds!] } as PatchStatusComponentBody);
	}

	/** Puts a component one place up or down: every component gets its index as position, so ties sort out too. */
	async move(id: string, by: -1 | 1): Promise<void> {
		const list = this.components;
		const from = list.findIndex((c) => c.id === id);
		const to = from + by;
		if (from < 0 || to < 0 || to >= list.length || !this.page) return;
		const next = [...list];
		[next[from], next[to]] = [next[to]!, next[from]!];
		const changed = next.map((c, i) => ({ c, i })).filter(({ c, i }) => c.position !== i);
		this.#setPage({ ...this.page, components: next.map((c, i) => ({ ...c, position: i })) });
		await Promise.all(changed.map(({ c, i }) => this.patchComponent(c.id, { position: i })));
	}

	async removeComponent(id: string): Promise<void> {
		const ok = await this.#act(id, () => unwrap(api.DELETE("/v1/status-components/{id}", { params: { path: { id } } })));
		if (ok && this.page) this.#setPage({ ...this.page, components: this.page.components.filter((c) => c.id !== id) });
	}

	/** "Add health checks": every check and heartbeat not on a component yet, grouped by the component it names. */
	async addHealthChecks(): Promise<void> {
		const plan = this.plan;
		if (!plan.length) return;
		this.busy = "health";
		try {
			for (const group of plan) {
				if (group.existing) {
					const ids = memberIds(group.members);
					const c = group.existing;
					await this.patchComponent(c.id, { automationIds: [...(c.automationIds ?? []), ...ids.automationIds!], flowIds: [...c.flowIds, ...ids.flowIds!], cronIds: [...c.cronIds, ...ids.cronIds!] } as PatchStatusComponentBody);
				} else await this.addComponent(group.name, group.members);
			}
			if (this.page) await this.open(this.page.id);
			this.notify(`Added ${plan.reduce((n, g) => n + g.members.length, 0)} health checks to the page.`);
		} finally {
			this.busy = null;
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

	editWindow(patch: Partial<MaintenanceDraft>): void {
		if (this.window) this.window = { ...this.window, ...patch };
	}

	closeWindow(): void {
		this.window = null;
		this.windowError = null;
	}

	async saveWindow(): Promise<void> {
		const w = this.window;
		const pageId = this.page?.id;
		if (!w || !pageId) return;
		const startsAt = fromLocalInput(w.startsAt);
		const endsAt = fromLocalInput(w.endsAt);
		if (!w.title.trim()) return void (this.windowError = "Give the window a title.");
		if (!startsAt || !endsAt) return void (this.windowError = "Set when it starts and ends.");
		if (Date.parse(endsAt) <= Date.parse(startsAt)) return void (this.windowError = "The window must end after it starts.");
		const body = { title: w.title.trim(), body: w.body.trim() || null, startsAt, endsAt, componentIds: w.componentIds };
		this.busy = "window";
		try {
			const saved = (w.id
				? await unwrap(api.PATCH("/v1/maintenance/{id}", { params: { path: { id: w.id } }, body }))
				: await unwrap(api.POST("/v1/status-pages/{id}/maintenance", { params: { path: { id: pageId } }, body }))) as MaintenanceWindow;
			this.maintenance = [saved, ...this.maintenance.filter((m) => m.id !== saved.id)].sort((a, b) => b.startsAt.localeCompare(a.startsAt));
			this.window = null;
		} catch (err) {
			this.windowError = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	async removeWindow(id: string): Promise<void> {
		const ok = await this.#act(id, () => unwrap(api.DELETE("/v1/maintenance/{id}", { params: { path: { id } } })));
		if (ok) this.maintenance = this.maintenance.filter((m) => m.id !== id);
	}

	async removeSubscriber(id: string): Promise<void> {
		const ok = await this.#act(id, () => unwrap(api.DELETE("/v1/status-subscribers/{id}", { params: { path: { id } } })));
		if (ok) this.subscribers = this.subscribers.filter((s) => s.id !== id);
	}
}
