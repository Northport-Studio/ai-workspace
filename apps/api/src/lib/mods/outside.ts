/**
 * Mods, step 2 (plan 04): what a mod needs from outside Yard. Its secrets live in the vault only, under
 * `mod:<org>:<mod>:<NAME>`, for the org (scope org) or each person (scope user); the API never sees their values and
 * passes them to the workspace's computer per call. Its `http` steps go out from that computer, only to the hosts the
 * mod lists under `needs`; a 429 makes the mod wait the time the service asked for.
 */
import { RequestError } from "@yard/shared";
import type { ModSecretStatus, ModStep } from "@yard/shared/contract";
import { hostAllowed, hostOf, modSecrets, networkHosts, secretNeeds, secretToken, secretsIn, setupHost, setupNetworkNeeds, setupStepOf } from "@yard/shared/mod";
import { bindArgs, bindValue, type Scope } from "@yard/shared/view";
import { eq } from "drizzle-orm";
import { runner, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { RunnerCallError } from "../link-registry.ts";
import { customerSecretForRunner, deleteCustomerSecret, hasCustomerSecret, putCustomerSecret, requireOpener, type SecretInput } from "../vault.ts";
import { getKv, setKv, type ModEntry, type ModPlace } from "./catalog.ts";
import { freshenOAuth } from "./oauth.ts";
import { reauthGiven } from "./reauth.ts";

const MAX_BODY = 1_000_000;
export const RATE_LIMIT_KEY = "$rate_limited_until";

export const modSecretName = (orgId: string, modId: string, name: string) => `mod:${orgId}:${modId}:${name}`;

type VaultDeps = Pick<AppDeps, "sealed" | "secrets" | "vaults" | "env">;

/** The secrets a mod lists, and whether each is set for the org and for this person. */
export async function secretStatus(deps: Pick<AppDeps, "sealed" | "secrets">, place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry): Promise<ModSecretStatus[]> {
	const needs = secretNeeds(entry.checked.manifest?.needs ?? []);
	return Promise.all(
		needs.map(async (need) => {
			const key = modSecretName(place.orgId, entry.id, need.name);
			const forOrg = need.scope === "person" ? false : await hasCustomerSecret(deps, "org", place.orgId, key);
			const forMe = need.scope === "org" ? false : await hasCustomerSecret(deps, "user", place.userId, key);
			const ready = need.scope === "org" ? forOrg : need.scope === "person" ? forMe : forMe || forOrg;
			return { name: need.name, scope: need.scope, forOrg, forMe, ready, setupStep: setupStepOf(entry.checked.setup, need.name) };
		}),
	);
}

function needOf(entry: ModEntry, name: string) {
	const need = secretNeeds(entry.checked.manifest?.needs ?? []).find((n) => n.name === name);
	if (!need) throw new RequestError(404, "secret_not_needed", `${entry.id} does not list secret: ${name} under needs`);
	return need;
}

/** Sets a mod's secret for the org or for the caller. An org value is for admins; a person's own is their own. */
export async function putModSecret(deps: VaultDeps & Pick<AppDeps, "db">, place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry, name: string, scope: "org" | "person", input: SecretInput): Promise<void> {
	const need = needOf(entry, name);
	if (scope === "org" && need.scope === "person") throw new RequestError(400, "secret_is_personal", `${name} is each person's own: set it for yourself`);
	if (scope === "person" && need.scope === "org") throw new RequestError(400, "secret_is_org", `${name} is the org's: an admin sets it once`);
	const key = modSecretName(place.orgId, entry.id, name);
	const stored = scope === "org" ? await putCustomerSecret(deps, "org", place.orgId, key, place.orgId, input) : await putCustomerSecret(deps, "user", place.userId, key, place.orgId, input);
	if (!stored) throw new RequestError(400, "secret_required", "Enter a value");
	// A member's own key, given after a change asked for it (reauth.ts).
	if (scope === "person") await reauthGiven(deps.db, place.orgId, entry.id, place.userId, { kind: "secret", name });
}

export async function deleteModSecret(deps: Pick<AppDeps, "sealed" | "secrets">, place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry, name: string, scope: "org" | "person"): Promise<void> {
	needOf(entry, name);
	const key = modSecretName(place.orgId, entry.id, name);
	await deleteCustomerSecret(deps, scope === "org" ? "org" : "user", scope === "org" ? place.orgId : place.userId, key);
}

/** The computer a workspace's mods call out from. */
/**
 * The hosts a mod may call: those it lists, and those of the addresses typed at its setup that it names
 * (`network: setup server.url`, the org's answer to the field `server`, its box `url`).
 */
export async function modHosts(db: AppDeps["db"], place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry): Promise<string[]> {
	const needs = entry.checked.manifest?.needs ?? [];
	const hosts = networkHosts(needs);
	for (const { key, input } of setupNetworkNeeds(needs)) {
		const kept = await getKv(db, { orgId: place.orgId, modId: entry.id, scope: "org", userId: place.userId }, key);
		const address = kept && typeof kept.value === "object" && kept.value ? (kept.value as Record<string, unknown>)[input] : undefined;
		const host = typeof address === "string" ? setupHost(address) : null;
		if (host && !hosts.includes(host)) hosts.push(host);
	}
	return hosts;
}

export async function modsRunner(deps: Pick<AppDeps, "db" | "links">, workspaceId: string): Promise<{ runnerId: string; allowPrivate: boolean }> {
	const [row] = await deps.db
		.select({ runnerId: workspace.runnerId, scope: runner.scope })
		.from(workspace)
		.leftJoin(runner, eq(runner.id, workspace.runnerId))
		.where(eq(workspace.id, workspaceId));
	if (!row?.runnerId || !deps.links.isOnline(row.runnerId)) throw new RequestError(409, "runner_offline", "The workspace's computer is offline, so the mod cannot call outside");

	return { runnerId: row.runnerId, allowPrivate: row.scope !== "official" };
}

export type HttpStep = Extract<ModStep, { type: "http" }>;
export interface HttpOutcome {
	out: { status: number; ok: boolean; headers: Record<string, string>; body: unknown; truncated: boolean };
	note: string;
}

const clock = (d: Date) => d.toISOString().slice(11, 16);

/** Seconds from `Retry-After` (a number or a date), at least a minute and at most a day. */
function retryAfter(value: string | undefined): number {
	const n = Number(value);
	const seconds = Number.isFinite(n) && value ? n : value ? Math.round((Date.parse(value) - Date.now()) / 1000) : 60;
	return Math.min(86_400, Math.max(60, Number.isFinite(seconds) ? seconds : 60));
}

/**
 * Runs one `http` step: binds it (`{{ secrets.NAME }}` to a token the computer fills), checks the host, finds each
 * secret for the person running it, calls the computer, and reads the answer as JSON when it is. A status outside
 * `ok` (2xx by default) fails the step with a note like `GET acme.atlassian.net → 401 · secrets: JIRA_TOKEN`.
 */
export async function runHttpStep(deps: GatherDeps, place: ModPlace, by: string, entry: ModEntry, step: HttpStep, scope: Scope): Promise<HttpOutcome> {
	const manifest = entry.checked.manifest!;
	const kv = { orgId: place.orgId, modId: entry.id, scope: "org" as const, userId: by };
	const waiting = await getKv(deps.db, kv, RATE_LIMIT_KEY);
	if (waiting && typeof waiting.value === "string" && new Date(waiting.value) > new Date()) throw new HttpStepError(`Waiting, rate limited until ${clock(new Date(waiting.value))}`, `${step.method} → 429 (waiting)`);

	const withSecrets = secretScope(manifest, scope);
	const url = String(bindValue(step.url, withSecrets) ?? "");
	const headers = Object.fromEntries(Object.entries(bindArgs(step.headers ?? {}, withSecrets)).map(([k, v]) => [k, String(v ?? "")]));
	const rawBody = step.body === undefined ? null : bindArgs({ v: step.body }, withSecrets).v;
	const body = rawBody === null || rawBody === undefined ? null : typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody);
	if (body !== null && typeof rawBody !== "string" && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) headers["content-type"] = "application/json";
	if (body && body.length > MAX_BODY) throw new HttpStepError("The request body is over 1 MB", null);
	const auth = step.auth ? ("bearer" in step.auth ? { bearer: String(bindValue(step.auth.bearer, withSecrets) ?? "") } : { basic: { user: String(bindValue(step.auth.basic.user, withSecrets) ?? ""), password: String(bindValue(step.auth.basic.password, withSecrets) ?? "") } }) : null;

	const host = hostOf(url);
	const hosts = await modHosts(deps.db, place, entry);
	if (!hostAllowed(url, hosts)) throw new HttpStepError(`Blocked: ${host} is not under needs (network: …)`, `Blocked: ${host} is not under needs (network: …)`);

	const used = secretsIn(JSON.stringify({ url, headers, body, auth }));
	const target = await modsRunner(deps, place.workspaceId).catch((err: unknown) => {
		throw new HttpStepError(err instanceof Error ? err.message : String(err), `${step.method} ${host} · computer offline`);
	});
	const { sealedSecrets, plainSecrets } = await gatherSecrets(deps, place, by, entry, used, (name, why) => new HttpStepError(why, `${step.method} ${host} · secret ${name} is not set`), target);
	const secretNote = used.length ? ` · secrets: ${used.join(", ")}` : "";
	let res: { status: number; headers: Record<string, string>; body: string; truncated: boolean; ms: number };
	try {
		res = (await deps.links.call(
			target.runnerId,
			"mods.http",
			{ workspaceId: place.workspaceId, modId: entry.id, request: { method: step.method, url, headers, body, auth }, sealedSecrets, plainSecrets, allow: hosts, allowPrivate: target.allowPrivate, timeoutMs: (step.timeout ?? 30) * 1000, maxBytes: 2_000_000 },
			{ timeoutMs: (step.timeout ?? 30) * 1000 + 5000 },
		)) as typeof res;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		if (err instanceof RunnerCallError && err.code === "blocked_host") throw new HttpStepError(message, message);
		if (err instanceof RequestError && err.code === "unknown_method") throw new HttpStepError("Update the workspace's computer (yard update) to let mods call outside", null);
		throw new HttpStepError(message, `${step.method} ${host} · ${message}${secretNote}`);
	}

	const note = `${step.method} ${host} → ${res.status}${secretNote}`;
	if (res.status === 429) {
		const until = new Date(Date.now() + retryAfter(res.headers["retry-after"]) * 1000);
		await setKv(deps.db, kv, RATE_LIMIT_KEY, until.toISOString(), Math.ceil((until.getTime() - Date.now()) / 1000));
		throw new HttpStepError(`Rate limited: waiting until ${clock(until)}`, note);
	}
	const ok = step.ok ? step.ok.includes(res.status) : res.status >= 200 && res.status < 300;
	let parsed: unknown = res.body;
	if (/json/i.test(res.headers["content-type"] ?? "") || /^\s*[[{]/.test(res.body)) {
		try {
			parsed = JSON.parse(res.body);
		} catch {
			parsed = res.body;
		}
	}
	if (!ok) throw new HttpStepError(`${step.method} ${host} → ${res.status}`, note);
	return { out: { status: res.status, ok, headers: res.headers, body: parsed, truncated: res.truncated }, note };
}

/** The run's scope with `secrets.NAME` bound to the token the computer fills, for every secret the mod may read. */
export function secretScope(manifest: NonNullable<ModEntry["checked"]["manifest"]>, scope: Scope): Scope {
	return { ...scope, secrets: Object.fromEntries(modSecrets(manifest).map((n) => [n.name, secretToken(n.name)])) };
}

type GatherDeps = Pick<AppDeps, "db" | "links" | "sealed" | "secrets" | "vaults" | "env">;

/**
 * Finds the secrets a step uses for the person running it (their own, or the org's), sealed for the runner, after
 * refreshing an OAuth token that ran out. `fail` makes the error for one that is not set.
 */
export async function gatherSecrets(
	deps: GatherDeps,
	place: ModPlace,
	by: string,
	entry: ModEntry,
	used: string[],
	fail: (name: string, why: string) => Error,
	target: { runnerId: string; allowPrivate: boolean },
): Promise<{ sealedSecrets: Record<string, { sealed: string; aad: string }>; plainSecrets: Record<string, string> }> {
	const all = modSecrets(entry.checked.manifest!);
	const sealedSecrets: Record<string, { sealed: string; aad: string }> = {};
	const plainSecrets: Record<string, string> = {};
	const vault = used.length ? await deps.vaults.requireVault(place.orgId).catch(() => null) : null;
	for (const name of used) {
		const need = all.find((n) => n.name === name);
		if (!need) throw fail(name, `The secret ${name} is not under needs`);
		if (need.oauth) await freshenOAuth(deps, place, by, entry, need.oauth);
		const key = modSecretName(place.orgId, entry.id, name);
		const mine = need.scope !== "org" ? await customerSecretForRunner(deps, "user", by, key, vault?.id) : null;
		const value = mine ?? (need.scope !== "person" ? await customerSecretForRunner(deps, "org", place.orgId, key, vault?.id) : null);
		if (!value) throw fail(name, need.oauth ? `${need.oauth} is not connected${need.scope === "person" ? " for you" : ""}: connect it on the mod's setup page` : `The secret ${name} is not set${need.scope === "person" ? " for you" : ""}: set it on the mod's setup page`);
		if (value.sealed) sealedSecrets[name] = value.sealed;
		else plainSecrets[name] = value.plain;
	}
	if (Object.keys(sealedSecrets).length) await requireOpener(deps, place.orgId, target.runnerId);
	return { sealedSecrets, plainSecrets };
}

/** A failed http step, with the note its log line keeps (what Report broken reads). */
export class HttpStepError extends Error {
	constructor(
		message: string,
		readonly note: string | null,
	) {
		super(message);
	}
}
