import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type RunnerConnectRequest = components["schemas"]["RunnerConnectRequest"];

/**
 * `/connect?code=…`: the one page every machine connection ends on (`yard server connect`, Yard for desktop's Connect, older
 * `yard server connect`). The person checks the code, and chooses what the machine may do: use Yard from its terminal
 * (always, for `yard server connect`), and, if they want, run workspaces as a runner: their own, and of organizations they
 * administer, allowed in the workspaces they tick (`?workspace=<id>` ticks one from the start).
 */
export class RunnerConnectState {
	request = $state.raw<RunnerConnectRequest | null>(null);
	loaded = $state(false);
	busy = $state<"approve" | "deny" | null>(null);
	error = $state<string | null>(null);
	/** `yard server connect`: the machine also runs workspaces. Older connections are runners only. */
	runner = $state(true);
	/** Only the person's own workspaces, in any organization. */
	personal = $state(true);
	/** Organizations the machine also serves as their runner. */
	orgIds = $state<string[]>([]);
	/** Workspaces that allow the new runner for their agents' remote runs. */
	workspaceIds = $state<string[]>([]);

	constructor(
		private readonly code: string,
		private readonly workspace: string | null = null,
	) {}

	get adding(): boolean {
		return this.request?.purpose === "add";
	}

	/** `yard server connect` (or Yard for desktop): the terminal is part of it, the runner a choice. */
	get unified(): boolean {
		return this.request?.purpose === "connect";
	}

	/** Whether this approval makes runners at all. */
	get makesRunner(): boolean {
		return !this.unified || this.runner;
	}

	/** At least one choice, as the API requires. */
	get valid(): boolean {
		return !this.makesRunner || (!this.adding && this.personal) || this.orgIds.length > 0;
	}

	/** Workspaces the new runner can be allowed in: its organizations', or any for a personal runner. */
	get workspaces(): RunnerConnectRequest["workspaces"] {
		const list = this.request?.workspaces ?? [];
		return this.personal ? list : list.filter((w) => this.orgIds.includes(w.orgId));
	}

	toggleWorkspace(id: string): void {
		this.workspaceIds = this.workspaceIds.includes(id) ? this.workspaceIds.filter((w) => w !== id) : [...this.workspaceIds, id];
	}

	async load(): Promise<void> {
		if (!this.code.trim()) {
			this.loaded = true;
			this.error = "This link has no code. Open the link the app or the terminal showed, or start connecting again.";
			return;
		}
		try {
			this.request = await unwrap(api.GET("/v1/connect/{code}", { params: { path: { code: this.code } } }));
			// Adding to a machine: the organizations are the point; there is no personal choice.
			if (this.adding) this.personal = false;
			// Opened from a workspace (a Needs card, Connect a machine there): allow it in that workspace, as its
			// organization's runner when the person administers it.
			const ws = this.workspace ? this.request.workspaces.find((w) => w.id === this.workspace) : undefined;
			if (ws) {
				this.workspaceIds = [ws.id];
				if (this.request.orgs.find((o) => o.id === ws.orgId)?.canShare) {
					this.orgIds = [ws.orgId];
					this.personal = false;
				}
			}
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	toggleOrg(id: string): void {
		this.orgIds = this.orgIds.includes(id) ? this.orgIds.filter((o) => o !== id) : [...this.orgIds, id];
		this.workspaceIds = this.workspaceIds.filter((w) => this.workspaces.some((x) => x.id === w));
	}

	togglePersonal(): void {
		this.personal = !this.personal;
		this.workspaceIds = this.workspaceIds.filter((w) => this.workspaces.some((x) => x.id === w));
	}

	async answer(action: "approve" | "deny"): Promise<void> {
		if (this.busy || !this.request) return;
		this.busy = action;
		this.error = null;
		try {
			if (action === "approve")
				await unwrap(
					api.POST("/v1/connect/{code}/approve", {
						params: { path: { code: this.code } },
						body: { runner: this.makesRunner, personal: this.personal, orgIds: this.makesRunner ? this.orgIds : [], workspaceIds: this.makesRunner ? this.workspaceIds : [] },
					}),
				);
			else await unwrap(api.POST("/v1/connect/{code}/deny", { params: { path: { code: this.code } } }));
			this.request = { ...this.request, status: action === "approve" ? "approved" : "denied" };
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}
}

const OS_NAME: Record<string, string> = { win32: "Windows", darwin: "macOS", linux: "Linux" };

/** "Windows · with containers · 8 CPUs, 16 GB · Yard 0.56.0" */
export function machineLine(m: RunnerConnectRequest["machine"]): string {
	const size = m.cpus ? `${m.cpus} CPUs${m.memBytes ? `, ${Math.round(m.memBytes / 1e9)} GB` : ""}` : "";
	return [OS_NAME[m.os] ?? m.os, m.mode === "direct" ? "without containers" : "with containers", size, m.version ? `Yard ${m.version}` : ""].filter(Boolean).join(" · ");
}
