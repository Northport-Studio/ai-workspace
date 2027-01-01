import { RequestError } from "@yard/shared";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { OrgStorage, StorageKind } from "@yard/shared/contract";
import type { Db } from "../db/client.ts";
import { orgStorage, storageBucket, storageMigration, workspace } from "../db/schema/index.ts";
import type { Env } from "../env.ts";
import { copySource, presign, type BucketConfig, type PresignInput } from "./s3-presign.ts";
import type { SecretStore } from "./secretbox.ts";
import { customerSecretForRunner, hasCustomerSecret, putCustomerSecret, deleteCustomerSecret, type SealedForRunner, type SealedStore, type SecretInput } from "./vault.ts";

/**
 * A bucket as the API knows it. Its secret key is in plain only for Yard's own buckets (the account bucket, instance
 * buckets) and an org bucket from before the vault; an org's is sealed to its vault (decision 22), and then only a
 * runner holding the vault signs requests for it (`storage.presign`).
 */
export type Bucket = Omit<BucketConfig, "secretAccessKey"> & ({ secretAccessKey: string; sealed?: undefined } | { secretAccessKey?: undefined; sealed: SealedForRunner; orgId: string });

/** Signs requests with a sealed bucket key on a runner of `orgId` holding its vault. */
export type RemoteSigner = (orgId: string, bucket: Omit<BucketConfig, "secretAccessKey">, secret: SealedForRunner, requests: PresignInput[]) => Promise<string[]>;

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
	/** A project's worktree packed for a remote run on another runner of the org (docs/runner.md → Remote runs). */
	remote: (orgId: string, runId: string, repo: string) => `orgs/${orgId}/remote/${runId}/src/${repo}.tar.gz`,
	/** What a remote run left in `$YARD_OUT`, packed by the runner it ran on. */
	remoteOutput: (orgId: string, runId: string) => `orgs/${orgId}/remote/${runId}/out.tar.gz`,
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
		private readonly sealed: SealedStore,
	) {}

	/** Set once the runner link exists (`createDeps`). */
	remoteSigner: RemoteSigner | null = null;

	private get stores() {
		return { secrets: this.secrets, sealed: this.sealed };
	}

	/** Signs requests: here with a plain key, on a runner with a sealed one. */
	async presignMany(bucket: Bucket, requests: PresignInput[]): Promise<string[]> {
		if (bucket.secretAccessKey !== undefined) return requests.map((r) => presign(bucket as BucketConfig, r));
		if (!this.remoteSigner) throw new RequestError(409, "vault_unavailable", "Signing for this bucket needs one of the organization's computers.");
		const { sealed, orgId, secretAccessKey: _none, ...plain } = bucket;
		const out: string[] = [];
		for (let i = 0; i < requests.length; i += 500) out.push(...(await this.remoteSigner(orgId, plain, sealed, requests.slice(i, i + 500))));
		return out;
	}

	async presign(bucket: Bucket, request: PresignInput): Promise<string> {
		return (await this.presignMany(bucket, [request]))[0]!;
	}

	/** The bucket for API/account content (avatars, org images) from S3_*; never holds workspace files. */
	accountBucket(): BucketConfig | null {
		const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION } = this.env;
		if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
		return { endpoint: S3_ENDPOINT, region: S3_REGION, bucket: S3_BUCKET, accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY };
	}

	/** A registry bucket's connection details, or null when its secret is missing (or unreadable). */
	async configOf(row: BucketRow): Promise<Bucket | null> {
		const where = bucketSecret(row);
		const endpoint = row.endpoint || (row.provider === "s3" || row.provider === "gcs" ? defaultEndpoint(row.provider, row.region) : null);
		if (!endpoint || !row.accessKeyId) return null;
		const base = { endpoint, region: row.region || "auto", bucket: row.bucket, accessKeyId: row.accessKeyId };
		// An instance bucket is Yard's own: its key stays under the master key.
		if (where.scope === "instance") {
			const secretAccessKey = await this.secrets.get(where.scope, where.owner, where.name);
			return secretAccessKey ? { ...base, secretAccessKey } : null;
		}
		const secret = await customerSecretForRunner(this.stores, "org", where.owner, where.name);
		if (!secret) return null;
		return secret.sealed ? { ...base, sealed: secret.sealed, orgId: where.owner } : { ...base, secretAccessKey: secret.plain };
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
	async resolve(where: StorageScope): Promise<Bucket | null> {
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
	async bucketFor(orgId: string): Promise<Bucket | null> {
		const registered = await this.defaultBucketRow(orgId);
		if (registered) return this.configOf(registered);
		return this.legacyBucketFor(orgId);
	}

	/** Before the registry: an org's own bucket from `org_storage`. Workspace files never fall back to S3_*. */
	private async legacyBucketFor(orgId: string): Promise<Bucket | null> {
		const [row] = await this.db.select().from(orgStorage).where(eq(orgStorage.orgId, orgId));
		if (row && row.kind !== "managed") {
			const secret = await customerSecretForRunner(this.stores, "org", orgId, SECRET_NAME);
			const endpoint = row.endpoint || defaultEndpoint(row.kind, row.region);
			if (endpoint && row.bucket && row.accessKeyId && secret) {
				const base = { endpoint, region: row.region || "auto", bucket: row.bucket, accessKeyId: row.accessKeyId };
				return secret.sealed ? { ...base, sealed: secret.sealed, orgId } : { ...base, secretAccessKey: secret.plain };
			}
			return null;
		}
		return null;
	}

	async describe(orgId: string): Promise<OrgStorage> {
		const [row] = await this.db.select().from(orgStorage).where(eq(orgStorage.orgId, orgId));
		const [legacy] = await this.db.select({ id: storageBucket.id }).from(storageBucket).where(and(eq(storageBucket.orgId, orgId), eq(storageBucket.source, "legacy")));
		const hasSecret = (await hasCustomerSecret(this.stores, "org", orgId, SECRET_NAME)) || (!!legacy && (await this.sealed.has("org", orgId, `bucket:${legacy.id}`)));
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
	 * Brings the registry up to date with the org's single-bucket setting (after it changes): the org's own bucket
	 * becomes its default, and every workspace of the org not pinned yet is pinned to the bucket that holds its files today.
	 */
	private async syncOrgBucket(orgId: string): Promise<void> {
		const { db } = this;
		const legacy = await db.select().from(orgStorage).where(eq(orgStorage.orgId, orgId));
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
			const where = bucketSecret(saved!);
			const secret = await this.secrets.get("org", row.orgId, SECRET_NAME);
			if (secret) await this.secrets.put(where.scope, where.owner, where.name, secret);
			// A sealed key is bound to its own id, not its name: it moves to the bucket's name as it is (decision 22).
			if (await this.sealed.has("org", row.orgId, SECRET_NAME)) {
				await this.sealed.delete("org", row.orgId, where.name);
				await this.sealed.rename("org", row.orgId, SECRET_NAME, where.name);
				await this.secrets.delete(where.scope, where.owner, where.name);
			}
		}
		await this.pinUnpinned(orgId);
	}

	/**
	 * Pins every workspace not pinned yet (made while no bucket took new workspaces) to the bucket that resolves for it
	 * now, the one its files went to: of one org, or of all when a host bucket changed.
	 */
	async pinUnpinned(orgId?: string): Promise<void> {
		const { db } = this;
		const unpinned = await db.select({ id: workspace.id, orgId: workspace.orgId }).from(workspace).where(and(isNull(workspace.storageBucketId), orgId ? eq(workspace.orgId, orgId) : undefined));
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

	/**
	 * Sets the org's own bucket. Its secret key comes `sealed` to the org vault (decision 22), or in plain from a client
	 * older than the vault; `put` stores it with the vault for `orgId`.
	 */
	async update(
		orgId: string,
		input: { kind: StorageKind; endpoint?: string; region?: string; bucket?: string; accessKeyId?: string; secretAccessKey?: string; sealedSecretAccessKey?: { id: string; sealed: string } },
		put: (secret: SecretInput) => Promise<boolean>,
	): Promise<void> {
		const values = { kind: input.kind, endpoint: input.endpoint ?? null, region: input.region ?? null, bucket: input.bucket ?? null, accessKeyId: input.accessKeyId ?? null };
		await this.db.insert(orgStorage).values({ orgId, ...values }).onConflictDoUpdate({ target: orgStorage.orgId, set: { ...values, updatedAt: new Date() } });
		if (input.kind === "managed") await deleteCustomerSecret(this.stores, "org", orgId, SECRET_NAME);
		else await put({ sealed: input.sealedSecretAccessKey, value: input.secretAccessKey });
		// The registry follows: new workspaces use the new setting, existing ones stay on the bucket that holds their files.
		await this.syncOrgBucket(orgId);
	}

	async sign(where: StorageScope, method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 900): Promise<string | null> {
		const lifetime = await this.migrationGate(where, method, expiresIn);
		const bucket = await this.resolve(where);
		return bucket ? this.presign(bucket, { method, key, expiresIn: lifetime }) : null;
	}

	/** `sign` for many keys at once (a runner's sync): one round trip to the runner that signs. */
	async signMany(where: StorageScope, items: { method: "GET" | "PUT" | "DELETE"; key: string }[], expiresIn = 900): Promise<string[] | null> {
		const signed = await this.signRequests(where, items, expiresIn);
		return signed ? signed.map((s) => s.url) : null;
	}

	/**
	 * `signMany` that also signs server-side copies (sync manifest v2 follows a moved file to its new key inside the
	 * bucket): an item with `copyFrom` is a PUT of `key` that must carry the returned `headers` (`x-amz-copy-source`
	 * naming `copyFrom` in the same bucket), so its bytes never leave the bucket.
	 */
	async signRequests(where: StorageScope, items: { method: "GET" | "PUT" | "DELETE"; key: string; copyFrom?: string }[], expiresIn = 900): Promise<{ url: string; headers?: Record<string, string> }[] | null> {
		const lifetime = Math.min(...(await Promise.all(items.map((i) => this.migrationGate(where, i.method, expiresIn)))), expiresIn);
		const bucket = await this.resolve(where);
		if (!bucket) return null;
		const requests = items.map((i) => ({ method: i.method, key: i.key, expiresIn: lifetime, ...(i.copyFrom !== undefined ? { headers: { "x-amz-copy-source": copySource(bucket, i.copyFrom) } } : {}) }));
		const urls = await this.presignMany(bucket, requests);
		return urls.map((url, n) => (requests[n]!.headers ? { url, headers: requests[n]!.headers } : { url }));
	}

	/**
	 * Signs in the bucket a thing was put in, by its id (an upload started before its workspace moved to another
	 * bucket is read from the one it went to). Without an id, as `sign`.
	 */
	async signFrom(bucketId: string | null, where: StorageScope, method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 900): Promise<string | null> {
		if (!bucketId) return this.sign(where, method, key, expiresIn);
		const [row] = await this.db.select().from(storageBucket).where(eq(storageBucket.id, bucketId));
		const bucket = row ? await this.configOf(row) : null;
		return bucket ? this.presign(bucket, { method, key, expiresIn }) : null;
	}

	/** Signs account content (avatars, org images) in the S3_* bucket; null when none is set. */
	signAccount(method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 900): string | null {
		const bucket = this.accountBucket();
		return bucket ? presign(bucket, { method, key, expiresIn }) : null;
	}

	/** Signs against one given bucket (moving a workspace between buckets). */
	signIn(bucket: Bucket, method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 300): Promise<string> {
		return this.presign(bucket, { method, key, expiresIn });
	}

	/** Every key under a prefix. */
	async list(where: StorageScope, prefix: string, inBucket?: Bucket): Promise<string[]> {
		const bucket = inBucket ?? (await this.resolve(where));
		if (!bucket) return [];
		const found: string[] = [];
		let token: string | undefined;
		do {
			const res = await fetch(await this.presign(bucket, { method: "GET", key: "", expiresIn: 120, query: { "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) } }));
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
		const urls = all.length ? await this.presignMany(bucket, all.map((key) => ({ method: "DELETE" as const, key, expiresIn: 300 }))) : [];
		for (const [i, key] of all.entries()) {
			const res = await fetch(urls[i]!, { method: "DELETE" });
			if (!res.ok && res.status !== 404) throw new Error(`deleting ${key} failed with ${res.status}`);
		}
		return all.length;
	}

	/** Writes, reads back and deletes a probe object, reporting the first step that fails. */
	async test(orgId: string, inBucket?: Bucket | null): Promise<{ ok: boolean; step: string | null; detail: string | null }> {
		const bucket = inBucket === undefined ? await this.bucketFor(orgId) : inBucket;
		if (!bucket) return { ok: false, step: "configure", detail: "No bucket is configured, or its secret key is missing." };
		const key = `orgs/${orgId}/.yard-probe-${Date.now()}`;
		const body = `yard probe ${new Date().toISOString()}`;
		let urls: string[];
		try {
			urls = await this.presignMany(bucket, [
				{ method: "PUT", key, expiresIn: 60 },
				{ method: "GET", key, expiresIn: 60 },
				{ method: "DELETE", key, expiresIn: 60 },
			]);
		} catch (err) {
			return { ok: false, step: "sign", detail: err instanceof Error ? err.message : String(err) };
		}
		const steps: [string, () => Promise<Response>][] = [
			["write", () => fetch(urls[0]!, { method: "PUT", body })],
			["read", () => fetch(urls[1]!)],
			["delete", () => fetch(urls[2]!, { method: "DELETE" })],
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
