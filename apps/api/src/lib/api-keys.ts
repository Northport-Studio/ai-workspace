import { isOrgAdmin, type OrgRole, RequestError, sha256Hex } from "@yard/shared";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { apiKey, user } from "../db/schema/index.ts";
import type { UserRow } from "../auth/session.ts";

export const API_KEY_SCOPES = ["read", "write", "runners", "admin"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];
export type ApiKeyRow = typeof apiKey.$inferSelect;

/** What a request authenticated by a key carries next to its user. */
export interface ApiKeyAuth {
	id: string;
	ownerKind: "user" | "org";
	orgId: string | null;
	scopes: ApiKeyScope[];
	/** Org keys: the highest org role the key acts with. */
	role: "admin" | "member" | null;
}

const PREFIX = { user: "yard_pk_", org: "yard_ok_" } as const;
const KEY_PATTERN = /^yard_(pk|ok)_([0-9a-f]{64})([0-9a-f]{8})$/;

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(text: string): string {
	let crc = 0xffffffff;
	for (const byte of new TextEncoder().encode(text)) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
	return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

/**
 * A new secret: `yard_pk_` (personal) or `yard_ok_` (organization), 32 random
 * bytes in hex, and a CRC32 of the rest, so a secret scanner (or the API,
 * before touching the database) can tell a real key from a typo.
 */
export function mintKey(kind: "user" | "org"): { secret: string; prefix: string } {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	const body = `${PREFIX[kind]}${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
	const secret = `${body}${crc32(body)}`;
	return { secret, prefix: secret.slice(0, PREFIX[kind].length + 6) };
}

/** True for something shaped like a key with a valid checksum. */
export function looksLikeKey(token: string): boolean {
	const m = token.match(KEY_PATTERN);
	return !!m && crc32(token.slice(0, -8)) === m[3];
}

export const hashKey = (secret: string): Promise<string> => sha256Hex(secret);

/**
 * The key and its user, or null when the secret is unknown, revoked or
 * expired. A rotated secret keeps working until its grace period ends.
 */
export async function resolveApiKey(db: Db, secret: string): Promise<{ key: ApiKeyRow; user: UserRow } | null> {
	if (!looksLikeKey(secret)) return null;
	const hash = await hashKey(secret);
	const now = new Date();
	const [row] = await db
		.select({ key: apiKey, user })
		.from(apiKey)
		.innerJoin(user, eq(user.id, apiKey.userId))
		.where(and(isNull(apiKey.revokedAt), or(eq(apiKey.tokenHash, hash), and(eq(apiKey.previousTokenHash, hash), gt(apiKey.previousExpiresAt, now)))));
	if (!row || row.user.disabledAt) return null;
	if (row.key.expiresAt && row.key.expiresAt < now) return null;
	return row;
}

/** `lastUsedAt` and `lastUsedIp`, written at most once a minute per key. */
export async function touchApiKey(db: Db, key: ApiKeyRow, ip: string | null): Promise<void> {
	if (key.lastUsedAt && Date.now() - key.lastUsedAt.getTime() < 60_000 && key.lastUsedIp === ip) return;
	await db.update(apiKey).set({ lastUsedAt: new Date(), lastUsedIp: ip }).where(eq(apiKey.id, key.id));
}

export const keyAuth = (key: ApiKeyRow): ApiKeyAuth => ({ id: key.id, ownerKind: key.ownerKind, orgId: key.orgId, scopes: key.scopes as ApiKeyScope[], role: key.role ?? null });

/* ---------------------------------------------------------------------------------------------------------------
 * What a key may call. One place, checked by `requireAuth` for every route.
 * ------------------------------------------------------------------------------------------------------------- */

const match = (pattern: string, path: string): boolean => new RegExp(`^${pattern.replace(/\*/g, "[^/]+")}(/|$)`).test(path);

/** A rule matches a path (with `*` for one segment), optionally only for one method or only the path itself. */
type Rule = { method?: string; writes?: boolean; path: string; exact?: boolean };

/**
 * Never with a key, whoever owns it: managing keys, the session and sign-in
 * settings, signing agents in, connecting GitHub, approving a CLI sign-in,
 * claiming the instance; and nothing that would let a leaked key outlive its
 * revocation or move data elsewhere: who belongs to an org or a workspace
 * (members, invites, sharing, public links to docs), storage credentials and buckets, integration keys,
 * changing people as an instance admin, deleting an org. (Eye of
 * Horus's CLI tokens have the same kind of list.)
 */
const NEVER: Rule[] = [
	{ path: "/v1/me/api-keys" },
	{ path: "/v1/orgs/*/api-keys" },
	{ method: "POST", path: "/v1/auth" },
	{ method: "PUT", path: "/v1/auth" },
	{ method: "PATCH", path: "/v1/auth" },
	{ method: "DELETE", path: "/v1/auth" },
	{ path: "/v1/auth/passkeys" },
	// A password app's password opens it for the browser that gave it, never for a key.
	{ method: "POST", path: "/v1/hosted/apps/unlock" },
	{ path: "/v1/auth/2fa" },
	{ path: "/v1/auth/password" },
	{ path: "/v1/agent-accounts/*/login" },
	// Covered by the rule above; named so the sign-in's terminal (typing into a CLI that is signing in) is never lost from it.
	{ path: "/v1/agent-accounts/*/login/terminal" },
	{ path: "/v1/agent-accounts/*/workspaces" },
	// Which of a person's accounts run in a workspace: theirs to bind, in the app.
	{ path: "/v1/workspaces/*/agent-accounts" },
	// A chat's agent as its own CLI in a terminal: a session that holds its owner's agent credentials.
	{ path: "/v1/chats/*/terminal" },
	{ method: "PATCH", path: "/v1/agent-accounts/*", exact: true },
	{ path: "/v1/github/connect-url" },
	{ path: "/v1/github/pat" },
	// A person's GitHub connections: linking, unlinking and the default are theirs, in the app (DM36).
	{ writes: true, path: "/v1/github/connections" },
	// Connecting a mod's OAuth account stores a person's or the org's token (plan 16).
	{ path: "/v1/workspaces/*/mods/*/oauth" },
	{ path: "/v1/cli/login" },
	// An inbox source holds the token a mail provider posts with (plan W, W30): created, rotated and removed in the app.
	{ path: "/v1/orgs/*/inbox/sources" },
	{ path: "/v1/inbox/sources" },
	// The login vault: a stored sign-in is a credential (DM39), managed in the app only.
	{ path: "/v1/orgs/*/vault/logins" },
	{ path: "/v1/vault/logins" },
	// Connecting a runner mints its tokens: confirmed by a person in the app, never with a key.
	{ path: "/v1/runners/connect" },
	{ path: "/v1/admin/claim" },
	{ path: "/v1/invites" },
	{ writes: true, path: "/v1/orgs/*/invites" },
	{ writes: true, path: "/v1/orgs/*/members" },
	{ writes: true, path: "/v1/workspaces/*/share" },
	// Opening a doc to anyone with a link: a leaked key must not publish what it can read.
	{ writes: true, path: "/v1/workspaces/*/docs/*/share" },
	{ writes: true, path: "/v1/orgs/*/storage" },
	{ writes: true, path: "/v1/me/integrations" },
	{ writes: true, path: "/v1/orgs/*/integrations" },
	// Who may open the org's secrets: setting up the vault, granting and revoking runners (decision 22).
	{ writes: true, path: "/v1/orgs/*/vault" },
	// Naming the org's secrets, entering their values, who sees them (DM38). Asking for one (`…/requests`) holds no value.
	{ method: "POST", path: "/v1/orgs/*/secret-names", exact: true },
	{ method: "PATCH", path: "/v1/orgs/*/secret-names/*", exact: true },
	{ method: "PUT", path: "/v1/orgs/*/secret-names/*/value", exact: true },
	// A machine code makes a machine and its setup token (O19); buying a plan or backup is for a person, signed in (O26).
	{ method: "POST", path: "/v1/orgs/*/machine-codes", exact: true },
	{ method: "POST", path: "/v1/orgs/*/billing/checkout", exact: true },
	{ method: "POST", path: "/v1/orgs/*/billing/portal", exact: true },
	{ method: "PUT", path: "/v1/orgs/*/backup", exact: true },
	// A spend cap is a person's to set, in the app (DM28).
	{ method: "PUT", path: "/v1/agent-accounts/*/cap", exact: true },
	{ writes: true, path: "/v1/admin/storage" },
	{ writes: true, path: "/v1/admin/users" },
	{ writes: true, path: "/v1/admin/settings" },

	{ method: "DELETE", path: "/v1/orgs/*", exact: true },
	// Handing the org to someone else is for its owner, signed in (O15).
	{ method: "POST", path: "/v1/orgs/*/transfer", exact: true },
];

/** A person's own things: an org key, which acts for an organization, does not reach them. */
const PERSONAL: Rule[] = [
	{ path: "/v1/auth" },
	{ path: "/v1/me" },
	{ path: "/v1/agent-accounts" },
	{ path: "/v1/notifications" },
	{ path: "/v1/github/me" },
	{ path: "/v1/github/connections" },
	{ path: "/v1/invites/*/accept" },
	{ path: "/v1/admin" },
	{ path: "/v1/orgs", exact: true },
	// A project secret is sealed on the person's own machine (`yard secrets set`): their key, not the org's.
	{ method: "PUT", path: "/v1/projects/*/secrets/*", exact: true },
];

const RUNNER_PATHS = ["/v1/orgs/*/runners", "/v1/admin/runners", "/v1/me/runners"];

/** Null when the key may make this call, else the refusal. Role checks still follow in the route itself. */
export function keyRefusal(key: ApiKeyAuth, isAdmin: boolean, method: string, path: string): RequestError | null {
	const writing = method !== "GET" && method !== "HEAD";
	const rule = (r: Rule) => (!r.method || r.method === method) && (!r.writes || writing) && (r.exact ? new RegExp(`^${r.path.replace(/\*/g, "[^/]+")}$`).test(path) : match(r.path, path));
	if (NEVER.some(rule)) return new RequestError(403, "key_not_allowed", "This cannot be done with an API key. Sign in to the app to do it.");
	if (key.ownerKind === "org" && PERSONAL.some(rule)) return new RequestError(403, "key_not_allowed", "An organization key cannot reach a person's own settings.");
	// Signing the CLI out revokes the calling key itself, whatever it may otherwise do.
	if (path === "/v1/cli/logout") return null;
	const need = (scope: ApiKeyScope) => (key.scopes.includes(scope) ? null : new RequestError(403, "key_scope", `This API key needs the \`${scope}\` scope for this.`));
	if (match("/v1/admin", path)) return key.ownerKind !== "user" || !isAdmin ? new RequestError(403, "forbidden") : (need("admin") ?? (RUNNER_PATHS.some((p) => match(p, path)) ? need("runners") : null));
	if (RUNNER_PATHS.some((p) => match(p, path))) return need("runners");
	return method === "GET" || method === "HEAD" ? need("read") : need("write");
}

const RANK: Record<OrgRole, number> = { guest: -2, viewer: -1, member: 0, admin: 1, owner: 2 };

/**
 * The org role a request acts with. For an org key: 404 outside its own
 * organization, and never more than the key's role (nor than the creator's
 * current role, which is what `role` already is).
 */
export function roleThroughKey(key: ApiKeyAuth | undefined, orgId: string, role: OrgRole): OrgRole | null {
	if (!key || key.ownerKind === "user") return role;
	if (key.orgId !== orgId) return null;
	const cap = key.role ?? "member";
	return RANK[cap] < RANK[role] ? cap : role;
}

/** Org keys are minted with at most the creator's role, and only org admins mint them. */
export function checkOrgKeyRole(creatorRole: OrgRole, wanted: "admin" | "member"): void {
	if (!isOrgAdmin(creatorRole)) throw new RequestError(403, "forbidden", "Only org admins can create organization keys.");
	if (RANK[wanted] > RANK[creatorRole]) throw new RequestError(403, "forbidden");
}
