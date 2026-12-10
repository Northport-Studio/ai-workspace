/**
 * A mod's OAuth (plan 16): a provider in `mod.json` (`oauth.<provider>`: authorize and token addresses, scopes, a
 * client id that is a mod secret) that a member connects from the mod's setup page. Authorization code with PKCE.
 *
 * The token is a mod secret like any other, `OAUTH_<PROVIDER>` (and `OAUTH_<PROVIDER>_REFRESH`), the person's own or
 * the org's: the workspace's computer gets it from the provider and seals it for the org vault before it comes back,
 * so the API stores it without being able to read it. When it runs out (its expiry is in the mod's KV) the next step
 * that reads it refreshes it first, on the computer, the same way.
 */
import { createHash } from "node:crypto";
import { randomToken, RequestError } from "@yard/shared";
import { oauthRefreshName, oauthSecretName, type ModOAuthProvider, type ModOAuthStatus } from "@yard/shared/contract";
import { secretToken, secretsIn } from "@yard/shared/mod";
import type { ModOAuthTokenValue, SealTarget } from "@yard/shared/protocol";
import { bindValue } from "@yard/shared/view";
import type { AppDeps } from "../../deps.ts";
import { OneTimeStates } from "../one-time.ts";
import { customerSecretForRunner, deleteCustomerSecret, hasCustomerSecret, putCustomerSecret, requireOpener } from "../vault.ts";
import { getKv, setKv, type KvPlace, type ModEntry, type ModPlace } from "./catalog.ts";
import { gatherSecrets, modSecretName, modsRunner, secretScope } from "./outside.ts";
import { reauthGiven } from "./reauth.ts";

export type OAuthDeps = Pick<AppDeps, "db" | "links" | "sealed" | "secrets" | "vaults" | "env">;

/** Refresh this long before the provider's expiry. */
const EARLY_MS = 60_000;
const TOKEN_TIMEOUT_MS = 20_000;

export interface OAuthFlow {
	orgId: string;
	workspaceId: string;
	userId: string;
	projectId: string | null;
	modId: string;
	provider: string;
	scope: "person" | "org";
	verifier: string;
	next: string;
}

/** Started connects, by `state`; the callback takes each once. */
export const modOAuthStates = new OneTimeStates<OAuthFlow>();
export const MOD_OAUTH_CALLBACK = "/v1/mods/oauth/callback";
export const modOAuthRedirect = (env: AppDeps["env"]) => `${env.PUBLIC_API_URL}${MOD_OAUTH_CALLBACK}`;

const kvKey = (provider: string) => `$oauth:${provider}`;

export function providerOf(entry: ModEntry, provider: string): ModOAuthProvider {
	const def = entry.checked.manifest?.oauth?.[provider];
	if (!def) throw new RequestError(404, "oauth_not_found", `${entry.id} has no OAuth provider "${provider}"`);
	return def;
}

/** Whose token: the org's, or the person's (`by`). */
const ownerOf = (def: ModOAuthProvider, place: Pick<ModPlace, "orgId">, by: string) => (def.scope === "org" ? { scope: "org" as const, ownerId: place.orgId } : { scope: "user" as const, ownerId: by });
const kvPlace = (def: ModOAuthProvider, place: Pick<ModPlace, "orgId">, modId: string, by: string): KvPlace => ({ orgId: place.orgId, modId, scope: def.scope === "org" ? "org" : "member", userId: by });

/** The client id and secret, with `{{ secrets.NAME }}` as tokens the computer fills, and the secrets they read. */
function client(entry: ModEntry, def: ModOAuthProvider): { id: string; secret: string | null; used: string[] } {
	const scope = secretScope(entry.checked.manifest!, {});
	const id = String(bindValue(def.clientId, scope) ?? "");
	const secret = def.clientSecret ? String(bindValue(def.clientSecret, scope) ?? "") : null;
	return { id, secret, used: secretsIn(`${id} ${secret ?? ""}`) };
}

async function sealTarget(deps: Pick<AppDeps, "vaults">, orgId: string, owner: { scope: "user" | "org"; ownerId: string }): Promise<SealTarget | null> {
	const vault = await deps.vaults.requireVault(orgId).catch(() => null);
	return vault ? { vaultId: vault.id, publicKey: vault.publicKey, scope: owner.scope, ownerId: owner.ownerId } : null;
}

const pkce = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
const missing = (_name: string, why: string) => new RequestError(409, "secret_missing", why);

/**
 * Starts a connect: the provider's authorize address, with this flow's `state` and PKCE challenge. A client id that is
 * a mod secret is filled in by the workspace's computer (it goes to the browser anyway).
 */
export async function startOAuth(deps: OAuthDeps, place: ModPlace, entry: ModEntry, provider: string, input: { isAdmin: boolean; next: string }): Promise<{ url: string; state: string }> {
	const def = providerOf(entry, provider);
	if (def.scope === "org" && !input.isAdmin) throw new RequestError(403, "forbidden", `Only org admins can connect ${def.label ?? provider} for the org.`);
	const target = await modsRunner(deps, place.workspaceId);
	const c = client(entry, def);
	const verifier = randomToken(32);
	const state = modOAuthStates.issue({ orgId: place.orgId, workspaceId: place.workspaceId, userId: place.userId, projectId: place.projectId ?? null, modId: entry.id, provider, scope: def.scope, verifier, next: input.next });
	const url = new URL(def.authorize);
	url.searchParams.set("response_type", "code");
	url.searchParams.set("redirect_uri", modOAuthRedirect(deps.env));
	if (def.scopes.length) url.searchParams.set("scope", def.scopes.join(" "));
	url.searchParams.set("state", state);
	url.searchParams.set("code_challenge", pkce(verifier));
	url.searchParams.set("code_challenge_method", "S256");
	// The id goes in last and as it is: a secret's token is filled (and encoded) on the computer.
	const withId = `${url.toString()}&client_id=${c.used.length ? c.id : encodeURIComponent(c.id)}`;
	if (!c.used.length) return { url: withId, state };
	const { sealedSecrets, plainSecrets } = await gatherSecrets(deps, place, place.userId, entry, c.used, missing, target);
	const res = await deps.links.call(target.runnerId, "mods.oauth", { op: "authorize", workspaceId: place.workspaceId, modId: entry.id, url: withId, sealedSecrets, plainSecrets }, { timeoutMs: TOKEN_TIMEOUT_MS });
	if (!res.url) throw new RequestError(502, "oauth_failed", "The workspace's computer did not build the address");
	return { url: res.url, state };
}

/** Asks the provider for tokens on the computer (`mods.oauth` token) and keeps them. */
async function exchange(deps: OAuthDeps, place: ModPlace, by: string, entry: ModEntry, provider: string, form: Record<string, string>, extra: Record<string, { sealed: string; aad: string } | string>): Promise<void> {
	const def = providerOf(entry, provider);
	const owner = ownerOf(def, place, by);
	const target = await modsRunner(deps, place.workspaceId);
	const c = client(entry, def);
	const { sealedSecrets, plainSecrets } = await gatherSecrets(deps, place, by, entry, c.used, missing, target);
	for (const [name, value] of Object.entries(extra)) {
		if (typeof value === "string") plainSecrets[name] = value;
		else sealedSecrets[name] = value;
	}
	if (Object.keys(sealedSecrets).length) await requireOpener(deps, place.orgId, target.runnerId);
	const sealTo = await sealTarget(deps, place.orgId, owner);
	const res = await deps.links.call(
		target.runnerId,
		"mods.oauth",
		{ op: "token", workspaceId: place.workspaceId, modId: entry.id, url: def.token, form: { ...form, client_id: c.id, ...(c.secret ? { client_secret: c.secret } : {}) }, sealedSecrets, plainSecrets, allowPrivate: target.allowPrivate, sealTo, timeoutMs: TOKEN_TIMEOUT_MS },
		{ timeoutMs: TOKEN_TIMEOUT_MS + 5000 },
	);
	if (res.error || !res.access) throw new RequestError(502, "oauth_refused", `${def.label ?? provider} refused: ${res.error ?? "no token"}`);
	await storeTokens(deps, place, by, entry, provider, { access: res.access, refresh: res.refresh ?? null, expiresIn: res.expiresIn ?? null });
}

/** Keeps a provider's tokens as the mod's secrets, and when the access token runs out. */
export async function storeTokens(deps: OAuthDeps, place: Pick<ModPlace, "orgId">, by: string, entry: ModEntry, provider: string, tokens: { access: ModOAuthTokenValue; refresh: ModOAuthTokenValue | null; expiresIn: number | null }): Promise<void> {
	const def = providerOf(entry, provider);
	const owner = ownerOf(def, place, by);
	const put = (name: string, value: ModOAuthTokenValue) => putCustomerSecret(deps, owner.scope, owner.ownerId, modSecretName(place.orgId, entry.id, name), place.orgId, "sealed" in value ? { sealed: value } : { value: value.value });
	await put(oauthSecretName(provider), tokens.access);
	// A refresh that gives no new refresh token keeps the old one.
	if (tokens.refresh) await put(oauthRefreshName(provider), tokens.refresh);
	const expiresAt = tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString() : null;
	await setKv(deps.db, kvPlace(def, place, entry.id, by), kvKey(provider), { expiresAt, at: new Date().toISOString() });
}

/** Finishes a connect from the provider's redirect: the code for tokens, on the computer. */
export async function finishOAuth(deps: OAuthDeps, flow: OAuthFlow, entry: ModEntry, code: string): Promise<void> {
	const place: ModPlace = { orgId: flow.orgId, workspaceId: flow.workspaceId, userId: flow.userId, projectId: flow.projectId };
	await exchange(deps, place, flow.userId, entry, flow.provider, { grant_type: "authorization_code", code, redirect_uri: modOAuthRedirect(deps.env), code_verifier: flow.verifier }, {});
	// A sign-in finished after a change asked for more (reauth.ts); a refresh does not count.
	await reauthGiven(deps.db, flow.orgId, entry.id, flow.userId, { kind: "oauth", name: flow.provider });
}

const refreshing = new Map<string, Promise<void>>();

/**
 * Before a step reads `OAUTH_<PROVIDER>`: refreshes the token when it ran out (or is about to), once at a time per
 * token. A token with no expiry, or no refresh token, is used as it is.
 */
export async function freshenOAuth(deps: OAuthDeps, place: ModPlace, by: string, entry: ModEntry, provider: string): Promise<void> {
	const def = providerOf(entry, provider);
	const owner = ownerOf(def, place, by);
	const kv = await getKv(deps.db, kvPlace(def, place, entry.id, by), kvKey(provider));
	const expiresAt = (kv?.value as { expiresAt?: string | null } | undefined)?.expiresAt;
	if (!expiresAt || new Date(expiresAt).getTime() - EARLY_MS > Date.now()) return;
	const key = `${place.orgId}:${entry.id}:${provider}:${owner.ownerId}`;
	const running = refreshing.get(key);
	if (running) return running;
	const job = (async () => {
		const vault = await deps.vaults.requireVault(place.orgId).catch(() => null);
		const refresh = await customerSecretForRunner(deps, owner.scope, owner.ownerId, modSecretName(place.orgId, entry.id, oauthRefreshName(provider)), vault?.id);
		if (!refresh) return;
		const name = oauthRefreshName(provider);
		try {
			await exchange(deps, place, by, entry, provider, { grant_type: "refresh_token", refresh_token: secretToken(name) }, { [name]: refresh.sealed ?? refresh.plain });
		} catch (err) {
			const why = err instanceof Error ? err.message : String(err);
			throw new RequestError(409, "oauth_expired", `The ${def.label ?? provider} token ran out and could not be refreshed (${why}): connect it again on the mod's setup page`);
		}
	})().finally(() => refreshing.delete(key));
	refreshing.set(key, job);
	return job;
}

/** The mod's providers, and whether the caller's runs have a token. */
export async function oauthStatus(deps: Pick<AppDeps, "db" | "sealed" | "secrets">, place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry, isAdmin: boolean): Promise<ModOAuthStatus[]> {
	return Promise.all(
		Object.entries(entry.checked.manifest?.oauth ?? {}).map(async ([provider, def]) => {
			const owner = ownerOf(def, place, place.userId);
			const connected = await hasCustomerSecret(deps, owner.scope, owner.ownerId, modSecretName(place.orgId, entry.id, oauthSecretName(provider)));
			const kv = connected ? await getKv(deps.db, kvPlace(def, place, entry.id, place.userId), kvKey(provider)) : null;
			const expiresAt = (kv?.value as { expiresAt?: string | null } | undefined)?.expiresAt ?? null;
			return { provider, label: def.label ?? provider, scope: def.scope, connected, expiresAt, canConnect: def.scope === "person" || isAdmin };
		}),
	);
}

/** Forgets the tokens (the provider may keep the grant: the member revokes it there). */
export async function disconnectOAuth(deps: Pick<AppDeps, "db" | "sealed" | "secrets">, place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry, provider: string, isAdmin: boolean): Promise<void> {
	const def = providerOf(entry, provider);
	if (def.scope === "org" && !isAdmin) throw new RequestError(403, "forbidden", `Only org admins can disconnect ${def.label ?? provider} for the org.`);
	const owner = ownerOf(def, place, place.userId);
	for (const name of [oauthSecretName(provider), oauthRefreshName(provider)]) await deleteCustomerSecret(deps, owner.scope, owner.ownerId, modSecretName(place.orgId, entry.id, name));
	await setKv(deps.db, kvPlace(def, place, entry.id, place.userId), kvKey(provider), null);
}
