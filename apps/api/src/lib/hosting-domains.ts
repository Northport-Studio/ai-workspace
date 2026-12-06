/**
 * Hosting domains and their ownership (docs/hosting.md, Domains). A runner's
 * hosting serves apps under a domain only once Yard has seen
 * `_yard-verify.<domain> TXT "yard-verify=<token>"` with the token issued for
 * that runner (or an instance admin vouched for it, or it was carried over
 * from before, when it already served apps). Nobody can claim a domain, a parent of it or a
 * subdomain of it that another organization (or person) has verified.
 *
 * Rechecks: a pending domain every 5 minutes for 7 days, then `failed`; a
 * verified one every 24 hours, and after 3 failures in a row it goes back to
 * `pending` with a 7-day grace period, during which its routes stay.
 */
import { RequestError, APP_HOME_HREF, orgRunnersHref } from "@yard/shared";
import type { DnsRecord, HostingDomainStatus } from "@yard/shared/contract";
import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { hostingDomain, org, orgMember, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { Env } from "../env.ts";
import { notify, settle, subjects } from "./notify.ts";

type RunnerRow = typeof runner.$inferSelect;
export type DomainRow = typeof hostingDomain.$inferSelect;

/** Looks up TXT records; `node:dns/promises` `resolveTxt` by default, a fake in tests. */
export type TxtResolver = (name: string) => Promise<string[][]>;

export const VERIFY_PREFIX = "_yard-verify";
export const PENDING_RECHECK_MS = 5 * 60_000;
export const PENDING_FOR_MS = 7 * 24 * 3600_000;
export const VERIFIED_RECHECK_MS = 24 * 3600_000;
export const FAILURES_BEFORE_LAPSE = 3;
export const GRACE_MS = 7 * 24 * 3600_000;

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** `a` is `b`, or one is a subdomain of the other. */
export const overlaps = (a: string, b: string): boolean => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

/**
 * A domain a runner may claim, lowercased, or a 400 saying why not: well formed, not the app's own domain or a parent
 * of it (apps there could read its cookies), and not the public edge's domain or under it (those names are the
 * edge's to give out). `localhost` names are for development and tests.
 */
export function validateDomain(env: Pick<Env, "PUBLIC_API_URL" | "PUBLIC_WEB_URL" | "COOKIE_DOMAIN">, raw: string, edgeDomain: string | null): string {
	const domain = raw.trim().toLowerCase().replace(/\.$/, "");
	const local = domain === "localhost" || domain.endsWith(".localhost");
	if (!local && !DOMAIN.test(domain)) throw new RequestError(400, "invalid_domain", "Not a domain. Use something like apps.example.com.");
	const own = [env.PUBLIC_API_URL, env.PUBLIC_WEB_URL].map((u) => new URL(u).hostname.toLowerCase());
	if (!local && own.some((h) => h === domain || h.endsWith(`.${domain}`))) throw new RequestError(400, "invalid_domain", "That is Yard's own domain, or a parent of it: apps there could read Yard's cookies.");
	const cookie = env.COOKIE_DOMAIN?.replace(/^\./, "").toLowerCase();
	if (cookie && (cookie === domain || cookie.endsWith(`.${domain}`) || domain.endsWith(`.${cookie}`))) throw new RequestError(400, "invalid_domain", "That domain shares Yard's sign-in cookies.");
	if (edgeDomain && overlaps(domain, edgeDomain)) throw new RequestError(400, "invalid_domain", `${edgeDomain} and its names belong to the public edge: turn on "Free subdomain" instead.`);
	return domain;
}

/** Who a runner's domains belong to: its organization, its person, or the instance. */
export const ownerOf = (r: Pick<RunnerRow, "scope" | "orgId" | "ownerId">): string => (r.scope === "official" ? "official" : r.scope === "personal" ? `user:${r.ownerId}` : `org:${r.orgId}`);

/** The TXT value a domain's record must carry. */
export const txtValue = (token: string) => `yard-verify=${token}`;

/** What to create at the DNS provider for this domain. */
export function dnsRecords(row: Pick<DomainRow, "domain" | "token">, serverHint: string | null): DnsRecord[] {
	return [
		{ type: "TXT", name: `${VERIFY_PREFIX}.${row.domain}`, value: txtValue(row.token), purpose: "Proves this computer may serve the domain." },
		{ type: "A", name: row.domain, value: serverHint, purpose: "The domain itself → the computer (A/AAAA, or a CNAME to it)." },
		{ type: "A", name: `*.${row.domain}`, value: serverHint, purpose: "Every app under it → the same machine." },
	];
}

export function domainStatus(row: DomainRow, serverHint: string | null = null): HostingDomainStatus {
	return {
		domain: row.domain,
		status: row.status,
		method: row.method,
		verifiedAt: row.verifiedAt?.toISOString() ?? null,
		lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
		lastError: row.lastError,
		graceUntil: row.graceUntil?.toISOString() ?? null,
		records: dnsRecords(row, serverHint),
	};
}

/** Serves apps: verified, or lapsed and still inside its grace period. */
export const usable = (row: Pick<DomainRow, "status" | "graceUntil">, now = Date.now()): boolean => row.status === "verified" || (row.status === "pending" && !!row.graceUntil && row.graceUntil.getTime() > now);

export class HostingDomains {
	/** Tests swap it for a fake. */
	resolveTxt: TxtResolver = async (name) => (await import("node:dns/promises")).resolveTxt(name);
	private timer: ReturnType<typeof setInterval> | null = null;
	/** Called when a runner's usable domain changed (verified, lapsed past its grace), so its hosting is configured again. */
	onChange: ((runnerId: string) => void | Promise<void>)[] = [];

	constructor(private readonly deps: AppDeps) {}

	/** Verified domains of other owners that overlap this one: the claim is refused if there is one. */
	private async takenBy(r: RunnerRow, domain: string): Promise<DomainRow | null> {
		const rows = await this.deps.db
			.select({ d: hostingDomain, r: runner })
			.from(hostingDomain)
			.innerJoin(runner, eq(runner.id, hostingDomain.runnerId))
			.where(and(eq(hostingDomain.status, "verified"), ne(hostingDomain.runnerId, r.id)));
		const mine = ownerOf(r);
		// The same domain on another runner of the same owner is taken too: only one runner holds a verified domain.
		return rows.find((x) => (ownerOf(x.r) !== mine && overlaps(x.d.domain, domain)) || x.d.domain === domain)?.d ?? null;
	}

	/** This runner's row for a domain, whatever its state. */
	async rowFor(runnerId: string, domain: string): Promise<DomainRow | null> {
		const [row] = await this.deps.db.select().from(hostingDomain).where(and(eq(hostingDomain.runnerId, runnerId), eq(hostingDomain.domain, domain)));
		return row ?? null;
	}

	/**
	 * Claims a domain for a runner: refused (409 `domain_taken`) when it, a parent or a subdomain of it is verified for
	 * another organization or person. A pending row is made (or the existing one kept) and returned with its token.
	 */
	async claim(r: RunnerRow, domain: string): Promise<DomainRow> {
		if (await this.takenBy(r, domain)) throw new RequestError(409, "domain_taken", "This domain, a parent of it or a subdomain of it is already verified for someone else.");
		const existing = await this.rowFor(r.id, domain);
		if (existing) {
			if (existing.status !== "failed") return existing;
			// A failed claim starts again, with the same token: the record someone already created still counts.
			const [again] = await this.deps.db.update(hostingDomain).set({ status: "pending", lastError: null, createdAt: new Date(), failedChecks: 0 }).where(eq(hostingDomain.id, existing.id)).returning();
			return again!;
		}
		const [row] = await this.deps.db.insert(hostingDomain).values({ runnerId: r.id, domain, token: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("hex") }).returning();
		return row!;
	}

	/** Gives a domain up: its row goes, and the runner is configured without it. */
	async remove(row: DomainRow): Promise<void> {
		await this.deps.db.delete(hostingDomain).where(eq(hostingDomain.id, row.id));
		await this.changed(row.runnerId);
	}

	/** The domain's TXT records: whether one says `yard-verify=<token>`, and what was found instead. */
	private async lookup(row: DomainRow): Promise<{ ok: boolean; error: string | null }> {
		const name = `${VERIFY_PREFIX}.${row.domain}`;
		try {
			const records = (await this.resolveTxt(name)).map((parts) => parts.join(""));
			if (records.includes(txtValue(row.token))) return { ok: true, error: null };
			return { ok: false, error: records.length ? `${name} has TXT records, but none says ${txtValue(row.token)}.` : `${name} has no TXT record.` };
		} catch (err) {
			const code = (err as { code?: string }).code;
			return { ok: false, error: code === "ENOTFOUND" || code === "ENODATA" ? `${name} has no TXT record.` : `Looking up ${name} failed: ${err instanceof Error ? err.message : String(err)}` };
		}
	}

	/**
	 * Checks a domain now. A pending one that has its record becomes verified, unless someone else verified an
	 * overlapping domain meanwhile; it then takes the domain from every other runner's pending claim. A verified one
	 * that lost its record counts a failure; the third in a row sends it back to pending with a grace period.
	 */
	async verify(row: DomainRow, options: { manual?: boolean } = {}): Promise<DomainRow> {
		const { db } = this.deps;
		const [r] = await db.select().from(runner).where(eq(runner.id, row.runnerId));
		if (!r) return row;
		const found = await this.lookup(row);
		const now = new Date();
		let next: Partial<DomainRow> = { lastCheckedAt: now, lastError: found.error };
		if (row.status === "verified") {
			if (found.ok || row.method === "admin") next = { ...next, failedChecks: 0, lastError: row.method === "admin" ? null : found.error };
			else if (row.failedChecks + 1 >= FAILURES_BEFORE_LAPSE) next = { ...next, status: "pending", failedChecks: 0, graceUntil: new Date(now.getTime() + GRACE_MS), method: null };
			else next = { ...next, failedChecks: row.failedChecks + 1 };
		} else if (found.ok) {
			const taken = await this.takenBy(r, row.domain);
			if (taken) next = { ...next, lastError: "This domain, a parent of it or a subdomain of it was verified for someone else first." };
			else next = { ...next, status: "verified", method: "txt", verifiedAt: now, failedChecks: 0, graceUntil: null, lastError: null };
		} else if (!options.manual && now.getTime() - row.createdAt.getTime() > PENDING_FOR_MS && !(row.graceUntil && row.graceUntil > now)) {
			next = { ...next, status: "failed" };
		}
		let saved: DomainRow;
		try {
			[saved] = (await db.update(hostingDomain).set(next).where(eq(hostingDomain.id, row.id)).returning()) as [DomainRow];
		} catch {
			// Another runner verified the same name in the same instant: the unique index let it in first.
			[saved] = (await db.update(hostingDomain).set({ lastCheckedAt: now, lastError: "Another computer verified this domain first." }).where(eq(hostingDomain.id, row.id)).returning()) as [DomainRow];
		}
		if (row.status !== "verified" && saved.status === "verified") {
			// The domain is this runner's now: other runners' pending claims on it go.
			await db
				.update(hostingDomain)
				.set({ status: "failed", lastError: "Another computer verified this domain." })
				.where(and(eq(hostingDomain.domain, saved.domain), ne(hostingDomain.runnerId, saved.runnerId), ne(hostingDomain.status, "verified")));
			await this.changed(saved.runnerId);
			// Verified again: the "lost its verification" notifications about it are settled.
			await settle(this.deps, subjects.domain(saved.id));
		}
		if (row.status === "verified" && saved.status === "pending") await this.lapsed(r, saved);
		return saved;
	}

	/** An instance admin vouches for a domain of an official runner (no DNS needed). */
	async markVerified(row: DomainRow): Promise<DomainRow> {
		const [saved] = await this.deps.db.update(hostingDomain).set({ status: "verified", method: "admin", verifiedAt: new Date(), lastError: null, failedChecks: 0, graceUntil: null }).where(eq(hostingDomain.id, row.id)).returning();
		await this.changed(row.runnerId);
		await settle(this.deps, subjects.domain(row.id));
		return saved!;
	}

	private async changed(runnerId: string): Promise<void> {
		for (const listener of this.onChange) await Promise.resolve(listener(runnerId)).catch(() => {});
	}

	/** The org admins (or the owner) hear that a domain's record went away. */
	private async lapsed(r: RunnerRow, row: DomainRow): Promise<void> {
		const { db } = this.deps;
		const people = r.scope === "personal" && r.ownerId ? [r.ownerId] : r.orgId ? (await db.select({ id: orgMember.userId }).from(orgMember).where(and(eq(orgMember.orgId, r.orgId), inArray(orgMember.role, ["owner", "admin"])))).map((m) => m.id) : [];
		const until = row.graceUntil?.toISOString().slice(0, 10) ?? "";
		const [owner] = r.orgId ? await db.select({ slug: org.slug }).from(org).where(eq(org.id, r.orgId)) : [];
		for (const userId of people) {
			await notify(this.deps, {
				userId,
				workspaceId: null,
				kind: "error",
				title: `${row.domain} lost its verification`,
				body: `The TXT record ${VERIFY_PREFIX}.${row.domain} was not found 3 days in a row. Apps on the computer ${r.name} keep their URLs until ${until}; add the record again to keep them.`,
				href: owner ? orgRunnersHref(owner.slug) : APP_HOME_HREF,
				subject: subjects.domain(row.id),
			}).catch(() => {});
		}
	}

	/** Every domain that is due, now: the API's periodic task, on one process. */
	async recheck(now = Date.now()): Promise<void> {
		const { db } = this.deps;
		const rows = await db.select().from(hostingDomain).where(or(eq(hostingDomain.status, "pending"), eq(hostingDomain.status, "verified")));
		for (const row of rows) {
			const last = row.lastCheckedAt?.getTime() ?? 0;
			if (row.status === "verified" && row.method === "migrated" && !row.lastCheckedAt) {
				// A migrated domain gets its first daily check a day after the migration, like any verified one.
				if (now - row.createdAt.getTime() < VERIFIED_RECHECK_MS) continue;
			}
			const due = row.status === "verified" ? now - last >= VERIFIED_RECHECK_MS : now - last >= PENDING_RECHECK_MS;
			if (!due) continue;
			const wasUsable = usable(row, now);
			const saved = await this.verify(row).catch(() => row);
			// A grace period that ran out takes the routes down: the runner is configured without the domain.
			if (wasUsable && !usable(saved, now)) await this.changed(saved.runnerId);
		}
		// Grace periods that ended since the last pass.
		const ended = await db.select().from(hostingDomain).where(and(eq(hostingDomain.status, "pending"), isNotNull(hostingDomain.graceUntil), sql`${hostingDomain.graceUntil} <= now()`, sql`${hostingDomain.graceUntil} > now() - interval '10 minutes'`));
		for (const row of ended) await this.changed(row.runnerId);
	}

	/** Runs `recheck` every five minutes on the cluster's leader, like the direct-address checks. */
	start(everyMs = PENDING_RECHECK_MS): void {
		if (this.timer) return;
		this.timer = setInterval(() => void this.deps.cluster.leader("hosting-domains", () => this.recheck()).catch(() => {}), everyMs);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}
}
