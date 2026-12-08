import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { live } from "#lib/realtime/live.ts";
import type { ComputerRow } from "./computers.ts";

type RunnerBusy = components["schemas"]["RunnerBusy"];

/**
 * What runs on each computer the viewer manages (Computers page): read when the page opens, and again when the org's
 * channel says something moved (a computer connected or dropped, a workspace changed, its boxes reported new numbers).
 */
export class ComputersBusy {
	busy = $state<Record<string, RunnerBusy>>({});

	constructor(
		private readonly orgId: () => string | undefined,
		private readonly rows: () => ComputerRow[],
	) {}

	async #read(row: ComputerRow, org: string): Promise<void> {
		if (!row.manages || !row.online) return;
		try {
			const read = row.kind === "personal" ? await unwrap(api.GET("/v1/me/runners/{id}/busy", { params: { path: { id: row.id } } })) : await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/busy", { params: { path: { org, id: row.id } } }));
			this.busy = { ...this.busy, [row.id]: read };
		} catch {
			// Unknown is shown as "not listed", as for an older computer.
		}
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (org) await Promise.all(this.rows().map((row) => this.#read(row, org)));
	}

	/** Follows the org's channel while the page is open. Returns the stop function. */
	watch(): () => void {
		const org = this.orgId();
		if (!org) return () => {};
		return live({
			channels: [`org:${org}`],
			matches: (e) => e.name === "runner.status" || e.name === "workspace.status" || e.name === "workspace.usage",
			load: () => void this.load(),
			delayMs: 1_000,
			gapMs: 10_000,
		});
	}
}
