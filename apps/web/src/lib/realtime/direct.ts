import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { desktopInfo } from "#lib/desktop.ts";
import { localRunnerProven } from "./local-direct.ts";

/**
 * Direct runner domains, the browser's side. When a workspace's runner has an
 * address of its own (checked by the API), heavy streams such as terminals go
 * straight to it with a one-minute ticket; otherwise, or when the runner does
 * not answer from this browser, they stay on the API relay. A failure keeps
 * this browser on the relay for that workspace for five minutes.
 *
 * In Yard for desktop, a workspace on this computer's own runner is reached on
 * its loopback listener first (local direct), once the runner there has proved
 * it holds the pinned device key. A local failure falls back to the runner's
 * own address or the relay, and local is tried again after five minutes.
 */
const RETRY_DIRECT_AFTER_MS = 5 * 60_000;
const relayUntil = new Map<string, number>();
const localUntil = new Map<string, number>();
/** Whether the last target handed out for a workspace was local, so a failure backs off the right path. */
const lastLocal = new Map<string, boolean>();

export interface DirectTarget {
	url: string;
	ticket: string;
	/** `logs` tickets: the app instance to stream. */
	instanceId?: string;
}

type DirectBody = { purpose: "terminal" | "file"; terminalId?: string; container?: string } | { purpose: "logs"; project: string; app: { repo: string; name: string } } | { purpose: "preview"; project: string; port: number };

/** A ticket for this computer's loopback listener only (Yard for desktop), or null. `logs` and `preview` tickets exist only there. */
export async function localDirectTicket(workspaceId: string, body: DirectBody): Promise<DirectTarget | null> {
	const local = await localTicket(workspaceId, body);
	lastLocal.set(workspaceId, !!local);
	return local;
}

async function localTicket(workspaceId: string, body: DirectBody): Promise<DirectTarget | null> {
	if ((localUntil.get(workspaceId) ?? 0) > Date.now()) return null;
	const base = (await desktopInfo())?.localDirect;
	if (!base) return null;
	try {
		const res = await unwrap(api.POST("/v1/workspaces/{ws}/direct", { params: { path: { ws: workspaceId } }, body: { ...body, local: true } }));
		// The ticket goes nowhere until the listener proves it is the runner Yard issued it for.
		if (res.deviceKey && (await localRunnerProven(base, res.deviceKey))) return { url: base, ticket: res.ticket, ...(res.instanceId ? { instanceId: res.instanceId } : {}) };
	} catch {
		// 409: the workspace's runner is not this computer's, or has no listener. 403/404 are answered again below.
	}
	// An app's log may be hosted on another computer: that says nothing about this workspace's own runner.
	if (body.purpose !== "logs") localUntil.set(workspaceId, Date.now() + RETRY_DIRECT_AFTER_MS);
	return null;
}

/** A ticket for one connection straight to the workspace's runner, or null to use the relay. */
export async function directTicket(workspaceId: string, body: DirectBody): Promise<DirectTarget | null> {
	const local = await localTicket(workspaceId, body);
	lastLocal.set(workspaceId, !!local);
	if (local) return local;
	if ((relayUntil.get(workspaceId) ?? 0) > Date.now()) return null;
	try {
		const res = await unwrap(api.POST("/v1/workspaces/{ws}/direct", { params: { path: { ws: workspaceId } }, body }));
		return res.url ? { url: res.url, ticket: res.ticket } : null;
	} catch (err) {
		// 409: no address of its own (or not checked yet). Ask again later rather than on every reconnect.
		if (err instanceof ApiRequestError && err.status === 409) relayUntil.set(workspaceId, Date.now() + RETRY_DIRECT_AFTER_MS);
		return null;
	}
}

/** The runner's own address (or its loopback listener) did not answer from here: use the next path for a while. */
export function directFailed(workspaceId: string): void {
	(lastLocal.get(workspaceId) ? localUntil : relayUntil).set(workspaceId, Date.now() + RETRY_DIRECT_AFTER_MS);
}
