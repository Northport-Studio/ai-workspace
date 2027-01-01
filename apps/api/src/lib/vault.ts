/**
 * Org vaults on the API side (decision 22). The API keeps each org's vault public key and, per runner, the vault
 * private key wrapped for that runner's encryption key. It has no key that opens either: everything that needs the
 * private key is asked of a runner that holds the vault (`vault.create`, `vault.grant`, …).
 *
 * Who holds a vault: the runner that made it, org runners an admin approved, personal runners (of members, hosting
 * the org's workspaces) an admin approved, and official runners hosting the org's workspaces, which need no
 * approval (they are Yard's; see the spec's Out of scope). Revoking deletes the grant and tells the runner to forget.
 */
import { newId, RequestError } from "@yard/shared";
import type { LinkHello, SealTarget } from "@yard/shared/protocol";
import { envelopeVaultId, fingerprint, SEALED_ID, sealedAad, verifyEncryptionKey } from "@yard/shared/vault";
import { and, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "../db/client.ts";
import { hostedInstance, orgMember, orgVault, runner, sealedSecret, secretName, vaultGrant, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

type RunnerRow = typeof runner.$inferSelect;
export type VaultRow = typeof orgVault.$inferSelect;
type GrantRow = typeof vaultGrant.$inferSelect;

/** A grant wrapped for an encryption key the runner no longer has (a new machine or data directory). */
const STALE_GRANT = "Wrapped for an earlier key of this computer (a new machine or data directory): revoke it and approve it again.";

/** No runner of the org that holds the vault is online: the call cannot be made now. */
export const vaultUnavailable = (what = "This needs one of the organization's computers with vault access to be online.") => new RequestError(409, "vault_unavailable", what);
/** The runner that would run this has no access to the org's vault. */
export const vaultMissing = (runnerName?: string) =>
	new RequestError(409, "vault_missing", `${runnerName ? `Computer ${runnerName}` : "This computer"} has no vault access. An org admin approves it on the Computers page.`);
/** The org has no vault yet: secrets cannot be stored until one of its runners makes it. */
export const noVault = () => new RequestError(409, "vault_not_set_up", "Connect a computer to store secrets: this organization has no vault yet.");
/** A runner that opens the vault is online: approve or rotate instead of resetting it. */
export const vaultReachable = () =>
	new RequestError(409, "vault_reachable", "A computer that holds the vault is online and can share its key: approve computers or rotate the vault instead of resetting it.");

/** A failure as the Runners page shows it: the message of a runner call, one line. */
const failure = (err: unknown) => (err instanceof Error ? err.message : String(err)).split("\n")[0]!.slice(0, 300);

export interface VaultHolder {
	runnerId: string;
	name: string;
	scope: RunnerRow["scope"];
	online: boolean;
	/** False while an approved grant waits for a holder runner to wrap the key, or when it was wrapped for an older key of the runner. */
	ready: boolean;
	/** The runner reported it opened the key (`vault.load`) the last time it was sent. */
	loaded: boolean;
	/** Why wrapping or loading the key last failed, in words; null when nothing failed. */
	error: string | null;
	approvedBy: string | null;
	fingerprint: string | null;
	createdAt: Date;
}

export interface VaultCandidate {
	runnerId: string;
	name: string;
	scope: RunnerRow["scope"];
	online: boolean;
	hostname: string | null;
	/** Of the runner's encryption key; null when the runner is too old to have one. */
	fingerprint: string | null;
}

export class Vaults {
	/** One reconcile per org at a time in this process. */
	private readonly locks = new Map<string, Promise<unknown>>();
	/** The vault load of each runner that just connected (`connected`), until it is done. */
	private readonly loading = new Map<string, Promise<unknown>>();

	constructor(private readonly deps: AppDeps) {}

	/** Called by the runner link once a runner is welcomed (on the API process that holds its link). */
	connected(runnerId: string): void {
		const loading = this.runnerOnline(runnerId).catch((err) => console.error(JSON.stringify({ tag: "vault_reconcile_failed", runnerId, error: String(err) })));
		this.loading.set(runnerId, loading);
		void loading.finally(() => {
			if (this.loading.get(runnerId) === loading) this.loading.delete(runnerId);
		});
	}

	/**
	 * Waits until a runner that just connected holds its vault keys: work queued while it was away starts the moment
	 * it is attached, before `vault.load` reached it. At most `ms`; whatever then fails says so itself.
	 */
	async ready(runnerId: string, ms = 10_000): Promise<void> {
		const loading = this.loading.get(runnerId);
		if (loading) await Promise.race([loading, Bun.sleep(ms)]);
	}

	private serial<T>(key: string, run: () => Promise<T>): Promise<T> {
		const before = this.locks.get(key) ?? Promise.resolve();
		const next = before.catch(() => {}).then(run);
		this.locks.set(key, next);
		void next.finally(() => {
			if (this.locks.get(key) === next) this.locks.delete(key);
		}).catch(() => {});
		return next;
	}

	/**
	 * The hello's encryption key: kept only when the pinned device key signed it. A runner that comes back with another
	 * key (a new machine, a reset data directory) loses its grants: they were wrapped for the old key.
	 */
	async acceptKey(row: RunnerRow, hello: z.infer<typeof LinkHello>): Promise<boolean> {
		const offered = hello.encryptionKey;
		if (!offered || !row.devicePublicKey || hello.device?.publicKey !== row.devicePublicKey) return false;
		if (!(await verifyEncryptionKey(row.devicePublicKey, offered.publicKey, offered.signature))) {
			console.warn(JSON.stringify({ tag: "vault_key_unverified", runnerId: row.id }));
			return false;
		}
		if (row.encryptionPublicKey === offered.publicKey && row.encryptionKeySignature === offered.signature) return true;
		const { db } = this.deps;
		await db.update(runner).set({ encryptionPublicKey: offered.publicKey, encryptionKeySignature: offered.signature }).where(eq(runner.id, row.id));
		if (row.encryptionPublicKey && row.encryptionPublicKey !== offered.publicKey) {
			await db.delete(vaultGrant).where(eq(vaultGrant.runnerId, row.id));
			console.info(JSON.stringify({ tag: "vault_key_changed", runnerId: row.id, note: "grants for the old key were removed; an admin approves this runner again" }));
		}
		return true;
	}

	async forOrg(orgId: string): Promise<VaultRow | null> {
		const [row] = await this.deps.db.select().from(orgVault).where(and(eq(orgVault.orgId, orgId), isNull(orgVault.retiredAt)));
		return row ?? null;
	}

	/** The org's vault public key, or `vault_not_set_up`. */
	async requireVault(orgId: string): Promise<VaultRow> {
		const vault = await this.forOrg(orgId);
		if (!vault) throw noVault();
		return vault;
	}

	/** Orgs a runner works for: its own org, or the orgs of the workspaces and apps it hosts. */
	async runnerOrgs(row: RunnerRow): Promise<string[]> {
		if (row.scope === "org") return row.orgId ? [row.orgId] : [];
		const { db } = this.deps;
		const fromWorkspaces = await db
			.selectDistinct({ orgId: workspace.orgId })
			.from(workspace)
			.where(or(eq(workspace.runnerId, row.id), eq(workspace.appsRunnerId, row.id)));
		const fromApps = await db
			.selectDistinct({ orgId: workspace.orgId })
			.from(hostedInstance)
			.innerJoin(workspace, eq(workspace.id, hostedInstance.workspaceId))
			.where(eq(hostedInstance.runnerId, row.id));
		return [...new Set([...fromWorkspaces, ...fromApps].map((r) => r.orgId))];
	}

	/** Runners that work for an org and may hold its vault: its own runners, and those hosting its workspaces or apps. */
	async candidates(orgId: string): Promise<RunnerRow[]> {
		const { db } = this.deps;
		const own = await db.select().from(runner).where(and(eq(runner.scope, "org"), eq(runner.orgId, orgId)));
		const hosting = await db
			.selectDistinct({ id: runner.id })
			.from(workspace)
			.innerJoin(runner, or(eq(runner.id, workspace.runnerId), eq(runner.id, workspace.appsRunnerId)))
			.where(eq(workspace.orgId, orgId));
		const ids = hosting.map((h) => h.id).filter((id) => !own.some((o) => o.id === id));
		const others = ids.length ? await db.select().from(runner).where(inArray(runner.id, ids)) : [];
		return [...own, ...others];
	}

	private capable(row: RunnerRow): boolean {
		return !!row.encryptionPublicKey && !!row.encryptionKeySignature && !!row.devicePublicKey && (this.deps.links.capabilities(row.id)?.vault ?? row.capabilities?.vault ?? false);
	}

	private async grants(vaultId: string): Promise<GrantRow[]> {
		return this.deps.db.select().from(vaultGrant).where(eq(vaultGrant.vaultId, vaultId));
	}

	/**
	 * Online runners that can share the key: wrapped for the encryption key they have now, those that reported loading
	 * it first. A grant row alone says nothing about what the runner's process holds.
	 */
	private async sharers(vaultId: string): Promise<GrantRow[]> {
		const grants = await this.grants(vaultId);
		const rows = grants.length ? await this.deps.db.select({ id: runner.id, key: runner.encryptionPublicKey }).from(runner).where(inArray(runner.id, grants.map((g) => g.runnerId))) : [];
		const keys = new Map(rows.map((r) => [r.id, r.key]));
		const usable = grants.filter((g) => g.wrappedPrivateKey && keys.get(g.runnerId) === g.encryptionPublicKey && this.deps.links.isOnline(g.runnerId));
		return [...usable.filter((g) => g.loadedAt && !g.error), ...usable.filter((g) => !g.loadedAt || g.error)];
	}

	/** A runner came online: make its org's vault if there is none, finish grants it can wrap, and hand it its own. */
	async runnerOnline(runnerId: string): Promise<void> {
		const [row] = await this.deps.db.select().from(runner).where(eq(runner.id, runnerId));
		if (!row || !this.capable(row)) return;
		const orgs = new Set(await this.runnerOrgs(row));
		const held = await this.deps.db.select({ orgId: orgVault.orgId }).from(vaultGrant).innerJoin(orgVault, eq(orgVault.id, vaultGrant.vaultId)).where(eq(vaultGrant.runnerId, runnerId));
		for (const h of held) orgs.add(h.orgId);
		// Its keys first: a new process holds nothing in memory, and `reconcile` may ask it to wrap for a waiting grant.
		await this.loadRunner(runnerId);
		for (const orgId of orgs) await this.reconcile(orgId, { creator: row.scope === "personal" ? null : row.id });
		await this.loadRunner(runnerId);
	}

	/**
	 * Brings an org's vault up to date: makes it on `creator` when there is none, approves official runners that host
	 * its workspaces, and wraps every approved grant that waits for a key, on any holder that is online.
	 */
	reconcile(orgId: string, options: { creator?: string | null } = {}): Promise<VaultRow | null> {
		return this.serial(`org:${orgId}`, async () => {
			let vault = await this.forOrg(orgId);
			if (!vault && options.creator) vault = await this.create(orgId, options.creator);
			if (!vault) return null;
			const candidates = await this.candidates(orgId);
			let grants = await this.grants(vault.id);
			for (const c of candidates) {
				if (c.scope !== "official" || !this.capable(c) || grants.some((g) => g.runnerId === c.id)) continue;
				await this.deps.db.insert(vaultGrant).values({ vaultId: vault.id, runnerId: c.id, encryptionPublicKey: c.encryptionPublicKey! }).onConflictDoNothing();
			}
			grants = await this.grants(vault.id);
			const waiting = grants.filter((g) => !g.wrappedPrivateKey);
			if (!waiting.length) return vault;
			// Any online holder will do: one that cannot (its keys not loaded yet) leaves it to the next.
			const holders = (await this.sharers(vault.id)).map((g) => g.runnerId);
			for (const g of waiting) {
				let failed: string | null = null;
				for (const holder of holders) if (!(failed = await this.wrap(vault, g, holder))) break;
				// Say why on the grant: "waiting for a key" while a holder is online is a failure, not a wait.
				if (failed) await this.deps.db.update(vaultGrant).set({ error: failed }).where(eq(vaultGrant.id, g.id));
			}
			return vault;
		});
	}

	/** Has `holderId` wrap the vault key for a waiting grant. Null when done, else why it could not (another holder may). */
	private async wrap(vault: VaultRow, grant: GrantRow, holderId: string): Promise<string | null> {
		const { db, links } = this.deps;
		const [target] = await db.select().from(runner).where(eq(runner.id, grant.runnerId));
		if (!target?.encryptionPublicKey || !target.encryptionKeySignature || !target.devicePublicKey || target.encryptionPublicKey !== grant.encryptionPublicKey) {
			// The runner's key changed since the approval: the approval was for another key.
			await db.delete(vaultGrant).where(eq(vaultGrant.id, grant.id));
			return null;
		}
		let wrapped: string;
		try {
			({ wrapped } = await links.call(holderId, "vault.grant", {
				vaultId: vault.id,
				target: { runnerId: target.id, encryptionPublicKey: target.encryptionPublicKey, devicePublicKey: target.devicePublicKey, signature: target.encryptionKeySignature },
			}));
		} catch (err) {
			console.warn(JSON.stringify({ tag: "vault_grant_failed", vaultId: vault.id, runnerId: target.id, holder: holderId, error: String(err) }));
			const [holder] = await db.select({ name: runner.name }).from(runner).where(eq(runner.id, holderId));
			return `${holder?.name ?? holderId} could not share the key: ${failure(err)}`;
		}
		await db.update(vaultGrant).set({ wrappedPrivateKey: wrapped, grantedByRunner: holderId, wrappedAt: new Date(), error: null }).where(eq(vaultGrant.id, grant.id));
		console.info(JSON.stringify({ tag: "vault_granted", vaultId: vault.id, runnerId: target.id, by: holderId }));
		// A load that fails is recorded on the grant by `loadRunner`: the key was shared all the same.
		if (links.isOnline(target.id)) await this.loadRunner(target.id).catch(() => {});
		return null;
	}

	private async create(orgId: string, runnerId: string): Promise<VaultRow | null> {
		const { db, links } = this.deps;
		const [row] = await db.select().from(runner).where(eq(runner.id, runnerId));
		if (!row || !this.capable(row) || !links.isOnline(runnerId)) return null;
		const vaultId = newId("vlt");
		const made = await links.call(runnerId, "vault.create", { vaultId, orgId });
		const [vault] = await db
			.insert(orgVault)
			.values({ id: vaultId, orgId, publicKey: made.publicKey, fingerprint: await fingerprint(made.publicKey), createdByRunner: runnerId })
			.onConflictDoNothing()
			.returning();
		// Another API process made one first: that one stands, and this runner is told what it holds.
		if (!vault) return this.forOrg(orgId);
		// `vault.create` left the key in the runner's memory: it is loaded.
		await db.insert(vaultGrant).values({ vaultId, runnerId, encryptionPublicKey: row.encryptionPublicKey!, wrappedPrivateKey: made.wrapped, wrappedAt: new Date(), loadedAt: new Date() });
		console.info(JSON.stringify({ tag: "vault_created", orgId, vaultId, runnerId }));
		return vault;
	}

	/**
	 * Sends a runner every vault key wrapped for its current encryption key (`vault.load` replaces what it held), and
	 * records on each grant what came of it: loaded, not opened (and why), or wrapped for an older key of the runner.
	 */
	async loadRunner(runnerId: string): Promise<void> {
		const { db, links } = this.deps;
		if (!links.isOnline(runnerId)) return;
		const [row] = await db.select().from(runner).where(eq(runner.id, runnerId));
		if (!row || !this.capable(row)) return;
		const mine = await db
			.select({ grantId: vaultGrant.id, key: vaultGrant.encryptionPublicKey, id: orgVault.id, orgId: orgVault.orgId, publicKey: orgVault.publicKey, wrapped: vaultGrant.wrappedPrivateKey })
			.from(vaultGrant)
			.innerJoin(orgVault, eq(orgVault.id, vaultGrant.vaultId))
			.where(and(eq(vaultGrant.runnerId, runnerId), isNotNull(vaultGrant.wrappedPrivateKey)));
		const rows = mine.filter((r) => r.key === row.encryptionPublicKey);
		const record = async (grantIds: string[], set: { loadedAt: Date | null; error: string | null }) => {
			if (grantIds.length) await db.update(vaultGrant).set(set).where(inArray(vaultGrant.id, grantIds));
		};
		await record(
			mine.filter((r) => r.key !== row.encryptionPublicKey).map((r) => r.grantId),
			{ loadedAt: null, error: STALE_GRANT },
		);
		let result: { loaded: string[]; failed: { id: string; error: string }[] };
		try {
			result = await links.call(runnerId, "vault.load", { vaults: rows.map(({ id, orgId, publicKey, wrapped }) => ({ id, orgId, publicKey, wrapped: wrapped! })) });
		} catch (err) {
			await record(rows.map((r) => r.grantId), { loadedAt: null, error: `The computer did not take its keys: ${failure(err)}` });
			throw err;
		}
		if (result.failed.length) console.warn(JSON.stringify({ tag: "vault_load_failed", runnerId, failed: result.failed }));
		const grantOf = new Map(rows.map((r) => [r.id, r.grantId]));
		await record(result.loaded.flatMap((id) => grantOf.get(id) ?? []), { loadedAt: new Date(), error: null });
		for (const f of result.failed) await record([grantOf.get(f.id)].filter((g) => g !== undefined), { loadedAt: null, error: `The computer could not open the key (${f.error}).` });
	}

	/** An admin makes the vault now (an org with only personal runners, or after every holder was lost). */
	async setUp(orgId: string, preferred?: string): Promise<VaultRow> {
		const existing = await this.forOrg(orgId);
		if (existing) return existing;
		const online = (await this.candidates(orgId)).filter((c) => this.capable(c) && this.deps.links.isOnline(c.id));
		const pick = online.find((c) => c.id === preferred) ?? online.find((c) => c.scope === "org") ?? online[0];
		if (!pick) throw vaultUnavailable("Connect one of the organization's computers (up to date, and online) to set up its vault.");
		const vault = await this.reconcile(orgId, { creator: pick.id });
		if (!vault) throw vaultUnavailable();
		return vault;
	}

	/** An admin approves a runner: the grant is wrapped now if a holder is online, else as soon as one is. */
	async approve(orgId: string, runnerId: string, userId: string): Promise<GrantRow> {
		const vault = await this.requireVault(orgId);
		const candidate = (await this.candidates(orgId)).find((c) => c.id === runnerId);
		if (!candidate) throw new RequestError(404, "not_found");
		if (!this.capable(candidate)) throw new RequestError(409, "runner_outdated", "This computer has no encryption key yet: update it and let it connect once.");
		await this.deps.db
			.insert(vaultGrant)
			.values({ vaultId: vault.id, runnerId, encryptionPublicKey: candidate.encryptionPublicKey!, approvedByUser: userId })
			.onConflictDoNothing();
		await this.reconcile(orgId);
		const [grant] = await this.deps.db.select().from(vaultGrant).where(and(eq(vaultGrant.vaultId, vault.id), eq(vaultGrant.runnerId, runnerId)));
		return grant!;
	}

	/** Takes a runner's access away and tells it to forget the key. It may still know it: rotate the vault after. */
	async revoke(orgId: string, runnerId: string): Promise<boolean> {
		const vault = await this.forOrg(orgId);
		if (!vault) return false;
		const removed = await this.deps.db.delete(vaultGrant).where(and(eq(vaultGrant.vaultId, vault.id), eq(vaultGrant.runnerId, runnerId))).returning({ id: vaultGrant.id });
		await this.loadRunner(runnerId).catch(() => {});
		return removed.length > 0;
	}

	/**
	 * Rotates the org's vault (after a runner was revoked, or on an admin's word): an online holder makes a new keypair
	 * and seals every envelope of the old vault again for it (`vault.rotate`). In one transaction the new vault takes
	 * the old one's place, every envelope is replaced, and every grant carries over unwrapped, to be wrapped again by a
	 * holder of the new key (`reconcile`). Revoked runners have no grant, so they get nothing of the new key.
	 */
	rotate(orgId: string): Promise<VaultRow> {
		return this.serial(`org:${orgId}`, async () => {
			const { db, links, sealed } = this.deps;
			const old = await this.requireVault(orgId);
			const holder = await this.onlineHolder(orgId);
			const rows = await sealed.ofVault(old.id);
			const vaultId = newId("vlt");
			const made = await links.call(holder, "vault.rotate", { from: old.id, vaultId, orgId, envelopes: rows.map((r) => ({ id: r.id, ...forRunner(r) })) }, { timeoutMs: 120_000 });
			const resealed = new Map(made.envelopes.map((e) => [e.id, e.sealed] as const));
			const [holderRow] = await db.select().from(runner).where(eq(runner.id, holder));
			const vault = await db.transaction(async (tx) => {
				// A secret stored for the old vault while the runner worked has no new envelope: try again.
				const now = await tx.select({ id: sealedSecret.id }).from(sealedSecret).where(eq(sealedSecret.vaultId, old.id));
				if (now.some((r) => !resealed.has(r.id))) throw new RequestError(409, "vault_busy", "A secret was saved while the vault was rotating. Rotate it again.");
				const grants = await tx.select().from(vaultGrant).where(eq(vaultGrant.vaultId, old.id));
				await tx.update(orgVault).set({ retiredAt: new Date() }).where(eq(orgVault.id, old.id));
				const [next] = await tx.insert(orgVault).values({ id: vaultId, orgId, publicKey: made.publicKey, fingerprint: await fingerprint(made.publicKey), createdByRunner: holder }).returning();
				for (const [id, envelope] of resealed) await tx.update(sealedSecret).set({ vaultId, envelope, updatedAt: new Date() }).where(and(eq(sealedSecret.id, id), eq(sealedSecret.vaultId, old.id)));
				await tx.insert(vaultGrant).values({ vaultId, runnerId: holder, encryptionPublicKey: holderRow!.encryptionPublicKey!, wrappedPrivateKey: made.wrapped, grantedByRunner: holder, wrappedAt: new Date(), loadedAt: new Date() });
				const others = grants.filter((g) => g.runnerId !== holder);
				if (others.length) await tx.insert(vaultGrant).values(others.map((g) => ({ vaultId, runnerId: g.runnerId, encryptionPublicKey: g.encryptionPublicKey, approvedByUser: g.approvedByUser })));
				await tx.delete(orgVault).where(eq(orgVault.id, old.id));
				return next!;
			});
			console.info(JSON.stringify({ tag: "vault_rotated", orgId, from: old.id, vaultId, by: holder, envelopes: resealed.size }));
			return vault;
		}).then(async (vault) => {
			// Outside the lock: wrap the new key for the other holders, then hand every one of them what it now holds.
			await this.reconcile(orgId);
			const grants = await this.grants(vault.id);
			for (const g of grants) await this.loadRunner(g.runnerId).catch(() => {});
			return vault;
		});
	}

	/** Every grant of a runner (its machine was refused, or it is being removed). */
	async revokeRunner(runnerId: string): Promise<void> {
		await this.deps.db.delete(vaultGrant).where(eq(vaultGrant.runnerId, runnerId));
		await this.loadRunner(runnerId).catch(() => {});
	}

	/** The vaults of every org a person is in: a secret of their own (an agent sign-in) is sealed for each. */
	async userTargets(userId: string): Promise<SealTarget[]> {
		const rows = await this.deps.db.select({ id: orgVault.id, publicKey: orgVault.publicKey }).from(orgVault).innerJoin(orgMember, eq(orgMember.orgId, orgVault.orgId)).where(eq(orgMember.userId, userId));
		return rows.map((r) => ({ vaultId: r.id, publicKey: r.publicKey, scope: "user" as const, ownerId: userId }));
	}

	/** The org of each vault, by vault id. */
	async orgsOf(vaultIds: string[]): Promise<Map<string, string>> {
		const rows = await this.deps.db.select({ id: orgVault.id, orgId: orgVault.orgId }).from(orgVault).where(inArray(orgVault.id, vaultIds));
		return new Map(rows.map((r) => [r.id, r.orgId]));
	}

	/** Whether a runner holds the org's vault now (a wrapped grant for its current key). */
	async holds(orgId: string, runnerId: string): Promise<boolean> {
		const [row] = await this.deps.db
			.select({ id: vaultGrant.id })
			.from(vaultGrant)
			.innerJoin(orgVault, eq(orgVault.id, vaultGrant.vaultId))
			.innerJoin(runner, eq(runner.id, vaultGrant.runnerId))
			.where(and(eq(orgVault.orgId, orgId), eq(vaultGrant.runnerId, runnerId), isNotNull(vaultGrant.wrappedPrivateKey), eq(vaultGrant.encryptionPublicKey, runner.encryptionPublicKey)));
		return !!row;
	}

	/**
	 * Before a runner is handed sealed secrets of an org: it must hold the vault. An official runner hosting the org's
	 * workspaces is granted on the spot (when a holder is online to wrap the key); any other gets `vault_missing`.
	 */
	async ensureAccess(orgId: string, runnerId: string): Promise<void> {
		await this.ready(runnerId);
		if (await this.holds(orgId, runnerId)) return;
		const [row] = await this.deps.db.select().from(runner).where(eq(runner.id, runnerId));
		if (row?.scope === "official") {
			await this.reconcile(orgId);
			if (await this.holds(orgId, runnerId)) return;
		}
		throw vaultMissing(row?.name);
	}

	/** An online runner holding the org's vault, for work that may run on any of them (presigning, alerts, migration). */
	async onlineHolder(orgId: string, prefer?: string | null): Promise<string> {
		const vault = await this.forOrg(orgId);
		if (!vault) throw noVault();
		const grants = await this.sharers(vault.id);
		const pick = grants.find((g) => g.runnerId === prefer) ?? grants.find((g) => this.deps.links.isLocal(g.runnerId)) ?? grants[0];
		if (!pick) throw vaultUnavailable();
		await this.ready(pick.runnerId);
		return pick.runnerId;
	}

	/** What org settings and the Runners page show: the vault, who holds it, and who waits for an admin. */
	async status(orgId: string): Promise<{ vault: VaultRow | null; holders: VaultHolder[]; pending: VaultCandidate[]; reachable: boolean }> {
		const vault = await this.forOrg(orgId);
		const candidates = await this.candidates(orgId);
		const keyPrint = async (row: RunnerRow | undefined) => (row?.encryptionPublicKey ? fingerprint(row.encryptionPublicKey) : null);
		if (!vault) return { vault: null, holders: [], pending: [], reachable: false };
		const grants = await this.grants(vault.id);
		const runnerRows = grants.length ? await this.deps.db.select().from(runner).where(inArray(runner.id, grants.map((g) => g.runnerId))) : [];
		const holders: VaultHolder[] = [];
		for (const g of grants) {
			const r = runnerRows.find((x) => x.id === g.runnerId);
			if (!r) continue;
			// Ready only when wrapped for the key the runner has now: one wrapped for an older key opens nothing.
			const ready = !!g.wrappedPrivateKey && g.encryptionPublicKey === r.encryptionPublicKey;
			holders.push({
				runnerId: r.id,
				name: r.name,
				scope: r.scope,
				online: this.deps.links.isOnline(r.id),
				ready,
				loaded: ready && !!g.loadedAt && !g.error,
				error: g.error ?? (g.wrappedPrivateKey && !ready ? STALE_GRANT : null),
				approvedBy: g.approvedByUser,
				fingerprint: await keyPrint(r),
				createdAt: g.createdAt,
			});
		}
		const pending: VaultCandidate[] = [];
		for (const c of candidates) {
			// A runner that never connected with an encryption key (new, or too old) has nothing to approve yet.
			if (grants.some((g) => g.runnerId === c.id) || !this.capable(c)) continue;
			pending.push({ runnerId: c.id, name: c.name, scope: c.scope, online: this.deps.links.isOnline(c.id), hostname: c.deviceHostname, fingerprint: await keyPrint(c) });
		}
		return { vault, holders, pending, reachable: holders.some((h) => h.online && h.loaded) };
	}

	/**
	 * Starts the org's vault over when no runner can share its key any more (every holder gone, or none online opens
	 * it): an online runner makes a new vault, and the runners approved for the old one wait for the new key, which the
	 * new holder wraps for them. Secrets sealed to the old vault cannot be opened by anyone and are deleted: they are
	 * entered again. Refused while a holder that opens the key is online (rotate then: nothing is lost).
	 */
	reset(orgId: string, preferred?: string): Promise<{ vault: VaultRow; dropped: number }> {
		return this.serial(`org:${orgId}`, async () => {
			const { db, links, sealed } = this.deps;
			const old = await this.requireVault(orgId);
			const grants = await this.grants(old.id);
			if ((await this.sharers(old.id)).some((g) => g.loadedAt && !g.error)) throw vaultReachable();
			const online = (await this.candidates(orgId)).filter((c) => this.capable(c) && links.isOnline(c.id));
			const pick = online.find((c) => c.id === preferred) ?? online.find((c) => c.scope === "org") ?? online[0];
			if (!pick) throw vaultUnavailable("Connect one of the organization's computers (up to date, and online) to reset its vault on.");
			const vaultId = newId("vlt");
			const made = await links.call(pick.id, "vault.create", { vaultId, orgId });
			const dropped = await sealed.countOf(old.id);
			const vault = await db.transaction(async (tx) => {
				// Its grants and the envelopes sealed to it go with it (cascade): nothing could open them.
				await tx.delete(orgVault).where(eq(orgVault.id, old.id));
				const [next] = await tx.insert(orgVault).values({ id: vaultId, orgId, publicKey: made.publicKey, fingerprint: await fingerprint(made.publicKey), createdByRunner: pick.id }).returning();
				await tx.insert(vaultGrant).values({ vaultId, runnerId: pick.id, encryptionPublicKey: pick.encryptionPublicKey!, wrappedPrivateKey: made.wrapped, wrappedAt: new Date(), loadedAt: new Date() });
				// Approved for the old vault, approved for this one, for the key they were approved with (`wrap` drops a changed one).
				const others = grants.filter((g) => g.runnerId !== pick.id);
				if (others.length) await tx.insert(vaultGrant).values(others.map((g) => ({ vaultId, runnerId: g.runnerId, encryptionPublicKey: g.encryptionPublicKey, approvedByUser: g.approvedByUser })));
				return next!;
			});
			console.info(JSON.stringify({ tag: "vault_reset", orgId, from: old.id, vaultId, by: pick.id, dropped }));
			return { vault, dropped, runners: grants.map((g) => g.runnerId) };
		}).then(async ({ vault, dropped, runners }) => {
			// Outside the lock: wrap the new key for the runners carried over, and have every runner forget the old one.
			await this.reconcile(orgId);
			for (const id of new Set([...runners, ...(await this.grants(vault.id)).map((g) => g.runnerId)])) await this.loadRunner(id).catch(() => {});
			return { vault, dropped };
		});
	}

	/** Grants still waiting for a key (for tests and the status line). */
	async waiting(vaultId: string): Promise<number> {
		return (await this.deps.db.select({ id: vaultGrant.id }).from(vaultGrant).where(and(eq(vaultGrant.vaultId, vaultId), isNull(vaultGrant.wrappedPrivateKey)))).length;
	}
}

// --- sealed secrets ----------------------------------------------------------------------------------------------

export type SealedScope = "user" | "org";
export type SealedRow = typeof sealedSecret.$inferSelect;

/** A sealed secret ready to go to a runner: the envelope and the AAD it opens with. */
export interface SealedForRunner {
	sealed: string;
	aad: string;
}

export const forRunner = (row: Pick<SealedRow, "id" | "scope" | "ownerId" | "envelope">): SealedForRunner => ({ sealed: row.envelope, aad: sealedAad(row.scope, row.ownerId, row.id) });

/**
 * Customer secrets sealed to org vaults (decision 22), next to the master-key `SecretStore`. It stores, finds and
 * deletes envelopes; it has no `open`: nothing in the API can read them. Writes check that the envelope was sealed for
 * the vault it must be (the org's), and that its id is new.
 */
export class SealedStore {
	constructor(private readonly db: Db) {}

	/**
	 * Stores `input` as the value of `name`, replacing what was there for the same vault. `vaultId` is the vault it must
	 * be sealed for. `digest` only for agent credential bundles (see the table).
	 */
	async put(scope: SealedScope, ownerId: string, name: string, vaultId: string, input: { id: string; sealed: string }, options: { digest?: string | null } = {}): Promise<SealedRow> {
		if (!SEALED_ID.test(input.id)) throw new RequestError(400, "invalid_sealed", "A sealed secret needs a sec_… id.");
		const sealedFor = envelopeVaultId(input.sealed);
		if (!sealedFor) throw new RequestError(400, "invalid_sealed", "Not a sealed secret.");
		if (sealedFor !== vaultId) throw new RequestError(409, "vault_mismatch", "This secret was sealed for another vault. Reload the page and enter it again.");
		const [taken] = await this.db.select({ id: sealedSecret.id }).from(sealedSecret).where(eq(sealedSecret.id, input.id));
		if (taken) throw new RequestError(409, "invalid_sealed", "This sealed secret was already stored; seal it again.");
		return this.db.transaction(async (tx) => {
			await tx.delete(sealedSecret).where(and(eq(sealedSecret.scope, scope), eq(sealedSecret.ownerId, ownerId), eq(sealedSecret.name, name), eq(sealedSecret.vaultId, vaultId)));
			const [row] = await tx.insert(sealedSecret).values({ id: input.id, scope, ownerId, name, vaultId, envelope: input.sealed, digest: options.digest ?? null }).returning();
			return row!;
		});
	}

	/**
	 * Replaces every copy of a person's secret with `copies` (one per vault, all of the same plaintext, whose digest is
	 * `digest`): copies for vaults left out would hold an older value. Each copy must be for a vault in `allowed`.
	 */
	async putCopies(scope: SealedScope, ownerId: string, name: string, copies: { vaultId: string; id: string; sealed: string }[], allowed: Set<string>, digest: string | null): Promise<SealedRow[]> {
		for (const c of copies) {
			if (!SEALED_ID.test(c.id)) throw new RequestError(400, "invalid_sealed", "A sealed secret needs a sec_… id.");
			if (!allowed.has(c.vaultId) || envelopeVaultId(c.sealed) !== c.vaultId) throw new RequestError(409, "vault_mismatch", "A copy was sealed for a vault it does not belong to. Try again.");
		}
		if (new Set(copies.map((c) => c.vaultId)).size !== copies.length) throw new RequestError(400, "invalid_sealed", "One copy per vault.");
		return this.db.transaction(async (tx) => {
			await tx.delete(sealedSecret).where(and(eq(sealedSecret.scope, scope), eq(sealedSecret.ownerId, ownerId), eq(sealedSecret.name, name)));
			if (!copies.length) return [];
			return tx.insert(sealedSecret).values(copies.map((c) => ({ id: c.id, scope, ownerId, name, vaultId: c.vaultId, envelope: c.sealed, digest }))).returning();
		});
	}

	/** The stored envelope of `name` (for `vaultId`, or the only/newest one). */
	async get(scope: SealedScope, ownerId: string, name: string, vaultId?: string): Promise<SealedRow | null> {
		const rows = await this.db
			.select()
			.from(sealedSecret)
			.where(and(eq(sealedSecret.scope, scope), eq(sealedSecret.ownerId, ownerId), eq(sealedSecret.name, name), vaultId ? eq(sealedSecret.vaultId, vaultId) : undefined))
			.orderBy(desc(sealedSecret.updatedAt));
		return rows[0] ?? null;
	}

	/** Every copy of `name` (a person's secret has one per vault). */
	async copies(scope: SealedScope, ownerId: string, name: string): Promise<SealedRow[]> {
		return this.db.select().from(sealedSecret).where(and(eq(sealedSecret.scope, scope), eq(sealedSecret.ownerId, ownerId), eq(sealedSecret.name, name)));
	}

	/**
	 * DM38: counts a use of the value stored as `name` on the `secret_name` rows that point at it (the names people
	 * see). Only the view is written; the sealed row is not touched.
	 */
	async noteUse(scope: SealedScope, ownerId: string, name: string): Promise<void> {
		await this.db
			.update(secretName)
			.set({ useCount: sql`${secretName.useCount} + 1`, lastUsedAt: new Date() })
			.where(and(eq(secretName.sealedScope, scope), eq(secretName.sealedOwner, ownerId), eq(secretName.sealedName, name)));
	}

	async has(scope: SealedScope, ownerId: string, name: string): Promise<boolean> {
		return !!(await this.get(scope, ownerId, name));
	}

	/** Deletes every copy of `name`. */
	async delete(scope: SealedScope, ownerId: string, name: string): Promise<void> {
		await this.db.delete(sealedSecret).where(and(eq(sealedSecret.scope, scope), eq(sealedSecret.ownerId, ownerId), eq(sealedSecret.name, name)));
	}

	/** Gives a secret another name. Its envelope is bound to its id, not its name, so it opens as before. */
	async rename(scope: SealedScope, ownerId: string, from: string, to: string): Promise<void> {
		await this.db.update(sealedSecret).set({ name: to, updatedAt: new Date() }).where(and(eq(sealedSecret.scope, scope), eq(sealedSecret.ownerId, ownerId), eq(sealedSecret.name, from)));
	}

	/** How many envelopes are sealed for a vault (what a reset deletes). */
	async countOf(vaultId: string): Promise<number> {
		const [row] = await this.db.select({ n: count() }).from(sealedSecret).where(eq(sealedSecret.vaultId, vaultId));
		return row?.n ?? 0;
	}

	/** Every envelope sealed for a vault (rotation re-seals them all). */
	async ofVault(vaultId: string): Promise<SealedRow[]> {
		return this.db.select().from(sealedSecret).where(eq(sealedSecret.vaultId, vaultId));
	}
}

// --- customer secrets: sealed, or (until the migration) under the master key -------------------------------------

type SecretDeps = Pick<AppDeps, "sealed" | "secrets" | "vaults" | "env">;

/** A customer secret's new value as a request carries it: sealed (decision 22), or plain from a client older than the vault. */
export interface SecretInput {
	sealed?: { id: string; sealed: string } | null;
	value?: string | null;
}

/** A plain secret value in a request, after `CUSTOMER_SECRETS_SEALED` is on. */
export const secretNotSealed = () =>
	new RequestError(400, "secret_not_sealed", "Secrets are sealed before they are sent: reload the page (or update the yard CLI or computer) and enter it again.");

/**
 * Stores a customer secret. Sealed, it goes to `SealedStore` for `orgId`'s vault; plain (a client from before the vault),
 * to the master-key store, which `CUSTOMER_SECRETS_SEALED` turns off. Either way the other store's copy is removed.
 * False when the input carries no value (keep what is stored).
 */
export async function putCustomerSecret(deps: SecretDeps, scope: SealedScope, ownerId: string, name: string, orgId: string, input: SecretInput): Promise<boolean> {
	if (input.sealed) {
		const vault = await deps.vaults.requireVault(orgId);
		await deps.sealed.put(scope, ownerId, name, vault.id, input.sealed);
		await deps.secrets.delete(scope, ownerId, name);
		return true;
	}
	if (input.value === null || input.value === undefined) return false;
	if (deps.env.CUSTOMER_SECRETS_SEALED) throw secretNotSealed();
	await deps.secrets.put(scope, ownerId, name, input.value);
	await deps.sealed.delete(scope, ownerId, name);
	return true;
}

export async function deleteCustomerSecret(deps: Pick<AppDeps, "sealed" | "secrets">, scope: SealedScope, ownerId: string, name: string): Promise<void> {
	await deps.sealed.delete(scope, ownerId, name);
	await deps.secrets.delete(scope, ownerId, name);
}

export async function hasCustomerSecret(deps: Pick<AppDeps, "sealed" | "secrets">, scope: SealedScope, ownerId: string, name: string): Promise<boolean> {
	if (await deps.sealed.has(scope, ownerId, name)) return true;
	return (await deps.secrets.read(scope, ownerId, name)).state !== "missing";
}

/**
 * A customer secret on its way to a runner: the envelope for it to open (`sealed`), or, for one stored before the
 * vault and not migrated yet, its value (`plain`). Null when there is none.
 */
export type RunnerSecret = { sealed: SealedForRunner; plain?: undefined } | { plain: string; sealed?: undefined };

export async function customerSecretForRunner(deps: Pick<AppDeps, "sealed" | "secrets">, scope: SealedScope, ownerId: string, name: string, vaultId?: string): Promise<RunnerSecret | null> {
	const row = await deps.sealed.get(scope, ownerId, name, vaultId);
	const plain = row ? null : await deps.secrets.get(scope, ownerId, name);
	if (!row && plain === null) return null;
	// A named secret's use count; a failure to count must not stop the run.
	await deps.sealed.noteUse(scope, ownerId, name).catch(() => {});
	return row ? { sealed: forRunner(row) } : { plain: plain! };
}


/**
 * Before handing sealed secrets of `orgId` to a runner: it must open them (`capabilities.vault`, else
 * `runner_outdated`) and hold the org's vault (else `vault_missing`).
 */
export async function requireOpener(deps: Pick<AppDeps, "vaults" | "links" | "db">, orgId: string, runnerId: string): Promise<void> {
	const [row] = await deps.db.select({ capabilities: runner.capabilities, name: runner.name }).from(runner).where(eq(runner.id, runnerId));
	const capable = deps.links.capabilities(runnerId)?.vault ?? row?.capabilities?.vault ?? false;
	if (!capable) throw new RequestError(409, "runner_outdated", `Computer ${row?.name ?? ""} is too old to open sealed secrets: update it (yard update).`.replace("Computer  is", "This computer is"));
	await deps.vaults.ensureAccess(orgId, runnerId);
}
