import { directProofMessage } from "@yard/shared/protocol";

/**
 * Local direct (Yard for desktop): before a ticket goes to the loopback address the window's shell names, the runner
 * listening there proves it holds the device key Yard pinned for this computer's runner. Another program on the same
 * port cannot sign the fresh nonce, so it never sees a ticket.
 */

const fromBase64 = (s: string): Uint8Array<ArrayBuffer> =>Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A fresh nonce in the form the runner accepts (base64url, 32 characters). */
export function proofNonce(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(24));
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Whether the runner at `base` (a loopback origin) signs a fresh nonce with `deviceKey` (raw Ed25519, base64). */
export async function localRunnerProven(base: string, deviceKey: string, fetchFn: typeof fetch = fetch): Promise<boolean> {
	try {
		const url = new URL(base);
		if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return false;
		const nonce = proofNonce();
		const res = await fetchFn(`${url.origin}/.well-known/yard-runner?nonce=${nonce}`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
		if (!res.ok) return false;
		const body = (await res.json()) as { runner?: unknown; signature?: unknown };
		if (body.runner !== "yard" || typeof body.signature !== "string") return false;
		const key = await crypto.subtle.importKey("raw", fromBase64(deviceKey), { name: "Ed25519" }, false, ["verify"]);
		return await crypto.subtle.verify({ name: "Ed25519" }, key, fromBase64(body.signature), new TextEncoder().encode(directProofMessage(nonce)));
	} catch {
		return false;
	}
}
