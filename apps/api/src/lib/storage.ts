import { eq } from "drizzle-orm";
import type { OrgStorage, StorageKind } from "@horus/shared/contract";
import type { Db } from "../db/client.ts";
import { orgStorage } from "../db/schema/index.ts";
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
};

const unescapeXml = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export class Storage {
	constructor(
		private readonly db: Db,
		private readonly env: Env,
		private readonly secrets: SecretStore,
	) {}

	/** The platform bucket from the environment, if one is configured. */
	private platform(): BucketConfig | null {
		const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION } = this.env;
		if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
		return { endpoint: S3_ENDPOINT, region: S3_REGION, bucket: S3_BUCKET, accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY };
	}

	/** The bucket an org's files go to: its own when configured, else the platform's. Null means storage is off. */
	async bucketFor(orgId: string): Promise<BucketConfig | null> {
		const [row] = await this.db.select().from(orgStorage).where(eq(orgStorage.orgId, orgId));
		if (row && row.kind !== "managed") {
			const secretAccessKey = await this.secrets.get("org", orgId, SECRET_NAME);
			const endpoint = row.endpoint || defaultEndpoint(row.kind, row.region);
			if (endpoint && row.bucket && row.accessKeyId && secretAccessKey) {
				return { endpoint, region: row.region || "auto", bucket: row.bucket, accessKeyId: row.accessKeyId, secretAccessKey };
			}
			return null;
		}
		return this.platform();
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

	async update(orgId: string, input: { kind: StorageKind; endpoint?: string; region?: string; bucket?: string; accessKeyId?: string; secretAccessKey?: string }): Promise<void> {
		const values = { kind: input.kind, endpoint: input.endpoint ?? null, region: input.region ?? null, bucket: input.bucket ?? null, accessKeyId: input.accessKeyId ?? null };
		await this.db.insert(orgStorage).values({ orgId, ...values }).onConflictDoUpdate({ target: orgStorage.orgId, set: { ...values, updatedAt: new Date() } });
		if (input.kind === "managed") await this.secrets.delete("org", orgId, SECRET_NAME);
		else if (input.secretAccessKey) await this.secrets.put("org", orgId, SECRET_NAME, input.secretAccessKey);
	}

	async sign(orgId: string, method: "GET" | "PUT" | "DELETE", key: string, expiresIn = 900): Promise<string | null> {
		const bucket = await this.bucketFor(orgId);
		return bucket ? presign(bucket, { method, key, expiresIn }) : null;
	}

	/** Every key under a prefix. */
	async list(orgId: string, prefix: string): Promise<string[]> {
		const bucket = await this.bucketFor(orgId);
		if (!bucket) return [];
		const found: string[] = [];
		let token: string | undefined;
		do {
			const res = await fetch(presign(bucket, { method: "GET", key: "", expiresIn: 120, query: { "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) } }));
			if (!res.ok) throw new Error(`listing the bucket failed with ${res.status}`);
			const xml = await res.text();
			for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) found.push(unescapeXml(m[1]!));
			token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] : undefined;
		} while (token);
		return found;
	}

	/** Deletes everything under a prefix. Returns how many objects went. */
	async deletePrefix(orgId: string, prefix: string): Promise<number> {
		// A prefix that is not a full directory under one org would take other people's files with it.
		if (!prefix.startsWith(`orgs/${orgId}/`) || !prefix.endsWith("/")) throw new Error("refusing to delete an unscoped prefix");
		const bucket = await this.bucketFor(orgId);
		if (!bucket) return 0;
		const all = await this.list(orgId, prefix);
		for (const key of all) {
			const res = await fetch(presign(bucket, { method: "DELETE", key, expiresIn: 120 }), { method: "DELETE" });
			if (!res.ok && res.status !== 404) throw new Error(`deleting ${key} failed with ${res.status}`);
		}
		return all.length;
	}

	/** Writes, reads back and deletes a probe object, reporting the first step that fails. */
	async test(orgId: string): Promise<{ ok: boolean; step: string | null; detail: string | null }> {
		const bucket = await this.bucketFor(orgId);
		if (!bucket) return { ok: false, step: "configure", detail: "No bucket is configured." };
		const key = `orgs/${orgId}/.horus-probe-${Date.now()}`;
		const body = `horus probe ${new Date().toISOString()}`;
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
