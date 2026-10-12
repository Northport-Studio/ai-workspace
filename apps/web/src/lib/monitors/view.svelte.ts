/**
 * The Monitors view of a workspace: which section of its list an address opens (`?section=`), and the dialogs that
 * set a monitor, an alert channel, a status page or an incident up by hand. The lists themselves come from the workspace's monitors store. "Connect a
 * database" is here too: a board's stat form opens it (insight boards became stats on boards).
 */
import type { AlertChannel, FlowStep, ImportFlowResult, Incident, IncidentImpact, IncidentStatus, InsightSource, MonitorAlert, MonitorSettings, StatusPage } from "@yard/shared/contract";
import { detectChannelKind, insightTargetOf } from "@yard/shared/contract";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { sealForWorkspace, withSealed } from "#lib/vault.ts";
import { newStep } from "./flow-editor.svelte.ts";
import type { WorkspaceMonitors } from "./store.svelte.ts";

export type MonitorSection = "flows" | "cron" | "environments" | "alerts" | "status" | "incidents";

export const SECTIONS: { id: MonitorSection; label: string; create: string }[] = [
	{ id: "flows", label: "Flows", create: "New flow" },
	{ id: "cron", label: "Cron", create: "New cron monitor" },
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

/** The sections of the one Monitors list. */
export type MonitorGroup = "drafts" | "projects" | "running" | "environments" | "databases" | "alerts";

/** The section of the list an old `?section=` address opens: flows and cron monitors are under Running. */
export function groupOf(params: Pick<URLSearchParams, "get">): { group: MonitorGroup; section: MonitorSection } | null {
	const wanted = params.get("section");
	if (!SECTIONS.some((s) => s.id === wanted)) return null;
	const section = wanted as MonitorSection;
	return { section, group: section === "flows" || section === "cron" ? "running" : section === "environments" ? "environments" : "alerts" };
}

/** What the list is narrowed to: everything, the failing monitors, or what waits to be turned on or merged. */
export type MonitorFilter = "running" | "failing" | "drafts";

export type FlowFilter = "all" | "failing" | "paused";
export type ImportFormat = "curl" | "postman" | "openapi";
/** What "Written by hand" makes: a health check (a flow of one request, on a schedule), a flow built in its editor, or a cron monitor. */
export type HandKind = "health" | "flow" | "cron";
export const HEALTH_METHODS = ["GET", "HEAD", "POST"] as const;
/** The largest source the import route reads, in characters. */
const IMPORT_LIMIT = 2_000_000;

/** An address as a step stores it: a bare host gets `https://`; a template (`{{env.HOST}}/health`) and a full address stay. */
export function healthAddress(input: string): string {
	const text = input.trim();
	return !text || text.startsWith("{{") || /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
}

/** Which of the formats a file's text is, by its name and its first characters. */
export function importFormatOf(fileName: string, text: string): ImportFormat {
	const start = text.trimStart().slice(0, 2000);
	if (/^curl\s/i.test(start)) return "curl";
	if (/\.postman_collection\.json$/i.test(fileName) || (/"_postman_id"|"schema"\s*:\s*"https:\/\/schema\.getpostman\.com/.test(start) && !/"openapi"|"swagger"/.test(start))) return "postman";
	return "openapi";
}

/** The dialog open on the view: one at a time. */
export type MonitorDialog = { kind: "hand" } | { kind: "flow" } | { kind: "import" } | { kind: "cron" } | { kind: "environment" } | { kind: "source" } | { kind: "channel" } | { kind: "page" } | { kind: "incident" } | null;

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
	/** The file the source was read from in this browser (its text is `importSource`); null: pasted. */
	importFile = $state.raw<{ name: string; size: number } | null>(null);
	// "Written by hand".
	handKind = $state<HandKind>("health");
	method = $state<(typeof HEALTH_METHODS)[number]>("GET");
	everyMinutes = $state("5");
	/** The environment the "New environment" dialog last made, for whoever shows them (the editor selects it). */
	madeEnvironment = $state<string | null>(null);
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
	/** The databases were read at least once (the Databases section says "Loading" before). */
	sourcesLoaded = $state(false);
	/** The database the "Connect a database" dialog last made, for whoever opened it (the stat form picks it). */
	connected = $state<string | null>(null);
	alerts = $state.raw<MonitorAlert[]>([]);
	settings = $state.raw<MonitorSettings | null>(null);
	/** A channel being tested, by id. */
	testing = $state<string | null>(null);

	constructor(
		readonly store: WorkspaceMonitors,
		private readonly toast: (text: string, tone?: "error") => void,
	) {}

	/** `format`: the import dialog opens on it ("Written from an OpenAPI file"). */
	open(kind: NonNullable<MonitorDialog>["kind"], options: { format?: ImportFormat } = {}): void {
		this.dialog = { kind } as MonitorDialog;
		if (options.format) this.importFormat = options.format;
		this.importFile = null;
		this.handKind = "health";
		this.method = "GET";
		this.everyMinutes = "5";
		this.error = null;
		this.busy = false;
		this.name = "";
		this.url = "";
		this.address = "";
		this.importSource = "";
		this.imported = null;
		if (kind === "source") this.connected = null;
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

	/** How often a health check runs, from the field: whole minutes, 1 to 1440. Null: not a number in that range. */
	get everyMinutesValue(): number | null {
		const n = Number(this.everyMinutes.trim());
		return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : null;
	}

	/**
	 * A health check: a flow of one request that must answer 200, live at once and run every N minutes on the runner.
	 * Answers its id.
	 */
	async createHealthCheck(): Promise<string | null> {
		const url = healthAddress(this.address);
		const minutes = this.everyMinutesValue;
		if (!url || !minutes) return null;
		const name = this.name.trim() || "Health check";
		const flow = await this.#run(() => this.store.createFlow({ name, steps: [{ ...newStep(0), name, method: this.method, url }], schedule: `${minutes}m`, active: true, environmentId: this.store.environments.find((e) => e.isDefault)?.id ?? null }));
		if (flow) this.close();
		return flow?.id ?? null;
	}

	/** Reads a file in this browser; its text is what the import route gets, as if it were pasted. */
	async readImportFile(file: File): Promise<void> {
		this.error = null;
		this.imported = null;
		const text = await file.text().catch(() => null);
		if (text === null) return void (this.error = `${file.name} could not be read.`);
		if (!text.trim()) return void (this.error = `${file.name} is empty.`);
		if (text.length > IMPORT_LIMIT) return void (this.error = `${file.name} is larger than 2 MB.`);
		this.importFormat = importFormatOf(file.name, text);
		this.importSource = text;
		this.importFile = { name: file.name, size: file.size };
		await this.readImport();
	}

	clearImportFile(): void {
		this.importFile = null;
		this.importSource = "";
		this.imported = null;
		this.error = null;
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
		if (!env) return;
		this.madeEnvironment = env.id;
		this.close();
	}

	async loadSources(): Promise<void> {
		try {
			this.sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.store.workspaceId } } }))).sources as InsightSource[];
			this.sourcesLoaded = true;
		} catch {
			// The board dialog says there is no source to pick.
		}
	}

	async createSource(): Promise<void> {
		const url = this.url.trim();
		// The URL is sealed here to the org vault (decision 22); its host, port and database go beside it, to be shown.
		const source = await this.#run(async () => {
			const target = insightTargetOf(url);
			if (!target) throw new Error("Use a postgres:// URL with a host.");
			return withSealed(
				(fresh) => sealForWorkspace(this.store.workspaceId, url, { fresh }),
				(sealedUrl) => unwrap(api.POST("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.store.workspaceId } }, body: { name: this.name.trim() || "Database", sealedUrl, target, sslMode: this.sslMode, allowSelfSigned: false } })),
			);
		});
		if (!source) return;
		// Its tables and columns are read right away (on the runner): what the agent may query. A database that
		// cannot be reached now is still connected; the stat form reads them again when a question is asked.
		this.busy = true;
		await unwrap(api.POST("/v1/insights/sources/{id}/introspect", { params: { path: { id: source.id } } })).catch((err) => this.toast(`${source.name} is connected, but its tables could not be read yet: ${(err as Error).message}`, "error"));
		this.busy = false;
		await this.loadSources();
		this.connected = source.id;
		this.close();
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
		const post = (body: components["schemas"]["CreateAlertChannelBody"]) => unwrap(api.POST("/v1/workspaces/{ws}/monitors/alert-channels", { params: { path: { ws: this.store.workspaceId } }, body }));
		const channel = await this.#run(async () => {
			if (!url) return post({ name: this.name.trim() || address, address });
			// A webhook URL is a credential (Slack, Discord): it leaves this browser sealed to the org vault, with only its
			// host beside it to show (decision 22).
			let parsed: URL;
			try {
				parsed = new URL(url);
			} catch {
				throw new Error("Give the webhook URL.");
			}
			if (parsed.protocol !== "https:") throw new Error("Webhooks are sent over https only.");
			const name = this.name.trim() || "Webhook";
			return withSealed((fresh) => sealForWorkspace(this.store.workspaceId, url, { fresh }), (sealedUrl) => post({ name, kind: detectChannelKind(url), host: parsed.host, sealedUrl }));
		});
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
