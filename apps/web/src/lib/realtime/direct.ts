import { api, ApiRequestError, unwrap } from "#lib/api.ts";

/**
 * Direct runner domains, the browser's side. When a workspace's runner has an
 * address of its own (checked by the API), heavy streams such as terminals go
 * straight to it with a one-minute ticket; otherwise, or when the runner does
 * not answer from this browser, they stay on the API relay. A failure keeps
 * this browser on the relay for that workspace for five minutes.
 */
const RETRY_DIRECT_AFTER_MS = 5 * 60_000;
const relayUntil = new Map<string, number>();

export interface DirectTarget {
	url: string;
	ticket: string;
}

/** A ticket for one connection straight to the workspace's runner, or null to use the relay. */
export async function directTicket(workspaceId: string, body: { purpose: "terminal" | "file"; terminalId?: string; container?: string }): Promise<DirectTarget | null> {
	if ((relayUntil.get(workspaceId) ?? 0) > Date.now()) return null;
	try {
		const res = await unwrap(api.POST("/v1/workspaces/{ws}/direct", { params: { path: { ws: workspaceId } }, body }));
		return { url: res.url, ticket: res.ticket };
	} catch (err) {
		// 409: no address of its own (or not checked yet). Ask again later rather than on every reconnect.
		if (err instanceof ApiRequestError && err.status === 409) relayUntil.set(workspaceId, Date.now() + RETRY_DIRECT_AFTER_MS);
		return null;
	}
}

/** The runner's own address did not answer from here: use the relay for a while. */
export function directFailed(workspaceId: string): void {
	relayUntil.set(workspaceId, Date.now() + RETRY_DIRECT_AFTER_MS);
}
