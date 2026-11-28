import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type RunnerConnectRequest = components["schemas"]["RunnerConnectRequest"];

/**
 * `/connect/runner?code=…`: the person confirms (or refuses) a runner a machine asked to connect (Yard for desktop's
 * "Connect this computer", `yard runner connect`), and picks who may use it.
 */
export class RunnerConnectState {
	request = $state.raw<RunnerConnectRequest | null>(null);
	loaded = $state(false);
	busy = $state<"approve" | "deny" | null>(null);
	error = $state<string | null>(null);
	/** Only the person's own workspaces, in any organization. */
	personal = $state(true);
	/** Organizations the machine also serves as their runner. */
	orgIds = $state<string[]>([]);

	constructor(private readonly code: string) {}

	get adding(): boolean {
		return this.request?.purpose === "add";
	}

	/** At least one choice, as the API requires. */
	get valid(): boolean {
		return (!this.adding && this.personal) || this.orgIds.length > 0;
	}

	async load(): Promise<void> {
		if (!this.code.trim()) {
			this.loaded = true;
			this.error = "This link has no code. Open the link the app or the terminal showed, or start connecting again.";
			return;
		}
		try {
			this.request = await unwrap(api.GET("/v1/runners/connect/{code}", { params: { path: { code: this.code } } }));
			// Adding to a machine: the organizations are the point; there is no personal choice.
			if (this.adding) this.personal = false;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	toggleOrg(id: string): void {
		this.orgIds = this.orgIds.includes(id) ? this.orgIds.filter((o) => o !== id) : [...this.orgIds, id];
	}

	async answer(action: "approve" | "deny"): Promise<void> {
		if (this.busy || !this.request) return;
		this.busy = action;
		this.error = null;
		try {
			if (action === "approve") await unwrap(api.POST("/v1/runners/connect/{code}/approve", { params: { path: { code: this.code } }, body: { personal: this.personal, orgIds: this.orgIds } }));
			else await unwrap(api.POST("/v1/runners/connect/{code}/deny", { params: { path: { code: this.code } } }));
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
