import type { HealthCheckView, HealthOverview, HeartbeatView } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

/**
 * A project's health checks and heartbeats (A62): the flows with a health block, the cron monitors and heartbeat
 * automations, and the status they add up to. Made per page and handed to `ChecksView` and `HeartbeatsView`.
 */
export class AutomationHealthState {
	checks = $state.raw<HealthCheckView[]>([]);
	heartbeats = $state.raw<HeartbeatView[]>([]);
	overall = $state<HealthOverview["overall"]>("unknown");
	message = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);

	constructor(private readonly project: () => string | null) {}

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		try {
			const res = await unwrap(api.GET("/v1/projects/{project}/automations/health", { params: { path: { project } } }));
			this.checks = res.checks;
			this.heartbeats = res.heartbeats;
			this.overall = res.overall;
			this.message = res.message;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Run a merged-engine check now. Legacy flows and cron monitors run from their own pages until cut-over. */
	async run(check: HealthCheckView): Promise<void> {
		if (check.source !== "automation") return;
		this.busy = check.id;
		try {
			await unwrap(api.POST("/v1/automations/{id}/run", { params: { path: { id: check.id } }, body: { inputs: {}, test: false } }));
			await this.load();
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	async setEnabled(id: string, enabled: boolean): Promise<void> {
		this.busy = id;
		try {
			await unwrap(api.POST("/v1/automations/{id}/enabled", { params: { path: { id } }, body: { enabled } }));
			await this.load();
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}
}
