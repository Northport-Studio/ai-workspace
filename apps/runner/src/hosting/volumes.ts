/**
 * Moving an app's saves (A72): `app.volume.export` packs a Docker volume into a `tar.gz` and PUTs it to a signed URL,
 * `app.volume.import` fetches one and unpacks it into a volume. The archive is made and opened by a throwaway helper
 * container that mounts the volume and a scratch folder under the runner's data directory (which Docker can see), so
 * nothing from the archive runs: tar only writes files inside the volume.
 */
import { mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { RpcError } from "../rpc.ts";
import type { Docker } from "./docker.ts";

/** The helper's image: small, with tar and gzip. */
export const VOLUME_HELPER_IMAGE = "alpine:3.20";
/** A save larger than this is refused rather than filling the bucket. */
export const MAX_VOLUME_BYTES = 4 * 1024 ** 3;
const VOLUME = /^[a-z0-9_.-]{1,128}$/;
const TIMEOUT_MS = 30 * 60_000;

export interface VolumeMoverOptions {
	docker: Docker;
	/** The runner's data directory: the scratch folder goes in it. */
	dir: string;
	fetcher?: typeof fetch;
}

export class VolumeMover {
	private readonly scratch: string;
	private readonly fetcher: typeof fetch;

	constructor(private readonly o: VolumeMoverOptions) {
		this.scratch = join(o.dir, "hosting", "volume-moves");
		this.fetcher = o.fetcher ?? fetch;
	}

	private folder(): string {
		const dir = join(this.scratch, crypto.randomUUID());
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		return dir;
	}

	private check(volume: string): void {
		if (!VOLUME.test(volume)) throw new RpcError("invalid_volume", "not a volume name");
	}

	/** Packs the volume and PUTs it to `url`; answers its size. */
	async export(volume: string, url: string): Promise<{ ok: true; bytes: number }> {
		this.check(volume);
		const dir = this.folder();
		try {
			const r = await this.o.docker.run(["run", "--rm", "--network", "none", "-v", `${volume}:/v:ro`, "-v", `${dir}:/out`, VOLUME_HELPER_IMAGE, "tar", "czf", "/out/v.tgz", "-C", "/v", "."], { timeoutMs: TIMEOUT_MS });
			if (r.code !== 0) throw new RpcError("volume_export_failed", (r.stderr || r.stdout).trim().slice(0, 500) || `tar exited with ${r.code}`);
			const file = join(dir, "v.tgz");
			const bytes = statSync(file).size;
			if (bytes > MAX_VOLUME_BYTES) throw new RpcError("volume_too_large", `the saves are ${Math.round(bytes / 1024 ** 2)} MB, over the ${MAX_VOLUME_BYTES / 1024 ** 3} GB a move takes`);
			const res = await this.fetcher(url, { method: "PUT", body: Bun.file(file), headers: { "content-type": "application/gzip" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
			if (!res.ok) throw new RpcError("volume_upload_failed", `the bucket answered ${res.status}`);
			return { ok: true, bytes };
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	/** Fetches a `tar.gz` and unpacks it into the volume (made if missing; emptied first with `replace`). */
	async import(volume: string, url: string, replace: boolean): Promise<{ ok: true; bytes: number }> {
		this.check(volume);
		const dir = this.folder();
		try {
			const res = await this.fetcher(url, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
			if (!res.ok || !res.body) throw new RpcError("volume_download_failed", `the bucket answered ${res.status}`);
			const declared = Number(res.headers.get("content-length") ?? 0);
			if (declared > MAX_VOLUME_BYTES) throw new RpcError("volume_too_large", "the saves are too large to move");
			const file = join(dir, "v.tgz");
			const bytes = await Bun.write(file, res);
			if (bytes > MAX_VOLUME_BYTES) throw new RpcError("volume_too_large", "the saves are too large to move");
			await this.o.docker.run(["volume", "create", volume]);
			// `--no-same-owner` and no absolute paths: the archive can only add files under /v.
			const clear = replace ? "find /v -mindepth 1 -delete && " : "";
			const r = await this.o.docker.run(["run", "--rm", "--network", "none", "-v", `${volume}:/v`, "-v", `${dir}:/in:ro`, VOLUME_HELPER_IMAGE, "sh", "-c", `${clear}tar xzf /in/v.tgz -C /v --no-same-owner`], { timeoutMs: TIMEOUT_MS });
			if (r.code !== 0) throw new RpcError("volume_import_failed", (r.stderr || r.stdout).trim().slice(0, 500) || `tar exited with ${r.code}`);
			return { ok: true, bytes };
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}
}
