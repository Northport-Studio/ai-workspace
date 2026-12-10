/**
 * The computer's side of a mod's OAuth (plan 16). The client id and secret are mod secrets, opened only here.
 * `authorize` fills the client id into the provider's address (it goes to the browser anyway). `token` posts a code
 * or a refresh token to the provider's token address through `mods.http` (only that host, every hop checked) and
 * seals the tokens in the answer for the vault the API named: the API stores them without being able to read them.
 */
import { sealedAad, seal } from "@yard/shared/vault";
import { fillSecrets, hostOf } from "@yard/shared/mod";
import { newId } from "@yard/shared";
import type { MethodResult, ModOAuthTokenValue, runnerMethods, SealTarget } from "@yard/shared/protocol";
import type { z } from "zod";
import { modsHttp, type ModsHttpDeps } from "./mods-http.ts";
import { RpcError } from "./rpc.ts";

type Methods = typeof runnerMethods;
type Params = z.output<Methods["mods.oauth"]["params"]>;

async function sealToken(target: SealTarget | null, value: string): Promise<ModOAuthTokenValue> {
	if (!target) return { value };
	const id = newId("sec");
	return { id, sealed: await seal({ id: target.vaultId, publicKey: target.publicKey }, value, sealedAad(target.scope, target.ownerId, id)) };
}

export async function modsOauth(deps: ModsHttpDeps, p: Params): Promise<MethodResult<Methods, "mods.oauth">> {
	const values: Record<string, string> = { ...p.plainSecrets };
	for (const [name, sealed] of Object.entries(p.sealedSecrets)) values[name] = await deps.open(sealed.sealed, sealed.aad);
	// Into a query or a form, encoded.
	const encoded = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, encodeURIComponent(v)]));
	if (p.op === "authorize") return { url: fillSecrets(p.url, encoded) };
	const body = Object.entries(p.form)
		.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(fillSecrets(v, values))}`)
		.join("&");
	const res = await modsHttp(deps, {
		workspaceId: p.workspaceId,
		modId: p.modId,
		request: { method: "POST", url: p.url, headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body, auth: null },
		// Already filled; passed on so they are masked in any error.
		sealedSecrets: {},
		plainSecrets: values,
		allow: [hostOf(p.url).toLowerCase()],
		allowPrivate: p.allowPrivate,
		timeoutMs: p.timeoutMs,
		maxBytes: 200_000,
	});
	let data: Record<string, unknown>;
	try {
		data = JSON.parse(res.body) as Record<string, unknown>;
	} catch {
		// Some providers answer form-encoded.
		data = Object.fromEntries(new URLSearchParams(res.body));
	}
	if (res.status >= 400 || typeof data.access_token !== "string") {
		const error = typeof data.error === "string" ? data.error : `status ${res.status}`;
		const description = typeof data.error_description === "string" ? `: ${data.error_description.slice(0, 300)}` : "";
		if (res.status >= 500) throw new RpcError("http_failed", `${hostOf(p.url)} → ${res.status}`);
		return { error: `${error}${description}` };
	}
	const expires = Number(data.expires_in);
	return {
		access: await sealToken(p.sealTo, data.access_token),
		refresh: typeof data.refresh_token === "string" && data.refresh_token ? await sealToken(p.sealTo, data.refresh_token) : null,
		expiresIn: Number.isFinite(expires) && expires > 0 ? expires : null,
		error: null,
	};
}
