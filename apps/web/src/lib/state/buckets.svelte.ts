import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { sealForOrg, withSealed } from "#lib/vault.ts";

export type StorageBucket = components["schemas"]["StorageBucket"];
export type WorkspaceStorage = components["schemas"]["WorkspaceStorage"];
export type BucketDraft = components["schemas"]["CreateStorageBucketBody"] & { secretAccessKey: string };

export const PROVIDER_LABEL: Record<StorageBucket["provider"], string> = { r2: "Cloudflare R2", s3: "Amazon S3", gcs: "Google Cloud Storage", s3c: "S3-compatible" };

const emptyDraft = (): BucketDraft => ({ name: "", provider: "r2", endpoint: "", region: "", bucket: "", accessKeyId: "", secretAccessKey: "", isDefault: false, acceptsNew: true });

/**
 * A list of storage buckets: the host's (`/admin/storage`) or an
 * organization's (Settings → Storage, and the picker when a workspace is
 * made). Add, make default, stop taking new workspaces, test, remove.
 */
export class BucketsState {
	buckets = $state.raw<StorageBucket[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	adding = $state(false);
	draft = $state<BucketDraft>(emptyDraft());
	tested = $state<Record<string, { ok: boolean; detail: string | null }>>({});

	constructor(private readonly owner: () => { kind: "instance" } | { kind: "org"; orgId: string } | null) {}

	/** The org's choices for a new workspace: those that take new workspaces, the default first. */
	get choices(): StorageBucket[] {
		return this.buckets.filter((b) => b.acceptsNew).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || (a.scope === "org" ? -1 : 1));
	}

	async load(): Promise<void> {
		const owner = this.owner();
		if (!owner) return;
		try {
			this.buckets = (owner.kind === "instance" ? await unwrap(api.GET("/v1/admin/storage/buckets")) : await unwrap(api.GET("/v1/orgs/{org}/storage/buckets", { params: { path: { org: owner.orgId } } }))).buckets;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	openAdd(): void {
		this.draft = emptyDraft();
		this.adding = true;
		this.error = null;
	}

	async add(): Promise<boolean> {
		const owner = this.owner();
		if (!owner) return false;
		const body = { ...this.draft, endpoint: this.draft.endpoint || undefined, region: this.draft.region || undefined };
		return this.#run("add", async () => {
			if (owner.kind === "instance") await unwrap(api.POST("/v1/admin/storage/buckets", { body }));
			else {
				// An org bucket's key leaves this browser sealed to the org vault (decision 22): only its runners sign with it.
				const { secretAccessKey, ...rest } = body;
				await withSealed(
					(fresh) => sealForOrg(owner.orgId, secretAccessKey, { fresh }),
					(sealedSecretAccessKey) => unwrap(api.POST("/v1/orgs/{org}/storage/buckets", { params: { path: { org: owner.orgId } }, body: { ...rest, sealedSecretAccessKey } })),
				);
			}
			this.adding = false;
			await this.load();
		});
	}

	async update(bucket: StorageBucket, body: { isDefault?: boolean; acceptsNew?: boolean; name?: string }): Promise<boolean> {
		const owner = this.owner();
		if (!owner) return false;
		return this.#run(`update:${bucket.id}`, async () => {
			if (owner.kind === "instance") await unwrap(api.PATCH("/v1/admin/storage/buckets/{id}", { params: { path: { id: bucket.id } }, body }));
			else await unwrap(api.PATCH("/v1/orgs/{org}/storage/buckets/{id}", { params: { path: { org: owner.orgId, id: bucket.id } }, body }));
			await this.load();
		});
	}

	async remove(bucket: StorageBucket): Promise<boolean> {
		const owner = this.owner();
		if (!owner) return false;
		return this.#run(`remove:${bucket.id}`, async () => {
			if (owner.kind === "instance") await unwrap(api.DELETE("/v1/admin/storage/buckets/{id}", { params: { path: { id: bucket.id } } }));
			else await unwrap(api.DELETE("/v1/orgs/{org}/storage/buckets/{id}", { params: { path: { org: owner.orgId, id: bucket.id } } }));
			await this.load();
		});
	}

	async test(bucket: StorageBucket): Promise<void> {
		const owner = this.owner();
		if (!owner) return;
		await this.#run(`test:${bucket.id}`, async () => {
			const result =
				owner.kind === "instance"
					? await unwrap(api.POST("/v1/admin/storage/buckets/{id}/test", { params: { path: { id: bucket.id } } }))
					: await unwrap(api.POST("/v1/orgs/{org}/storage/buckets/{id}/test", { params: { path: { org: owner.orgId, id: bucket.id } } }));
			this.tested = { ...this.tested, [bucket.id]: { ok: result.ok, detail: result.ok ? null : `${result.step}: ${result.detail ?? ""}` } };
		});
	}

	async #run(action: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
		this.error = null;
		try {
			await work();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}

/** Workspace settings: which bucket the files are in, and moving them. */
export class WorkspaceStorageState {
	storage = $state.raw<WorkspaceStorage | null>(null);
	error = $state<string | null>(null);
	busy = $state(false);
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly workspaceId: () => string | null) {}

	get moving(): boolean {
		const state = this.storage?.migration?.state;
		return state === "copying" || state === "catchup";
	}

	async load(): Promise<void> {
		const ws = this.workspaceId();
		if (!ws) return;
		try {
			this.storage = (await unwrap(api.GET("/v1/workspaces/{ws}/storage", { params: { path: { ws } } }))) as WorkspaceStorage;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
		// While a move runs, its progress is read again every two seconds.
		if (this.#timer) clearTimeout(this.#timer);
		if (this.moving) this.#timer = setTimeout(() => void this.load(), 2000);
	}

	async move(bucketId: string): Promise<boolean> {
		const ws = this.workspaceId();
		if (!ws || this.busy) return false;
		this.busy = true;
		this.error = null;
		try {
			this.storage = (await unwrap(api.POST("/v1/workspaces/{ws}/storage/migrate", { params: { path: { ws } }, body: { bucketId } }))) as WorkspaceStorage;
			void this.load();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	dispose(): void {
		if (this.#timer) clearTimeout(this.#timer);
	}
}
