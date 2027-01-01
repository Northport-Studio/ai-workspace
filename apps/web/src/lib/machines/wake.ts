/**
 * Wake a sleeping machine (Wake-on-LAN): `POST /v1/runners/{id}/wake`. A machine the caller may use on the same
 * network (the org's, or their own) sends the magic packet; the API refuses in words when none can (a phone, a box, no
 * address known, nothing online on its network, a relay too old). One call for every Wake button: Machines settings,
 * the org home's machines card, the project home's "Machine offline", the apps page's runner tiles.
 */
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export interface WakeClient {
	wake(id: string, org: string): Promise<{ via: { id: string; name: string }; message: string }>;
}

export const wakeApi: WakeClient = {
	wake: (id, org) => unwrap(api.POST("/v1/runners/{id}/wake", { params: { path: { id } }, body: { org } })),
};

/** Wakes `id`, then toasts what was sent or why it could not be. True when the packet went out. */
export async function wakeMachine(id: string, org: string, deps: { client?: WakeClient; show?: (text: string, tone?: "default" | "error") => void } = {}): Promise<boolean> {
	const show = deps.show ?? ((text, tone) => toasts.show(text, tone));
	try {
		const got = await (deps.client ?? wakeApi).wake(id, org);
		show(got.message);
		return true;
	} catch (err) {
		show(errorText(err), "error");
		return false;
	}
}

/** Whether a machine shows a Wake button: offline, and a computer (a box starts on its own, a phone cannot be woken). */
export const wakeable = (m: { online: boolean; kind: string }): boolean => !m.online && m.kind === "computer";

/** Wakeable and the caller may wake it (`canManage`: an org admin for an org machine, its owner for a personal one). */
export const canWake = (m: { online: boolean; kind: string; canManage?: boolean }): boolean => wakeable(m) && m.canManage === true;
