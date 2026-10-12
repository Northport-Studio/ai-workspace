/**
 * Moves customer secrets stored under the master key (before decision 22) into org vaults. For each org whose vault
 * a runner holds and is online, each legacy customer secret is opened with the master key one last time, sealed to
 * the vault's public key, stored as an envelope, and its master-key row deleted. A person's own secrets (agent sign-ins,
 * integration keys) get a copy for each vault of their organizations.
 *
 * Nothing is deleted before a runner holding the vault has proved it opens what was sealed for it (a probe through
 * `vault.redact`). Idempotent and resumable: what moved is gone from `secret`, what did not is tried on the next run.
 * Logged by count only, never with values.
 */
import { randomBytes } from "node:crypto";
import { newId } from "@yard/shared";
import { seal, sealedAad, sealSecret } from "@yard/shared/vault";
import { and, eq, inArray } from "drizzle-orm";
import { orgMember, orgVault, secret } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { bundleDigest } from "./agents.ts";

/** Yard's own secrets: they stay under the master key (two-step material, personal GitHub tokens until their own project). */
const YARD_OWN_USER = new Set(["totp", "totp:pending", "totp:recovery", "2fa:email:pending", "passkey:challenge", "github"]);

/** Whether a `secret` row is Yard's own (it stays) rather than a customer's (it moves to a vault). Instance rows are all Yard's. */
export function isYardOwnSecret(scope: "user" | "org" | "instance", name: string): boolean {
	if (scope === "instance") return true;
	if (scope === "user") return YARD_OWN_USER.has(name);
	return false;
}

type VaultKey = { id: string; orgId: string; publicKey: string };

/** What a stored value becomes once sealed: agent API keys lose their `key:` marker, integration keys their JSON wrapper. */
function sealable(name: string, value: string): { plaintext: string; digest: string | null } {
	if (name.startsWith("agent:")) return value.startsWith("key:") ? { plaintext: value.slice(4), digest: null } : { plaintext: value, digest: bundleDigest(value) };
	if (name.startsWith("integration:")) return { plaintext: (JSON.parse(value) as { apiKey: string }).apiKey, digest: null };
	return { plaintext: value, digest: null };
}

export interface MigrationReport {
	moved: number;
	left: number;
	orgsWaiting: number;
}

export class VaultMigration {
	private running: Promise<MigrationReport> | null = null;
	private timer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly deps: AppDeps) {}

	/**
	 * Runs soon, every 10 minutes, and whenever a runner comes online (it may hold a vault that was missing). `leader`
	 * keeps it to one API instance at a time.
	 */
	start(leader: (name: string, job: () => Promise<void>) => Promise<void> = (_name, job) => job()): void {
		if (this.timer) return;
		const go = () => void leader("vault-migrate", async () => void (await this.run())).catch((err) => console.error(JSON.stringify({ tag: "vault_migrate_failed", error: String(err) })));
		this.deps.links.onStatus((_runnerId, online) => {
			if (online) setTimeout(go, 2_000).unref?.();
		});
		this.timer = setInterval(go, 10 * 60_000);
		this.timer.unref?.();
		setTimeout(go, 30_000).unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
	}

	/** One pass; a pass already under way is joined, not doubled. */
	run(): Promise<MigrationReport> {
		this.running ??= this.pass().finally(() => {
			this.running = null;
		});
		return this.running;
	}

	/** Customer secrets still under the master key, per org (`org` rows) and per person (`user` rows). */
	async legacy(): Promise<(typeof secret.$inferSelect)[]> {
		const rows = await this.deps.db.select().from(secret).where(inArray(secret.scope, ["user", "org"]));
		return rows.filter((r) => !isYardOwnSecret(r.scope, r.name));
	}

	private async pass(): Promise<MigrationReport> {
		const { db } = this.deps;
		const rows = await this.legacy();
		if (!rows.length) return { moved: 0, left: 0, orgsWaiting: 0 };
		const vaults = new Map((await db.select().from(orgVault)).map((v) => [v.orgId, v] as const));
		// A vault counts only once a runner holding it has opened a probe sealed for it.
		const proven = new Map<string, boolean>();
		const usable = async (v: VaultKey): Promise<boolean> => {
			if (!proven.has(v.id)) proven.set(v.id, await this.probe(v));
			return proven.get(v.id)!;
		};
		let moved = 0;
		const waiting = new Set<string>();
		for (const row of rows) {
			try {
				if (row.scope === "org") {
					const vault = vaults.get(row.ownerId);
					if (!vault || !(await usable(vault))) {
						waiting.add(row.ownerId);
						continue;
					}
					if (await this.moveOrg(row, vault)) moved++;
				} else {
					const orgIds = (await db.select({ orgId: orgMember.orgId }).from(orgMember).where(eq(orgMember.userId, row.ownerId))).map((m) => m.orgId);
					const theirs: VaultKey[] = [];
					for (const orgId of orgIds) {
						const v = vaults.get(orgId);
						if (v && (await usable(v))) theirs.push(v);
					}
					if (!theirs.length) continue;
					if (await this.moveUser(row, theirs)) moved++;
				}
			} catch (err) {
				console.error(JSON.stringify({ tag: "vault_migrate_failed", scope: row.scope, ownerId: row.ownerId, kind: row.name.split(":")[0], error: err instanceof Error ? err.message.slice(0, 200) : "error" }));
			}
		}
		const report = { moved, left: rows.length - moved, orgsWaiting: waiting.size };
		if (moved || report.left) console.info(JSON.stringify({ tag: "vault_migrate", ...report }));
		return report;
	}

	/** Seals one org secret for its vault, stores the envelope, deletes the master-key row. */
	private async moveOrg(row: typeof secret.$inferSelect, vault: VaultKey): Promise<boolean> {
		const { secrets, sealed } = this.deps;
		const value = await secrets.get("org", row.ownerId, row.name);
		if (value === null) return false;
		const { plaintext, digest } = sealable(row.name, value);
		const made = await sealSecret(vault, "org", row.ownerId, plaintext);
		await sealed.put("org", row.ownerId, row.name, vault.id, made, { digest });
		await secrets.delete("org", row.ownerId, row.name);
		return true;
	}

	/** Seals one person's secret for each vault of their organizations, stores the copies, deletes the master-key row. */
	private async moveUser(row: typeof secret.$inferSelect, vaults: VaultKey[]): Promise<boolean> {
		const { secrets, sealed } = this.deps;
		const value = await secrets.get("user", row.ownerId, row.name);
		if (value === null) return false;
		const { plaintext, digest } = sealable(row.name, value);
		const copies = await Promise.all(
			vaults.map(async (v) => {
				const id = newId("sec");
				return { vaultId: v.id, id, sealed: await seal(v, plaintext, sealedAad("user", row.ownerId, id)) };
			}),
		);
		await sealed.putCopies("user", row.ownerId, row.name, copies, new Set(vaults.map((v) => v.id)), digest);
		await secrets.delete("user", row.ownerId, row.name);
		return true;
	}

	/** Whether an online runner holding `vault` opens a value sealed for it now (its key is what the API has on file). */
	private async probe(vault: VaultKey): Promise<boolean> {
		const holder = await this.deps.vaults.onlineHolder(vault.orgId).catch(() => null);
		if (!holder) return false;
		const value = randomBytes(24).toString("base64url");
		const aad = sealedAad("org", vault.orgId, newId("sec"));
		try {
			const { evidence } = await this.deps.links.call(holder, "vault.redact", { values: [{ sealed: await seal(vault, value, aad), aad }], evidence: { probe: value } });
			return !JSON.stringify(evidence).includes(value);
		} catch {
			return false;
		}
	}

	/** Orgs whose customer secrets still wait for a runner (the org settings banner). */
	async waitingOrgs(orgIds: string[]): Promise<Set<string>> {
		if (!orgIds.length) return new Set();
		const rows = await this.deps.db.select({ ownerId: secret.ownerId, name: secret.name }).from(secret).where(and(eq(secret.scope, "org"), inArray(secret.ownerId, orgIds)));
		return new Set(rows.filter((r) => !isYardOwnSecret("org", r.name)).map((r) => r.ownerId));
	}
}
