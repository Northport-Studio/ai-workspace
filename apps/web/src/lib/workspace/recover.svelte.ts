import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { RunnersState } from "#lib/state/runners.svelte.ts";
import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";

/** Brings an archived workspace back (`POST /v1/workspaces/{ws}/unarchive`). Resolves to the row, now `provisioning`. */
export async function unarchiveWorkspace(id: string, runnerId?: string): Promise<WorkspaceDto> {
	return unwrap(api.POST("/v1/workspaces/{ws}/unarchive", { params: { path: { ws: id } }, body: runnerId ? { runnerId } : {} }));
}

/**
 * "Recover" on an archived workspace, from the workspaces list or from its read-only view. With one runner online it
 * goes straight there; with several (or none) the dialog asks. `onrecovered` gets the row as it is afterwards.
 */
export class RecoverFlow {
	/** The workspace the dialog is open for. */
	target = $state.raw<WorkspaceDto | null>(null);
	/** The one being recovered right now. */
	busyId = $state<string | null>(null);
	error = $state<string | null>(null);
	readonly runners: RunnersState;
	#stopWatch: (() => void) | null = null;

	constructor(
		orgId: () => string | undefined,
		private readonly onrecovered: (workspace: WorkspaceDto) => void,
	) {
		this.runners = new RunnersState(orgId);
	}

	async start(workspace: WorkspaceDto): Promise<void> {
		if (this.busyId) return;
		this.error = null;
		this.busyId = workspace.id;
		await this.runners.load();
		this.busyId = null;
		const online = this.runners.online;
		if (online.length === 1) return void (await this.recover(workspace, online[0]!.id));
		this.target = workspace;
		// The dialog follows runners coming and going while it is open.
		this.#stopWatch = this.runners.watch();
	}

	async recover(workspace: WorkspaceDto, runnerId: string): Promise<boolean> {
		this.busyId = workspace.id;
		this.error = null;
		try {
			const recovered = await unarchiveWorkspace(workspace.id, runnerId);
			this.close();
			this.onrecovered(recovered);
			return true;
		} catch (err) {
			this.error = errorText(err);
			// Without the dialog there is nowhere to say it: open it, so another runner can be picked.
			if (!this.target) {
				this.target = workspace;
				this.#stopWatch = this.runners.watch();
			}
			return false;
		} finally {
			this.busyId = null;
		}
	}

	close(): void {
		this.target = null;
		this.#stopWatch?.();
		this.#stopWatch = null;
	}

	dispose(): void {
		this.close();
	}
}
