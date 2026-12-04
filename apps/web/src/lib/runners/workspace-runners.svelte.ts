import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type WorkspaceRunners = components["schemas"]["WorkspaceRunners"];
export type RemoteRunner = components["schemas"]["RemoteRunner"];

/**
 * The runners a workspace uses (Workspace settings → Runners, the Runners panel's "This workspace"): its home runner,
 * the ones it allows for its agents' remote runs, and the ones the viewer could allow.
 */
export class WorkspaceRunnersState {
	data = $state.raw<WorkspaceRunners | null>(null);
	error = $state<string | null>(null);
	/** The runner being allowed or removed. */
	busy = $state<string | null>(null);

	constructor(private readonly workspaceId: () => string | null | undefined) {}

	async load(): Promise<void> {
		const ws = this.workspaceId();
		if (!ws) return;
		try {
			this.data = (await unwrap(api.GET("/v1/workspaces/{ws}/runners", { params: { path: { ws } } }))) as WorkspaceRunners;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	/** Allows a runner in the whole workspace (or one project, `containerId`). */
	async allow(runnerId: string, containerId: string | null = null): Promise<boolean> {
		return this.#change(runnerId, () => api.PUT("/v1/workspaces/{ws}/runners/{runner}", { params: { path: { ws: this.workspaceId()!, runner: runnerId } }, body: { containerId } }));
	}

	async remove(runnerId: string): Promise<boolean> {
		return this.#change(runnerId, () => api.DELETE("/v1/workspaces/{ws}/runners/{runner}", { params: { path: { ws: this.workspaceId()!, runner: runnerId } } }));
	}

	async #change(runnerId: string, call: () => ReturnType<typeof api.DELETE>): Promise<boolean> {
		if (!this.workspaceId() || this.busy) return false;
		this.busy = runnerId;
		this.error = null;
		try {
			this.data = (await unwrap(call())) as WorkspaceRunners;
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
