import { log } from "../log.ts";
import type { SyncDeps } from "./engine.ts";

/**
 * Server-side copy and delete in the org's bucket, through URLs the API signs (`storage.sign` ops `copy` and `delete`):
 * the runner never holds the bucket's key, and a moved file's bytes never leave the bucket. The engine's `copy` and
 * `remove` deps (manifest v2 moves).
 */

const BATCH = 200;

type Sign = SyncDeps["sign"];

/** `copy` for `SyncEngine`: copies each `from` key to its `to` key; returns the targets the bucket confirmed. */
export function signedCopy(sign: Sign, fetchFn: typeof fetch = fetch): NonNullable<SyncDeps["copy"]> {
	return async (workspaceId, items) => {
		const done: string[] = [];
		for (let i = 0; i < items.length; i += BATCH) {
			const batch = items.slice(i, i + BATCH);
			const signed = await sign(workspaceId, batch.map((item) => ({ op: "copy" as const, path: item.to, from: item.from })));
			if (!signed.configured) return done;
			const byPath = new Map(signed.urls.map((u) => [u.path, u]));
			for (const item of batch) {
				const url = byPath.get(item.to);
				// A URL signed without its copy header (an API too old to sign one) would write an empty object: upload instead.
				if (!url?.headers?.["x-amz-copy-source"]) continue;
				try {
					const res = await fetchFn(url.url, { method: "PUT", headers: url.headers });
					// S3 can answer 200 with an error body for a copy: only a CopyObjectResult is a copy.
					const text = res.ok ? await res.text() : "";
					if (res.ok && !/<Error>/.test(text)) done.push(item.to);
					else log.warn("sync_copy_refused", { workspaceId, key: item.to, status: res.status });
				} catch (err) {
					log.warn("sync_copy_failed", { workspaceId, key: item.to, error: String(err) });
				}
			}
		}
		return done;
	};
}

/** `remove` for `SyncEngine`: deletes keys; a key already gone is fine. */
export function signedRemove(sign: Sign, fetchFn: typeof fetch = fetch): NonNullable<SyncDeps["remove"]> {
	return async (workspaceId, keys) => {
		for (let i = 0; i < keys.length; i += BATCH) {
			const batch = keys.slice(i, i + BATCH);
			const signed = await sign(workspaceId, batch.map((path) => ({ op: "delete" as const, path })));
			if (!signed.configured) return;
			for (const url of signed.urls) {
				const res = await fetchFn(url.url, { method: "DELETE" }).catch(() => null);
				if (!res || (!res.ok && res.status !== 404)) log.warn("sync_remove_refused", { workspaceId, key: url.path, status: res?.status ?? 0 });
			}
		}
	};
}
