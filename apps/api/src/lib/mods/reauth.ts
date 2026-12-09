/**
 * Signing in again after a change (the prototype's `mod-change`): when a draft that asks each member for a new key of
 * their own, or a sign-in with more scopes, is approved, every member's keys for that mod are stale until they give it
 * again. Kept as the mod's org value `$reauth` (no values, only names and who gave them); a member's key saved on the
 * setup page, or a sign-in finished, counts as giving it.
 */
import type { ModReauthAsk, ModReauthDto, ModReauthList } from "@yard/shared/contract";
import { reauthAsks, setupStepOf, type ReauthAsk } from "@yard/shared/mod";
import { count, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { orgMember } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { activeMods, getKv, setKv, type ModEntry, type ModPlace } from "./catalog.ts";
import { secretStatus } from "./outside.ts";

export const REAUTH_KEY = "$reauth";

interface Kept {
	at: string;
	asks: ReauthAsk[];
	/** Per member, the asks they gave since. */
	done: Record<string, string[]>;
}

const kvPlace = (orgId: string, modId: string) => ({ orgId, modId, scope: "org" as const, userId: "" });

async function kept(db: Db, orgId: string, modId: string): Promise<Kept | null> {
	const row = await getKv(db, kvPlace(orgId, modId), REAUTH_KEY);
	const value = row?.value as Kept | undefined;
	return value && Array.isArray(value.asks) && value.asks.length ? value : null;
}

/**
 * After a change of a mod is approved: what it newly asks of each member is added to what already waits, and nobody
 * has given it yet. A change that asks nothing new leaves what waits as it is.
 */
export async function markReauth(db: Db, orgId: string, modId: string, before: ModEntry["checked"]["manifest"] | null, after: ModEntry["checked"]["manifest"] | null): Promise<ReauthAsk[]> {
	const asks = reauthAsks(before, after);
	if (!asks.length) return [];
	const old = await kept(db, orgId, modId);
	const merged = new Map((old?.asks ?? []).map((a) => [`${a.kind}:${a.name}`, a]));
	for (const a of asks) {
		const had = merged.get(`${a.kind}:${a.name}`);
		merged.set(`${a.kind}:${a.name}`, had ? { ...a, scopes: [...new Set([...had.scopes, ...a.scopes])] } : a);
	}
	await setKv(db, kvPlace(orgId, modId), REAUTH_KEY, { at: new Date().toISOString(), asks: [...merged.values()], done: {} } satisfies Kept);
	return asks;
}

/** A member gave a key of their own, or finished a sign-in: that ask is no longer theirs to give. */
export async function reauthGiven(db: Db, orgId: string, modId: string, userId: string, ask: { kind: "secret" | "oauth"; name: string }): Promise<void> {
	const value = await kept(db, orgId, modId);
	if (!value?.asks.some((a) => a.kind === ask.kind && a.name === ask.name)) return;
	const mine = new Set(value.done[userId] ?? []);
	const key = `${ask.kind}:${ask.name}`;
	if (mine.has(key)) return;
	mine.add(key);
	await setKv(db, kvPlace(orgId, modId), REAUTH_KEY, { ...value, done: { ...value.done, [userId]: [...mine] } } satisfies Kept);
}

const askKey = (a: Pick<ReauthAsk, "kind" | "name">) => `${a.kind}:${a.name}`;

/**
 * What still waits for a member. A `member-optional` key the org has set does not wait: their runs use the org's
 * until they add their own.
 */
function pending(value: Kept, userId: string, orgHas: ReadonlySet<string>): ReauthAsk[] {
	const done = new Set(value.done[userId] ?? []);
	return value.asks.filter((a) => !done.has(askKey(a)) && !(a.kind === "secret" && orgHas.has(a.name)));
}

async function orgSet(deps: Pick<AppDeps, "sealed" | "secrets">, place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry): Promise<Set<string>> {
	const statuses = await secretStatus(deps, place, entry);
	return new Set(statuses.filter((s) => s.scope === "member-optional" && s.forOrg).map((s) => s.name));
}

/** The mod page's and setup's "Needs more access": what the last change asks, what is still the caller's, and how many members gave it. */
export async function reauthOf(deps: Pick<AppDeps, "db" | "sealed" | "secrets">, place: Pick<ModPlace, "orgId" | "userId">, entry: ModEntry): Promise<ModReauthDto> {
	const value = await kept(deps.db, place.orgId, entry.id);
	const empty: ModReauthDto = { modId: entry.id, asks: [], mine: [], since: null, done: 0, members: 0 };
	if (!value) return empty;
	const orgHas = await orgSet(deps, place, entry);
	const asks: ModReauthAsk[] = value.asks.map((a) => ({ name: a.name, kind: a.kind, scopes: a.scopes, setupStep: a.kind === "secret" ? setupStepOf(entry.checked.setup, a.name) : null }));
	// A person's own mod is theirs alone.
	const [row] = entry.home === "user" ? [{ n: 1 }] : await deps.db.select({ n: count() }).from(orgMember).where(eq(orgMember.orgId, place.orgId));
	const done = Object.keys(value.done).filter((userId) => pending(value, userId, orgHas).length === 0).length;
	return { modId: entry.id, asks, mine: pending(value, place.userId, orgHas).map((a) => a.name), since: value.at, done, members: row?.n ?? 0 };
}

/** Home's Needs you: every mod on here for the caller that waits for them to sign in again. */
export async function reauthList(deps: Pick<AppDeps, "db" | "sealed" | "secrets">, place: ModPlace): Promise<ModReauthList> {
	const items: ModReauthList["items"] = [];
	for (const entry of await activeMods(deps.db, place)) {
		const value = await kept(deps.db, place.orgId, entry.id);
		if (!value) continue;
		const mine = pending(value, place.userId, await orgSet(deps, place, entry));
		if (mine.length) items.push({ modId: entry.id, name: entry.checked.manifest?.name ?? entry.id, asks: mine.map((a) => a.name), since: value.at });
	}
	return { items };
}
