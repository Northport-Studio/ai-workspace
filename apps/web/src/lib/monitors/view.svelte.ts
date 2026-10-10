/**
 * The Monitors view of a workspace: which section is open (`?section=`), what the flow list is filtered to, and the
 * "New …" dialogs of each section. The lists themselves come from the workspace's monitors store.
 */
import type { AlertChannel, FlowStep, ImportFlowResult, Incident, IncidentImpact, IncidentStatus, InsightSource, MonitorAlert, MonitorSettings, StatusPage } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { WorkspaceMonitors } from "./store.svelte.ts";

export type MonitorSection = "flows" | "cron" | "insights" | "environments" | "alerts" | "status" | "incidents";

export const SECTIONS: { id: MonitorSection; label: string; create: string }[] = [
	{ id: "flows", label: "Flows", create: "New flow" },
	{ id: "cron", label: "Cron", create: "New cron monitor" },
	{ id: "insights", label: "Insights", create: "New insight board" },
	{ id: "environments", label: "Environments", create: "New environment" },
	{ id: "alerts", label: "Alerts", create: "Add alert channel" },
	{ id: "status", label: "Status pages", create: "New status page" },
	{ id: "incidents", label: "Incidents", create: "Report incident" },
];

/** The section an address asks for: `?section=cron`; Flows otherwise. */
export function sectionOf(params: Pick<URLSearchParams, "get">): MonitorSection {
	const wanted = params.get("section");
	return SECTIONS.some((s) => s.id === wanted) ? (wanted as MonitorSection) : "flows";
}

/** The address of a section of the Monitors view of the workspace at `base`. */
export const sectionHref = (base: string, section: MonitorSection): string => `${base}/monitors${section === "flows" ? "" : `?section=${section}`}`;

export type FlowFilter = "all" | "failing" | "paused";
export type ImportFormat = "curl" | "postman" | "openapi";

/** The dialog open on the view: one at a time. */
export type MonitorDialog = { kind: "flow" } | { kind: "import" } | { kind: "cron" } | { kind: "environment" } | { kind: "board" } | { kind: "source" } | { kind: "channel" } | { kind: "page" } | { kind: "incident" } | null;

export class MonitorsViewState {
	query = $state("");
	filter = $state<FlowFilter>("all");
	dialog = $state.raw<MonitorDialog>(null);
	busy = $state(false);
	error = $state<string | null>(null);

	// The fields of the open dialog.
	name = $state("");
	schedule = $state("5m");
	timezone = $state(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
	graceMinutes = $state(5);
	importFormat = $state<ImportFormat>("curl");
	importSource = $state("");
	imported = $state.raw<ImportFlowResult | null>(null);
	sourceId = $state("");
	url = $state("");
	address = $state("");
	sslMode = $state<"disable" | "require" | "verify-full">("require");
	// A status page and an incident.
	slug = $state("");
	pageId = $state("");
	impact = $state<IncidentImpact>("minor");
	incidentStatus = $state<IncidentStatus>("investigating");
	body = $state("");
	published = $state(true);

	sources = $state.raw<InsightSource[]>([]);
	alerts = $state.raw<MonitorAlert[]>([]);
	settings = $state.raw<MonitorSettings | null>(null);
	/** A channel being tested, by id. */
	testing = $state<string | null>(null);

	constructor(
		readonly store: WorkspaceMonitors,
		private readonly toast: (text: string, tone?: "error") => void,
	) {}

	open(kind: NonNullable<MonitorDialog>["kind"]): void {
		this.dialog = { kind } as MonitorDialog;
		this.error = null;
		this.busy = false;
		this.name = "";
		this.url = "";
		this.address = "";
		this.importSource = "";
		this.imported = null;
		if (kind === "board") this.sourceId = this.sources[0]?.id ?? "";
		this.slug = "";
		this.body = "";
		this.impact = "minor";
		this.incidentStatus = "investigating";
		this.published = true;
		if (kind === "incident" && !this.store.pages.some((p) => p.id === this.pageId)) this.pageId = (this.store.pages.find((p) => p.published) ?? this.store.pages[0])?.id ?? "";
	}

	close(): void {
		this.dialog = null;
		this.error = null;
	}

	async #run<T>(work: () => Promise<T>): Promise<T | null> {
		this.busy = true;
		this.error = null;
		try {
			return await work();
		} catch (err) {
			this.error = (err as Error).message || "That did not work.";
			return null;
		} finally {
			this.busy = false;
		}
	}

	/** Creates a flow (with the imported steps, if any); answers its id for the editor. */
	async createFlow(steps: FlowStep[] = []): Promise<string | null> {
		const name = this.name.trim() || this.imported?.name || "New flow";
		const flow = await this.#run(() => this.store.createFlow({ name, steps, environmentId: this.store.environments.find((e) => e.isDefault)?.id ?? null }));
		if (flow) this.close();
		return flow?.id ?? null;
	}

	async readImport(): Promise<void> {
		const source = this.importSource.trim();
		if (!source) return;
		const result = await this.#run(() => unwrap(api.POST("/v1/workspaces/{ws}/monitors/flows/import", { params: { path: { ws: this.store.workspaceId } }, body: { format: this.importFormat, source } })));
		if (result) {
			this.imported = result as ImportFlowResult;
			if (!this.name) this.name = result.name;
		}
	}

	async createCron(): Promise<string | null> {
		const monitor = await this.#run(() => this.store.createCron({ name: this.name.trim() || "Cron monitor", schedule: this.schedule.trim() || "1d", timezone: this.timezone, graceSeconds: Math.max(0, Math.round(this.graceMinutes * 60)) }));
		if (monitor) this.close();
		return monitor?.id ?? null;
	}

	async createEnvironment(): Promise<void> {
		const env = await this.#run(() => this.store.createEnvironment(this.name.trim() || "production"));
		if (env) this.close();
	}

	async loadSources(): Promise<void> {
		try {
			this.sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.store.workspaceId } } }))).sources as InsightSource[];
		} catch {
			// The board dialog says there is no source to pick.
		}
	}

	async createSource(): Promise<void> {
		const source = await this.#run(() =>
			unwrap(api.POST("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.store.workspaceId } }, body: { name: this.name.trim() || "Database", url: this.url.trim(), sslMode: this.sslMode, allowSelfSigned: false } })),
		);
		if (!source) return;
		await this.loadSources();
		this.open("board");
		this.sourceId = source.id;
	}

	async createBoard(): Promise<string | null> {
		if (!this.sourceId) return null;
		const board = await this.#run(() => this.store.createBoard(this.name.trim() || "Insights", this.sourceId));
		if (board) this.close();
		return board?.id ?? null;
	}

	/** A status page, unpublished until its editor publishes it; answers its id. */
	async createPage(): Promise<string | null> {
		const slug = this.slug.trim();
		const page = await this.#run(async () => (await unwrap(api.POST("/v1/workspaces/{ws}/status-pages", { params: { path: { ws: this.store.workspaceId } }, body: { title: this.name.trim(), ...(slug ? { slug } : {}) } }))) as StatusPage);
		if (!page) return null;
		this.store.pages = [...this.store.pages.filter((p) => p.id !== page.id), page];
		this.close();
		return page.id;
	}

	/** An incident with its first update; a published one is on the page at once and emails its subscribers. */
	async createIncident(): Promise<string | null> {
		if (!this.pageId) return null;
		const incident = await this.#run(
			async () =>
				(await unwrap(
					api.POST("/v1/status-pages/{id}/incidents", {
						params: { path: { id: this.pageId } },
						body: { title: this.name.trim(), body: this.body.trim(), status: this.incidentStatus, impact: this.impact, published: this.published },
					}),
				)) as Incident,
		);
		if (!incident) return null;
		this.store.incidents = [incident, ...this.store.incidents.filter((i) => i.id !== incident.id)];
		this.close();
		return incident.id;
	}

	async loadAlerts(): Promise<void> {
		const ws = this.store.workspaceId;
		try {
			const [alerts, settings] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/monitors/alerts", { params: { path: { ws } } })),
				unwrap(api.GET("/v1/workspaces/{ws}/monitors/settings", { params: { path: { ws } } })),
			]);
			this.alerts = alerts.alerts;
			this.settings = settings;
		} catch {
			// Shown as none.
		}
	}

	async createChannel(): Promise<void> {
		const url = this.url.trim();
		const address = this.address.trim();
		const body = url ? { name: this.name.trim() || "Webhook", url } : { name: this.name.trim() || address, address };
		const channel = await this.#run(() => unwrap(api.POST("/v1/workspaces/{ws}/monitors/alert-channels", { params: { path: { ws: this.store.workspaceId } }, body })));
		if (!channel) return;
		this.store.channels = [...this.store.channels, channel as AlertChannel];
		this.close();
	}

	async setChannelEnabled(channel: AlertChannel, enabled: boolean): Promise<void> {
		try {
			const next = await unwrap(api.PATCH("/v1/monitors/alert-channels/{id}", { params: { path: { id: channel.id } }, body: { enabled } }));
			this.store.channels = this.store.channels.map((c) => (c.id === channel.id ? (next as AlertChannel) : c));
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	async testChannel(channel: AlertChannel): Promise<void> {
		this.testing = channel.id;
		try {
			await unwrap(api.POST("/v1/monitors/alert-channels/{id}/test", { params: { path: { id: channel.id } } }));
			this.toast(`Sent a test alert to ${channel.name}.`);
		} catch (err) {
			this.toast(`The test alert did not go out: ${(err as Error).message}`, "error");
		} finally {
			this.testing = null;
		}
	}

	async deleteChannel(channel: AlertChannel): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/monitors/alert-channels/{id}", { params: { path: { id: channel.id } } }));
			this.store.channels = this.store.channels.filter((c) => c.id !== channel.id);
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	async setRetention(days: number): Promise<void> {
		try {
			this.settings = await unwrap(api.PUT("/v1/workspaces/{ws}/monitors/settings", { params: { path: { ws: this.store.workspaceId } }, body: { runRetentionDays: days } }));
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}
}
