/**
 * "Made by this project": the monitors a project's agent made that are not merged into the workspace yet
 * (`GET /v1/containers/{id}/outputs`), which of them are ticked, the board tab a merge puts them on, and the merge
 * itself (`POST /v1/containers/{id}/merge-outputs`). Kept live by the workspace channel.
 */
import type { MonitorOutput } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

export interface OutputTargetInfo {
	sheetId: string | null;
	docId: string;
	/** A canvas's name; the workspace's own document is "Docs". */
	name: string;
}

export class ProjectOutputs {
	outputs = $state.raw<MonitorOutput[]>([]);
	/** Where a merge goes unless another tab is picked: the tab the project was made from, else the first tab. */
	target = $state.raw<OutputTargetInfo | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	/** The ticked ones. A ready one is ticked when it first shows; one that needs values cannot be. */
	picked = $state.raw<ReadonlySet<string>>(new Set());
	/** The tab picked instead of `target`: a sheet's document id; null: the target. */
	tabDoc = $state<string | null>(null);
	merging = $state(false);
	readonly #seen = new Set<string>();
	#off: (() => void) | null = null;
	#reading = 0;

	constructor(
		readonly workspaceId: string,
		readonly containerId: string,
	) {
		this.#off = hub.subscribe(`ws:${workspaceId}`, (event) => {
			if (event.name === "monitor.changed") void this.load();
		});
		void this.load();
	}

	destroy(): void {
		this.#off?.();
		this.#off = null;
	}

	async load(): Promise<void> {
		const reading = ++this.#reading;
		try {
			const result = await unwrap(api.GET("/v1/containers/{id}/outputs", { params: { path: { id: this.containerId } } }));
			if (reading !== this.#reading) return;
			this.outputs = result.outputs;
			this.target = result.target;
			this.error = null;
			// What is new and ready is ticked; what the person unticked stays unticked; what went is forgotten.
			const next = new Set([...this.picked].filter((id) => result.outputs.some((output) => output.id === id && output.ready)));
			for (const output of result.outputs) {
				if (output.ready && !this.#seen.has(output.id)) next.add(output.id);
				this.#seen.add(output.id);
			}
			this.picked = next;
		} catch (err) {
			if (reading !== this.#reading) return;
			this.error = (err as Error).message || "Try again in a moment.";
		} finally {
			if (reading === this.#reading) this.loading = false;
		}
	}

	/** The ticked ones that can be merged. */
	get mergeable(): MonitorOutput[] {
		return this.outputs.filter((output) => output.ready && this.picked.has(output.id));
	}

	/**
	 * Merges the ticked ready ones onto `sheetId` (undefined: the project's own target). Answers what was merged and
	 * where; rejects with a readable message.
	 */
	async merge(sheetId?: string | null): Promise<{ merged: MonitorOutput[]; target: OutputTargetInfo }> {
		this.merging = true;
		try {
			const result = await unwrap(api.POST("/v1/containers/{id}/merge-outputs", { params: { path: { id: this.containerId } }, body: { ids: this.mergeable.map((output) => output.id), ...(sheetId === undefined ? {} : { sheetId }) } }));
			await this.load();
			return result;
		} finally {
			this.merging = false;
		}
	}
}
