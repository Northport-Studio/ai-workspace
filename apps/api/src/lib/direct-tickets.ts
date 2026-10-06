import { canEditWorkspace, RequestError } from "@yard/shared";
import { directProofMessage, type DirectTicketPayload } from "@yard/shared/protocol";
import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { directTicket, runner, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { docAccess, workspaceAccess } from "./workspace-scope.ts";

/** A ticket opens a connection, or keeps a direct session open, for this long: someone removed is out within it. */
export const TICKET_TTL_MS = 60_000;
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

	/** How long tickets live; tests shorten it to see a session end. */
	ttlMs = TICKET_TTL_MS;

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.links.handle("direct.authorize", async (runnerId, params) => ({ ok: true as const, person: await this.authorize(runnerId, params.ticketId) }));
		// Only about documents the asking runner holds: another runner learns nothing about a workspace it does not have.
		this.deps.links.handle("direct.docAccess", async (runnerId, params) => {
			const access = await docAccess(this.deps.db, params.userId, params.docId);
			return { access: access && access.runnerId === runnerId ? { canEdit: access.canEdit } : null };
		});
		// Runners that keep content private, as last seen: their documents are not opened here even while they are away.
		// Read once the app is up (codegen builds it with no database).
		void Promise.resolve()
			.then(() => this.deps.db.select({ id: runner.id }).from(runner).where(eq(runner.privateContent, true)))
			.then((rows) => {
				for (const row of rows) if (!this.deps.links.isOnline(row.id)) this.deps.links.markPrivate(row.id, true);
			})
			.catch(() => {});
		// Used tickets and expired ones are of no further use.
		const sweep = setInterval(() => void this.deps.db.delete(directTicket).where(lt(directTicket.expiresAt, new Date(Date.now() - 3600_000))).catch(() => {}), 10 * 60_000);
		sweep.unref?.();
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
	async issue(input: { runnerId: string; userId: string; workspaceId: string; container: string | null; purpose: "terminal" | "file" | "session"; terminalId?: string }): Promise<{ ticket: string; expiresAt: Date }> {
		const key = await this.loadKey();
		const expiresAt = new Date(Date.now() + this.ttlMs);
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
			exp: Math.floor(expiresAt.getTime() / 1000),
		};
		const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
		const signature = await crypto.subtle.sign({ name: "Ed25519" }, key.privateKey, new TextEncoder().encode(body));
		return { ticket: `${body}.${b64url(signature)}`, expiresAt };
	}

	/**
	 * One use per ticket, for the runner it names, while its person still has the access it needs. Answers who the
	 * person is and whether they may change things: a direct session records saves and commits in their name.
	 */
	async authorize(runnerId: string, ticketId: string): Promise<{ id: string; name: string; canEdit: boolean; author: { name: string; email: string } }> {
		const { db } = this.deps;
		const [claimed] = await db
			.update(directTicket)
			.set({ usedAt: new Date() })
			.where(and(eq(directTicket.id, ticketId), eq(directTicket.runnerId, runnerId), isNull(directTicket.usedAt)))
			.returning();
		if (!claimed) throw new RequestError(403, "ticket_refused", "This ticket was already used or is not for this runner.");
		if (claimed.expiresAt < new Date()) throw new RequestError(403, "ticket_expired", "This ticket has expired.");
		const access = await workspaceAccess(db, claimed.userId, claimed.workspaceId);
		if (!access || access.workspace.runnerId !== runnerId) throw new RequestError(403, "ticket_refused", "This person no longer has access to that workspace here.");
		if (claimed.purpose === "terminal" && !canEditWorkspace(access.role)) throw new RequestError(403, "ticket_refused", "Viewers do not get a terminal.");
		const [person] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claimed.userId));
		if (!person) throw new RequestError(403, "ticket_refused", "This person no longer exists.");
		return { id: person.id, name: person.name, canEdit: canEditWorkspace(access.role), author: await this.deps.githubUsers.author(person) };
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
			if (!row.devicePublicKey) throw new Error("the runner is not pinned to a machine");
			const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
			const res = await fetcher(`${row.directUrl}/.well-known/yard-runner?nonce=${nonce}`, { signal: AbortSignal.timeout(5_000) });
			if (!res.ok) throw new Error(`answered ${res.status}`);
			const body = (await res.json()) as { runnerId?: string; signature?: string };
			if (body.runnerId !== row.id || !body.signature) throw new Error("answered as another runner");
			const key = await crypto.subtle.importKey("raw", Buffer.from(row.devicePublicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
			const good = await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(body.signature, "base64"), new TextEncoder().encode(directProofMessage(nonce)));
			if (!good) throw new Error("the signature is not this runner's");
			status = "ok";
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
		await this.deps.db.update(runner).set({ directStatus: status, directCheckedAt: new Date(), directError: error }).where(eq(runner.id, row.id));
		return status;
	}

	/** Every runner with a direct URL, again: hourly, so a domain that stopped answering is noticed. */
	startChecks(everyMs = 3600_000): void {
		const timer = setInterval(
			() =>
				void this.deps.cluster
					.leader("direct-checks", async () => {
						const rows = await this.deps.db.select().from(runner).where(isNotNull(runner.directUrl)).catch(() => []);
						for (const row of rows) await this.verify(row).catch(() => {});
					})
					.catch(() => {}),
			everyMs,
		);
		timer.unref?.();
	}
}
