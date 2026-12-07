/**
 * A mod's `http` step (plan 04), run on this computer. The API sends the request with `⟦yard-secret:NAME⟧` tokens
 * where secrets go and the values sealed to the org vault; they are opened in this process, put in place just before
 * the call, and masked out of the answer. Every hop, redirects included, goes through the same allowlist as a
 * script's egress proxy (`resolveEgress`, egress-proxy.ts): a host the mod lists under `needs` (`allow`), resolved
 * here, every address public unless listed as itself (or, on a computer that allows private addresses, anything but
 * the metadata address), and the request sent to that checked address. Anything else is `blocked_host`.
 */
import { sendPinnedRequest } from "@yard/monitors";
import { fillSecrets, hostAllowed, hostOf, maskSecrets } from "@yard/shared/mod";
import type { MethodResult, runnerMethods } from "@yard/shared/protocol";
import type { z } from "zod";
import { EgressRefused, resolveEgress, type EgressPolicy, type EgressResolve } from "./egress-proxy.ts";
import { log } from "./log.ts";
import { RpcError } from "./rpc.ts";

type Methods = typeof runnerMethods;
type Params = z.output<Methods["mods.http"]["params"]>;
type RunnerMethodResult<M extends keyof Methods> = MethodResult<Methods, M>;
const MAX_HOPS = 5;
const REDIRECTS = [301, 302, 303, 307, 308];

export interface ModsHttpDeps {
	/** Opens one sealed value (the vault). */
	open: (sealed: string, aad: string) => Promise<string>;
	/** For tests: what sends one hop (in place of the check and the pinned request). */
	fetchHop?: (url: string, init: RequestInit, allowPrivate: boolean) => Promise<Response>;
	/** For tests: what names resolve to. */
	resolve?: EgressResolve;
}

const blocked = (url: string) => new RpcError("blocked_host", `Blocked: ${hostOf(url)} is not under needs (network: …)`);

/** One hop: checked by the egress allowlist, then sent to the address that was checked. */
async function hop(url: string, init: RequestInit, policy: EgressPolicy, resolve?: EgressResolve): Promise<Response> {
	const parsed = new URL(url);
	const port = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80));
	const to = await resolveEgress(parsed.hostname, port, policy, resolve);
	return sendPinnedRequest({ url: parsed, address: to.address, family: to.family, init: { ...init, redirect: "manual" } });
}

async function readCapped(res: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
	const reader = res.body?.getReader();
	if (!reader) return { text: "", truncated: false };
	const chunks: Uint8Array[] = [];
	let size = 0;
	let truncated = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (size + value.length > maxBytes) {
			chunks.push(value.subarray(0, maxBytes - size));
			truncated = true;
			await reader.cancel().catch(() => {});
			break;
		}
		chunks.push(value);
		size += value.length;
	}
	return { text: new TextDecoder().decode(Buffer.concat(chunks)), truncated };
}

export async function modsHttp(deps: ModsHttpDeps, p: Params): Promise<RunnerMethodResult<"mods.http">> {
	const values: Record<string, string> = { ...p.plainSecrets };
	for (const [name, sealed] of Object.entries(p.sealedSecrets)) values[name] = await deps.open(sealed.sealed, sealed.aad);
	const fill = (text: string) => fillSecrets(text, values);
	let url = fill(p.request.url);
	if (!hostAllowed(url, p.allow)) throw blocked(url);
	const headers: Record<string, string> = {};
	for (const [k, v] of Object.entries(p.request.headers)) headers[k] = fill(v);
	const auth = p.request.auth;
	if (auth && "bearer" in auth) headers.authorization = `Bearer ${fill(auth.bearer)}`;
	else if (auth) headers.authorization = `Basic ${Buffer.from(`${fill(auth.basic.user)}:${fill(auth.basic.password)}`).toString("base64")}`;
	if (headers.authorization) values.$authorization = headers.authorization.replace(/^(Bearer|Basic) /, "");
	let init: RequestInit = { method: p.request.method, headers, body: p.request.body === null ? undefined : fill(p.request.body), signal: AbortSignal.timeout(p.timeoutMs) };
	const policy: EgressPolicy = { allow: p.allow, allowPrivate: p.allowPrivate };
	const send = (to: string, how: RequestInit) => (deps.fetchHop ? deps.fetchHop(to, how, p.allowPrivate) : hop(to, how, policy, deps.resolve));
	const started = performance.now();
	let res: Response;
	for (let hops = 0; ; hops++) {
		res = await send(url, init).catch((err: unknown) => {
			if (err instanceof EgressRefused) {
				log.warn("egress_blocked", { workspaceId: p.workspaceId, modId: p.modId, method: p.request.method, host: err.host, port: err.port, reason: err.reason });
				throw new RpcError("blocked_host", err.message);
			}
			const message = err instanceof Error ? err.message : String(err);
			throw new RpcError(/timeout|abort/i.test(message) ? "timeout" : "http_failed", maskSecrets(`${p.request.method} ${hostOf(url)}: ${message}`, values));
		});
		if (!REDIRECTS.includes(res.status)) break;
		const location = res.headers.get("location");
		if (!location) break;
		if (hops >= MAX_HOPS) throw new RpcError("http_failed", `${hostOf(url)} redirected more than ${MAX_HOPS} times`);
		const next = new URL(location, url).toString();
		if (!hostAllowed(next, p.allow)) throw blocked(next);
		// A redirect to another host does not take the credentials along.
		const sameHost = new URL(next).host === new URL(url).host;
		const nextHeaders = sameHost ? headers : Object.fromEntries(Object.entries(headers).filter(([k]) => !/^(authorization|cookie|x-api-key)$/i.test(k)));
		init = res.status === 303 || ((res.status === 301 || res.status === 302) && p.request.method === "POST") ? { ...init, method: "GET", body: undefined, headers: nextHeaders } : { ...init, headers: nextHeaders };
		url = next;
	}
	const { text, truncated } = await readCapped(res, p.maxBytes);
	const outHeaders: Record<string, string> = {};
	res.headers.forEach((value, key) => {
		if (!/^set-cookie$/i.test(key)) outHeaders[key] = maskSecrets(value, values);
	});
	return { status: res.status, headers: outHeaders, body: maskSecrets(text, values), truncated, ms: Math.round(performance.now() - started) };
}
