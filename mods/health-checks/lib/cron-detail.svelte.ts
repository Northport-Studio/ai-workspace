/** A cron monitor's page: the monitor, its executions and pings, kept live; pause, resume, delete. */
import type { CronExecution, CronMonitor, CronPing } from "@yard/shared/contract";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { hub } from "@yard/web/lib/realtime/hub.ts";

export class CronDetailState {
	monitor = $state.raw<CronMonitor | null>(null);
	executions = $state.raw<CronExecution[]>([]);
	pings = $state.raw<CronPing[]>([]);
	loading = $state(true);
	missing = $state(false);
	#off: () => void;

	constructor(
		readonly workspaceId: string,
		readonly id: string,
		private readonly toast: (text: string, tone?: "error") => void,
	) {
		this.#off = hub.subscribe(`ws:${workspaceId}`, (event) => {
			const p = event.payload as { type?: string; cronId?: string; kind?: string; id?: string } | undefined;
			if ((event.name === "monitor.run" && p?.cronId === id) || (event.name === "monitor.changed" && p?.kind === "cron" && p.id === id)) void this.load();
		});
		void this.load();
	}

	destroy(): void {
		this.#off();
	}

	async load(): Promise<void> {
		const path = { params: { path: { id: this.id } } };
		try {
			const [monitor, executions, pings] = await Promise.all([
				unwrap(api.GET("/v1/monitors/cron/{id}", path)),
				unwrap(api.GET("/v1/monitors/cron/{id}/executions", path)),
				unwrap(api.GET("/v1/monitors/cron/{id}/pings", path)),
			]);
			this.monitor = monitor as CronMonitor;
			this.executions = executions.executions as CronExecution[];
			this.pings = pings.pings as CronPing[];
		} catch (err) {
			if ((err as { status?: number }).status === 404) this.missing = true;
		} finally {
			this.loading = false;
		}
	}

	async patch(body: { active?: boolean; rotatePingToken?: true; name?: string; schedule?: string; graceSeconds?: number }): Promise<void> {
		try {
			this.monitor = (await unwrap(api.PATCH("/v1/monitors/cron/{id}", { params: { path: { id: this.id } }, body }))) as CronMonitor;
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	async remove(): Promise<boolean> {
		try {
			await unwrap(api.DELETE("/v1/monitors/cron/{id}", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		}
	}
}
