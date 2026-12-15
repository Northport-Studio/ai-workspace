import { canEditWorkspace, RequestError } from "@yard/shared";
import { directProofMessage, type DirectTicketPayload } from "@yard/shared/protocol";
import { and, eq, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { directTicket, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireSheetPath, workspaceAccess } from "./workspace-scope.ts";

const TICKET_TTL_MS = 60_000;
/** How long a local preview's cookie, opened with one `preview` ticket, may be rechecked (as the relayed preview's cookie). */
export const PREVIEW_SESSION_MS = 12 * 3600_000;
const SECRET = { scope: "instance" as const, owner: "direct", name: "ticket-key" };
const b64url = (bytes: Uint8Array | ArrayBuffer) => Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes).toString("base64url");

interface TicketKey {
	kid: string;
	publicKey: string;
	privateKey: CryptoKey;
}

/**
 * Direct runner domains: tickets that let a browser open a terminal or read a
 * file straight from a runner's own https address instead of through the API.
 *
 * The API signs a ticket (Ed25519; the private key is sealed in `secret`, the
 * public key goes to runners in `welcome`), the runner checks the signature
 * and then asks once, with `direct.authorize`, whether the ticket is still
 * good: unused, unexpired, and its person still allowed. Session cookies and
 * API keys never reach the runner.
 */
export class DirectTickets {
	private key: Promise<TicketKey> | null = null;

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.links.handle("direct.authorize", async (runnerId, params) => {
			await this.authorize(runnerId, params.ticketId, params.path);
			return { ok: true as const };
		});
		this.deps.links.handle("direct.recheck", async (runnerId, params) => {
			await this.recheck(runnerId, params.ticketId);
			return { ok: true as const };
		});
		// Used tickets and expired ones are of no further use; a preview's ticket is asked again while its cookie lasts.
		this.deps.scheduler.every("direct-tickets-sweep", 10 * 60_000, () =>
			this.deps.db
				.delete(directTicket)
				.where(or(and(ne(directTicket.purpose, "preview"), lt(directTicket.expiresAt, new Date(Date.now() - 3600_000))), lt(directTicket.expiresAt, new Date(Date.now() - PREVIEW_SESSION_MS - 3600_000)))),
		);
	}

	private loadKey(): Promise<TicketKey> {
		this.key ??= (async () => {
			const { secrets } = this.deps;
			const saved = await secrets.get(SECRET.scope, SECRET.owner, SECRET.name);
			if (saved) {
				const parsed = JSON.parse(saved) as { kid: string; publicKey: string; privateKey: string };
				return { kid: parsed.kid, publicKey: parsed.publicKey, privateKey: await crypto.subtle.importKey("pkcs8", Buffer.from(parsed.privateKey, "base64"), { name: "Ed25519" }, false, ["sign"]) };
			}
			const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as unknown as CryptoKeyPair;
			const kid = `k${Date.now().toString(36)}`;
			const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64");
			const privateKey = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
			await secrets.put(SECRET.scope, SECRET.owner, SECRET.name, JSON.stringify({ kid, publicKey, privateKey }));
			return { kid, publicKey, privateKey: pair.privateKey };
		})();
		return this.key;
	}

	/** The keys runners check tickets with (sent in `welcome`). */
	async publicKeys(): Promise<{ kid: string; publicKey: string }[]> {
		const key = await this.loadKey();
		return [{ kid: key.kid, publicKey: key.publicKey }];
	}

	/** A ticket for one connection, valid for a minute. */
	async issue(input: { runnerId: string; userId: string; workspaceId: string; container: string | null; purpose: "terminal" | "file" | "upload" | "logs" | "preview"; terminalId?: string; instanceId?: string; project?: string; port?: number; path?: string; size?: number }): Promise<{ ticket: string; expiresAt: Date }> {
		const key = await this.loadKey();
		const expiresAt = new Date(Date.now() + TICKET_TTL_MS);
		const [row] = await this.deps.db.insert(directTicket).values({ runnerId: input.runnerId, userId: input.userId, workspaceId: input.workspaceId, purpose: input.purpose, expiresAt }).returning({ id: directTicket.id });
		const payload: DirectTicketPayload = {
			tid: row!.id,
			kid: key.kid,
			aud: input.runnerId,
			sub: input.userId,
			ws: input.workspaceId,
			ctr: input.container,
			purpose: input.purpose,
			...(input.terminalId ? { terminalId: input.terminalId } : {}),
			...(input.instanceId ? { instanceId: input.instanceId } : {}),
			...(input.project ? { project: input.project } : {}),
			...(input.port !== undefined ? { port: input.port } : {}),
			...(input.path !== undefined ? { path: input.path } : {}),
			...(input.size !== undefined ? { size: input.size } : {}),
			exp: Math.floor(expiresAt.getTime() / 1000),
		};
		const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
		const signature = await crypto.subtle.sign({ name: "Ed25519" }, key.privateKey, new TextEncoder().encode(body));
		return { ticket: `${body}.${b64url(signature)}`, expiresAt };
	}

	/** Signs any payload with the ticket key (`kid` is set to the key's): tunnel tickets to the edge use it too. */
	async sign<T extends { kid: string }>(payload: Omit<T, "kid">): Promise<string> {
		const key = await this.loadKey();
		const body = Buffer.from(JSON.stringify({ ...payload, kid: key.kid })).toString("base64url");
		const signature = await crypto.subtle.sign({ name: "Ed25519" }, key.privateKey, new TextEncoder().encode(body));
		return `${body}.${b64url(signature)}`;
	}

	/** The payload of something `sign` made, or null when the signature does not hold. */
	async open(raw: string): Promise<unknown> {
		const key = await this.loadKey();
		const [body, signature] = raw.split(".");
		if (!body || !signature) return null;
		try {
			const verifyKey = await crypto.subtle.importKey("raw", Buffer.from(key.publicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
			if (!(await crypto.subtle.verify({ name: "Ed25519" }, verifyKey, Buffer.from(signature, "base64url"), new TextEncoder().encode(body)))) return null;
			return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
		} catch {
			return null;
		}
	}

	/** One use per ticket, for the runner it names, while its person still has the access it needs. */
	async authorize(runnerId: string, ticketId: string, path?: string): Promise<void> {
		const { db } = this.deps;
		const [claimed] = await db
			.update(directTicket)
			.set({ usedAt: new Date() })
			.where(and(eq(directTicket.id, ticketId), eq(directTicket.runnerId, runnerId), isNull(directTicket.usedAt)))
			.returning();
		if (!claimed) throw new RequestError(403, "ticket_refused", "This ticket was already used or is not for this computer.");
		if (claimed.expiresAt < new Date()) throw new RequestError(403, "ticket_expired", "This ticket has expired.");
		const access = await workspaceAccess(db, claimed.userId, claimed.workspaceId);
		// An app's log is on the runner that hosts the app, which need not be the workspace's (the ticket names it).
		if (!access || (claimed.purpose !== "logs" && access.workspace.runnerId !== runnerId)) throw new RequestError(403, "ticket_refused", "This person no longer has access to that workspace here.");
		if (claimed.purpose === "terminal" && !canEditWorkspace(access.role)) throw new RequestError(403, "ticket_refused", "Viewers do not get a terminal.");
		// An upload writes, as the relayed upload route does: editors only (the path is signed into the ticket).
		if (claimed.purpose === "upload" && !canEditWorkspace(access.role)) throw new RequestError(403, "ticket_refused", "Viewers cannot upload files.");
		// A file of the workspace root (the runner names it) in a tab's folder needs that tab to be this workspace's, as through the API.
		if (claimed.purpose === "file" && path !== undefined) {
			await requireSheetPath(db, claimed.userId, claimed.workspaceId, path, "view").catch(() => {
				throw new RequestError(403, "ticket_refused", "This person may not open that file.");
			});
		}
	}

	/**
	 * A local preview's cookie, again: its `preview` ticket was used once (`authorize`) and is asked about while the cookie
	 * lasts, so a person removed from the workspace loses the preview within half a minute, as through the relay.
	 */
	async recheck(runnerId: string, ticketId: string): Promise<void> {
		const { db } = this.deps;
		const [row] = await db
			.select()
			.from(directTicket)
			.where(and(eq(directTicket.id, ticketId), eq(directTicket.runnerId, runnerId), eq(directTicket.purpose, "preview"), isNotNull(directTicket.usedAt)));
		if (!row || row.createdAt.getTime() + PREVIEW_SESSION_MS < Date.now()) throw new RequestError(403, "ticket_refused", "Open the preview again from Yard.");
		const access = await workspaceAccess(db, row.userId, row.workspaceId);
		if (!access || access.workspace.runnerId !== runnerId) throw new RequestError(403, "ticket_refused", "This person no longer has access to that workspace here.");
	}

	/**
	 * Asks `<url>/.well-known/yard-runner` to prove it is this runner: it must sign a fresh nonce with the device key
	 * the runner is pinned to. Records the result on the runner.
	 */
	async verify(row: typeof runner.$inferSelect, fetcher: typeof fetch = fetch): Promise<"ok" | "unreachable"> {
		if (!row.directUrl) return "unreachable";
		let status: "ok" | "unreachable" = "unreachable";
		let error: string | null = null;
		try {
			if (!row.devicePublicKey) throw new Error("the computer is not pinned to a machine");
			const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
			const res = await fetcher(`${row.directUrl}/.well-known/yard-runner?nonce=${nonce}`, { signal: AbortSignal.timeout(5_000) });
			if (!res.ok) throw new Error(`answered ${res.status}`);
			const body = (await res.json()) as { runnerId?: string; signature?: string };
			if (body.runnerId !== row.id || !body.signature) throw new Error("answered as another computer");
			const key = await crypto.subtle.importKey("raw", Buffer.from(row.devicePublicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
			const good = await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(body.signature, "base64"), new TextEncoder().encode(directProofMessage(nonce)));
			if (!good) throw new Error("the signature is not this computer's");
			status = "ok";
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
		await this.deps.db.update(runner).set({ directStatus: status, directCheckedAt: new Date(), directError: error }).where(eq(runner.id, row.id));
		return status;
	}

	/** Every runner with a direct URL, again: hourly, so a domain that stopped answering is noticed. */
	startChecks(everyMs = 3600_000): void {
		this.deps.scheduler.every("direct-checks", everyMs, async () => {
			const rows = await this.deps.db.select().from(runner).where(isNotNull(runner.directUrl)).catch(() => []);
			for (const row of rows) await this.verify(row).catch(() => {});
		});
	}
}
