import { api, unwrap } from "#lib/api.ts";
import type { components } from "@yard/shared/client";
import { sealForOrg, withSealed } from "#lib/vault.ts";
import { errorText } from "#lib/format/nav.ts";

export type OrgStorage = components["schemas"]["OrgStorage"];
export type StorageKind = OrgStorage["kind"];
export type StorageTestResult = components["schemas"]["StorageTestResult"];

export interface StorageDraft {
	kind: StorageKind;
	endpoint: string;
	region: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
}

/** An organization's bucket settings. The secret key is write-only. */
export class StorageState {
	saved = $state<OrgStorage | null>(null);
	draft = $state<StorageDraft>({ kind: "managed", endpoint: "", region: "", bucket: "", accessKeyId: "", secretAccessKey: "" });
	busy = $state(false);
	testing = $state(false);
	error = $state<string | null>(null);
	result = $state<StorageTestResult | null>(null);

	constructor(private readonly orgId: () => string | undefined) {}

	get dirty(): boolean {
		const s = this.saved;
		const d = this.draft;
		if (!s) return false;
		return d.kind !== s.kind || d.endpoint !== (s.endpoint ?? "") || d.region !== (s.region ?? "") || d.bucket !== (s.bucket ?? "") || d.accessKeyId !== (s.accessKeyId ?? "") || d.secretAccessKey !== "";
	}

	#adopt(saved: OrgStorage): void {
		this.saved = saved;
		this.draft = { kind: saved.kind, endpoint: saved.endpoint ?? "", region: saved.region ?? "", bucket: saved.bucket ?? "", accessKeyId: saved.accessKeyId ?? "", secretAccessKey: "" };
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		try {
			this.#adopt(await unwrap(api.GET("/v1/orgs/{org}/storage", { params: { path: { org } } })));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	setKind(kind: StorageKind): void {
		this.draft.kind = kind;
		this.result = null;
		this.error = null;
	}

	async save(): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.busy = true;
		this.error = null;
		this.result = null;
		const d = this.draft;
		try {
			const plain =
				d.kind === "managed"
					? { kind: d.kind }
					: {
							kind: d.kind,
							endpoint: d.endpoint.trim() || undefined,
							region: d.region.trim() || undefined,
							bucket: d.bucket.trim() || undefined,
							accessKeyId: d.accessKeyId.trim() || undefined,
						};
			const put = (body: typeof plain & { sealedSecretAccessKey?: { id: string; sealed: string } }) => unwrap(api.PUT("/v1/orgs/{org}/storage", { params: { path: { org } }, body }));
			// A new secret key leaves this browser sealed to the org vault (decision 22).
			const saved = d.kind !== "managed" && d.secretAccessKey ? await withSealed((fresh) => sealForOrg(org, d.secretAccessKey, { fresh }), (sealedSecretAccessKey) => put({ ...plain, sealedSecretAccessKey })) : await put(plain);
			this.#adopt(saved);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	async test(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		this.testing = true;
		this.error = null;
		try {
			this.result = await unwrap(api.POST("/v1/orgs/{org}/storage/test", { params: { path: { org } } }));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.testing = false;
		}
	}
}
