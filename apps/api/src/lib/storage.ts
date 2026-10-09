import { RequestError } from "@yard/shared";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { OrgStorage, StorageKind } from "@yard/shared/contract";
import type { Db } from "../db/client.ts";
import { orgStorage, storageBucket, storageMigration, workspace } from "../db/schema/index.ts";
import type { Env } from "../env.ts";
import { presign, type BucketConfig } from "./s3-presign.ts";
import type { SecretStore } from "./secretbox.ts";

const SECRET_NAME = "storage";

/** Default endpoint for a provider when the org did not give one. */
function defaultEndpoint(kind: StorageKind, region: string | null): string | null {
	if (kind === "s3") return `https://s3.${region || "us-east-1"}.amazonaws.com`;
	if (kind === "gcs") return "https://storage.googleapis.com";
	return null; // R2 endpoints are per account.
}

/** Object keys. One place, so the API is the only thing that ever builds a key. */
export const keys = {
	workspace: (orgId: string, workspaceId: string, path: string) => `orgs/${orgId}/workspaces/${workspaceId}/${path}`,
	upload: (orgId: string, uploadId: string, name: string) => `orgs/${orgId}/uploads/${uploadId}/${name}`,
	workspacePrefix: (orgId: string, workspaceId: string) => `orgs/${orgId}/workspaces/${workspaceId}/`,
	/** A project's worktree packed for the runner that hosts its apps, when that is another runner (docs/hosting.md, Source and builds). */
	hosted: (orgId: string, containerId: string, repo: string) => `orgs/${orgId}/hosted/${containerId}/${repo}.tar.gz`,
	account: (kind: "users" | "orgs", ownerId: string, name: string) => `account/${kind}/${ownerId}/${name}`,
};

export type BucketRow = typeof storageBucket.$inferSelect;

/** Which bucket a call is about: an org's (its default for new workspaces) or one workspace's own. */
export type StorageScope = string | { orgId: string; workspaceId?: string | null };
const scopeOf = (where: StorageScope) => (typeof where === "string" ? { orgId: where, workspaceId: null } : { orgId: where.orgId, workspaceId: where.workspaceId ?? null });

/** Where a registry bucket's secret key is sealed. */
export const bucketSecret = (row: Pick<BucketRow, "id" | "scope" | "orgId">) => ({ scope: row.scope === "org" ? ("org" as const) : ("instance" as const), owner: row.scope === "org" ? row.orgId! : "storage", name: `bucket:${row.id}` });

/**
 * How long a runner's sync URLs live. A move between buckets waits this long (plus a little) before its final copy,
 * so no URL handed out before the move can still write to the old bucket afterwards.
 */
export const RUNNER_URL_SECONDS = 900;

/** While a workspace moves between buckets, signed URLs live this long at most. */
export const MIGRATING_URL_SECONDS = 120;

const unescapeXml = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export class Storage {
	constructor(
		private readonly db: Db,
		private readonly env: Env,
		private readonly secrets: SecretStore,
	) {}

	/** The bucket for API/account content (avatars, org images) from S3_*; never holds workspace files. */
	accountBucket(): BucketConfig | null {
		const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION } = this.env;
		if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
		return { endpoint: S3_ENDPOINT, region: S3_REGION, bucket: S3_BUCKET, accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY };
	}

	/** A registry bucket's connection details, or null when its secret is missing (or unreadable). */
	async configOf(row: BucketRow): Promise<BucketConfig | null> {
		const where = bucketSecret(row);
		const secretAccessKey = await this.secrets.get(where.scope, where.owner, where.name);
		const endpoint = row.endpoint || (row.provider === "s3" || row.provider === "gcs" ? defaultEndpoint(row.provider, row.region) : null);
		if (!endpoint || !row.accessKeyId || !secretAccessKey) return null;
		return { endpoint, region: row.region || "auto", bucket: row.bucket, accessKeyId: row.accessKeyId, secretAccessKey };
	}

	/** The registry bucket a new workspace of this org goes to: the org's default, else the host's default. */
	async defaultBucketRow(orgId: string): Promise<BucketRow | null> {
		const rows = await this.db
			.select()
			.from(storageBucket)
			.where(and(eq(storageBucket.acceptsNew, true), or(and(eq(storageBucket.scope, "org"), eq(storageBucket.orgId, orgId)), eq(storageBucket.scope, "instance"))));
		const rank = (r: BucketRow) => (r.scope === "org" ? 0 : 2) + (r.isDefault ? 0 : 1);
		return rows.sort((a, b) => rank(a) - rank(b))[0] ?? null;
	}

	/** The bucket rows a workspace of this org may be created in or moved to. */
	async choices(orgId: string): Promise<BucketRow[]> {
		return this.db
			.select()
			.from(storageBucket)
			.where(or(and(eq(storageBucket.scope, "org"), eq(storageBucket.orgId, orgId)), eq(storageBucket.scope, "instance")));
	}

	/** The bucket one call is about. A workspace pinned to a bucket always uses that one. */
	async resolve(where: StorageScope): Promise<BucketConfig | null> {
		const { orgId, workspaceId } = scopeOf(where);
		if (workspaceId) {
			const [ws] = await this.db.select({ bucketId: workspace.storageBucketId }).from(workspace).where(eq(workspace.id, workspaceId));
			if (ws?.bucketId) {
				const [row] = await this.db.select().from(storageBucket).where(eq(storageBucket.id, ws.bucketId));
				return row ? this.configOf(row) : null;
			}
		}
		return this.bucketFor(orgId);
	}

	/**
	 * The bucket an org's new workspaces go to: a registry default when there is one, else (an instance that has
	 * not imported its buckets yet) the org's own bucket. Null means storage is off.
	 */
	async bucketFor(orgId: string): Promise<BucketConfig | null> {
		const registered = await this.defaultBucketRow(orgId);
		if (registered) return this.configOf(registered);
		return this.legacyBucketFor(orgId);
	}

	/** Before the registry: an org's own bucket from `org_storage`. Workspace files never fall back to S3_*. */
	private async legacyBucketFor(orgId: string): Promise<BucketConfig | null> {
		const [row] = await this.db.select().from(orgStorage).where(eq(orgStorage.orgId, orgId));
		if (row && row.kind !== "managed") {
			const secretAccessKey = await this.secrets.get("org", orgId, SECRET_NAME);
			const endpoint = row.endpoint || defaultEndpoint(row.kind, row.region);
			if (endpoint && row.bucket && row.accessKeyId && secretAccessKey) {
				return { endpoint, region: row.region || "auto", bucket: row.bucket, accessKeyId: row.accessKeyId, secretAccessKey };
			}
			return null;
		}
		return null;
	}

	async describe(orgId: string): Promise<OrgStorage> {
		const [row] = await this.db.select().from(orgStorage).where(eq(orgStorage.orgId, orgId));
		const hasSecret = !!(await this.secrets.get("org", orgId, SECRET_NAME));
		return {
			kind: row?.kind ?? "managed",
			endpoint: row?.endpoint ?? null,
			region: row?.region ?? null,
			bucket: row?.bucket ?? null,
			accessKeyId: row?.accessKeyId ?? null,
			hasSecret,
			usable: !!(await this.bucketFor(orgId)),
		};
	}

	/**
	 * Brings the registry up to date with what the instance used before it (idempotent; at boot, and after the old
	 * single-bucket settings change): an env bucket from before S3_* became account-only is dropped, each org's own bucket its default,
	 * and every workspace not pinned yet is pinned to the bucket that holds its files today.
	 */
	async importLegacy(onlyOrg?: string): Promise<void> {
		const { db } = this;
		if (!onlyOrg) {
			// S3_* is for account content only. A bucket imported from it earlier is dropped; its workspaces are re-pinned below.
			for (const env of await db.select().from(storageBucket).where(eq(storageBucket.source, "env"))) {
				await db.transaction(async (tx) => {
					await tx
						.update(storageMigration)
						.set({ state: "failed", error: "The S3_* bucket no longer holds workspace files.", finishedAt: new Date() })
						.where(and(inArray(storageMigration.state, ["copying", "catchup"]), or(eq(storageMigration.fromBucketId, env.id), eq(storageMigration.toBucketId, env.id))));
					await tx.update(workspace).set({ storageBucketId: null }).where(eq(workspace.storageBucketId, env.id));
					await tx.delete(storageBucket).where(eq(storageBucket.id, env.id));
				});
			}
		}
		const legacy = await db.select().from(orgStorage).where(onlyOrg ? eq(orgStorage.orgId, onlyOrg) : undefined);
		for (const row of legacy) {
			const [existing] = await db.select().from(storageBucket).where(and(eq(storageBucket.orgId, row.orgId), eq(storageBucket.source, "legacy")));
			if (row.kind === "managed" || !row.bucket) {
				// Back to the host's bucket: new workspaces follow; pinned ones stay where their files are.
				if (existing) await db.update(storageBucket).set({ acceptsNew: false, isDefault: false }).where(eq(storageBucket.id, existing.id));
				continue;
			}
			const values = { name: existing?.name ?? "Organization bucket", provider: row.kind as "r2" | "s3" | "gcs", endpoint: row.endpoint, region: row.region, bucket: row.bucket, accessKeyId: row.accessKeyId, isDefault: true, acceptsNew: true };
			const [saved] = existing
				? await db.update(storageBucket).set(values).where(eq(storageBucket.id, existing.id)).returning()
				: await db.insert(storageBucket).values({ scope: "org", orgId: row.orgId, source: "legacy", ...values }).returning();
			// Secrets are bound to their owner and name, so they are re-sealed under the bucket's name, not renamed.
			const secret = await this.secrets.get("org", row.orgId, SECRET_NAME);
			if (secret) {
				const where = bucketSecret(saved!);
				await this.secrets.put(where.scope, where.owner, where.name, secret);
			}
		}
		// Pin what is not pinned yet to the bucket that resolves for it now.
		const unpinned = await db.select({ id: workspace.id, orgId: workspace.orgId }).from(workspace).where(and(isNull(workspace.storageBucketId), onlyOrg ? eq(workspace.orgId, onlyOrg) : undefined));
		for (const ws of unpinned) {
			const row = await this.defaultBucketRow(ws.orgId);
			if (row) await db.update(workspace).set({ storageBucketId: row.id }).where(and(eq(workspace.id, ws.id), isNull(workspace.storageBucketId)));
		}
	}

	/** Refuses new upload URLs for a workspace in its final catch-up copy; limits how long others live while it moves. */
	private async migrationGate(where: StorageScope, method: "GET" | "PUT" | "DELETE", expiresIn: number): Promise<number> {
		const { workspaceId } = scopeOf(where);
		if (!workspaceId) return expiresIn;
		const [active] = await this.db
			.select({ state: storageMigration.state })
			.from(storageMigration)
			.where(and(eq(storageMigration.workspaceId, workspaceId), inArray(storageMigration.state, ["copying", "catchup"])));
		if (!active) return expiresIn;
		if (active.state === "catchup" && method !== "GET") throw new RequestError(409, "storage_migrating", "This workspace is moving to another bucket; try again in a minute.");
		return Math.min(expiresIn, MIGRATING_URL_SECONDS);
	}

	async update(orgId: string, input: { kind: StorageKind; endpoint?: string; region?: string; bucket?: string; accessKeyId?: string; secretAccessKey?: string }): Promise<void> {
		const values = { kind: input.kind, endpoint: input.endpoint ?? null, region: input.region ?? null, bucket: input.bucket ?? null, accessKeyId: input.accessKeyId ?? null };
		await this.db.insert(orgStorage).values({ orgId, ...values }).onConflictDoUpdate({ target: orgStorage.orgId, set: { ...values, updatedAt: new Date() } });
		if (input.kind === "managed") await this.secrets.delete("org", orgId, SECRET_NAME);
		else if (input.secretAccessKey) await this.secrets.put("org", orgId, SECRET_NAME, input.secretAccessKey);
		// The registry follows: new workspaces use the new setting, existing ones stay on the bucket that holds their files.
		await this.importLegacy(orgId);
	}

	async sign(where: StorageScope, method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 900): Promise<string | null> {
		const lifetime = await this.migrationGate(where, method, expiresIn);
		const bucket = await this.resolve(where);
		return bucket ? presign(bucket, { method, key, expiresIn: lifetime }) : null;
	}

	/**
	 * Signs in the bucket a thing was put in, by its id (an upload started before its workspace moved to another
	 * bucket is read from the one it went to). Without an id, as `sign`.
	 */
	async signFrom(bucketId: string | null, where: StorageScope, method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 900): Promise<string | null> {
		if (!bucketId) return this.sign(where, method, key, expiresIn);
		const [row] = await this.db.select().from(storageBucket).where(eq(storageBucket.id, bucketId));
		const bucket = row ? await this.configOf(row) : null;
		return bucket ? presign(bucket, { method, key, expiresIn }) : null;
	}

	/** Signs account content (avatars, org images) in the S3_* bucket; null when none is set. */
	signAccount(method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 900): string | null {
		const bucket = this.accountBucket();
		return bucket ? presign(bucket, { method, key, expiresIn }) : null;
	}

	/** Signs against one given bucket (moving a workspace between buckets). */
	signIn(bucket: BucketConfig, method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 300): string {
		return presign(bucket, { method, key, expiresIn });
	}

	/** Every key under a prefix. */
	async list(where: StorageScope, prefix: string, inBucket?: BucketConfig): Promise<string[]> {
		const bucket = inBucket ?? (await this.resolve(where));
		if (!bucket) return [];
		const found: string[] = [];
		let token: string | undefined;
		do {
			const res = await fetch(presign(bucket, { method: "GET", key: "", expiresIn: 120, query: { "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) } }));
			if (!res.ok) throw new Error(`listing the bucket failed with ${res.status}`);
			const xml = await res.text();
			for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) found.push(unescapeXml(m[1]!));
			const next = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] : undefined;
			token = next ? unescapeXml(next) : undefined;
		} while (token);
		return found;
	}

	/** Deletes everything under a prefix. Returns how many objects went. */
	async deletePrefix(where: StorageScope, prefix: string): Promise<number> {
		const { orgId } = scopeOf(where);
		// A prefix that is not a full directory under one org would take other people's files with it.
		if (!prefix.startsWith(`orgs/${orgId}/`) || !prefix.endsWith("/")) throw new Error("refusing to delete an unscoped prefix");
		const bucket = await this.resolve(where);
		if (!bucket) return 0;
		const all = await this.list(where, prefix, bucket);
		for (const key of all) {
			const res = await fetch(presign(bucket, { method: "DELETE", key, expiresIn: 120 }), { method: "DELETE" });
			if (!res.ok && res.status !== 404) throw new Error(`deleting ${key} failed with ${res.status}`);
		}
		return all.length;
	}

	/** Writes, reads back and deletes a probe object, reporting the first step that fails. */
	async test(orgId: string, inBucket?: BucketConfig | null): Promise<{ ok: boolean; step: string | null; detail: string | null }> {
		const bucket = inBucket === undefined ? await this.bucketFor(orgId) : inBucket;
		if (!bucket) return { ok: false, step: "configure", detail: "No bucket is configured, or its secret key is missing." };
		const key = `orgs/${orgId}/.yard-probe-${Date.now()}`;
		const body = `yard probe ${new Date().toISOString()}`;
		const steps: [string, () => Promise<Response>][] = [
			["write", () => fetch(presign(bucket, { method: "PUT", key, expiresIn: 60 }), { method: "PUT", body })],
			["read", () => fetch(presign(bucket, { method: "GET", key, expiresIn: 60 }))],
			["delete", () => fetch(presign(bucket, { method: "DELETE", key, expiresIn: 60 }), { method: "DELETE" })],
		];
		for (const [step, run] of steps) {
			try {
				const res = await run();
				if (!res.ok) return { ok: false, step, detail: `The bucket answered ${res.status}. ${(await res.text()).replace(/<[^>]+>/g, " ").trim().slice(0, 200)}` };
				if (step === "read" && (await res.text()) !== body) return { ok: false, step, detail: "The object read back did not match what was written." };
			} catch (err) {
				return { ok: false, step, detail: `Could not reach the bucket: ${err instanceof Error ? err.message : String(err)}` };
			}
		}
		return { ok: true, step: null, detail: null };
	}
}
