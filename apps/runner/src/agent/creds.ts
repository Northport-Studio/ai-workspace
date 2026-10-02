import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { log } from "../log.ts";

/**
 * Things agent CLIs keep next to their credentials that are not credentials:
 * transcripts, caches, logs. They stay out of the bundle, so it is small and
 * holds nothing about what was worked on.
 */
const NOT_CREDENTIALS = ["projects", "todos", "shell-snapshots", "statsig", "sessions", "logs", "log", "cache", "history.jsonl", "ide", "plugins", "telemetry", "debug", "file-history", "tmp"];

const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/**
 * An agent account's credential files, handed over by the API as a tar.gz.
 * They exist in the box's run directory only while a turn (or a login) runs.
 * Packing and unpacking happen *inside the box*, as the workspace user, so a
 * hostile archive cannot write anywhere on the host.
 */
export class TurnCredentials {
	private readonly hostDir: string;
	private readonly hostArchive: string;
	/** The directory as the box sees it. */
	readonly boxDir: string;
	private readonly boxArchive: string;
	private originalPrint: string | null = null;

	constructor(
		private readonly driver: BoxDriver,
		private readonly spec: BoxSpec,
		id: string,
		private readonly chown: (path: string) => void,
	) {
		const base = join(spec.runDir, "creds");
		this.hostDir = join(base, id);
		this.hostArchive = join(base, `${id}.tgz`);
		this.boxDir = join(driver.runPath(spec), "creds", id);
		this.boxArchive = join(driver.runPath(spec), "creds", `${id}.tgz`);
	}

	/** Creates the (empty) directory; with a bundle, unpacks it there. */
	async materialize(bundle?: string): Promise<void> {
		mkdirSync(this.hostDir, { recursive: true, mode: 0o700 });
		this.chown(join(this.spec.runDir, "creds"));
		if (!bundle) return;
		writeFileSync(this.hostArchive, Buffer.from(bundle, "base64"), { mode: 0o600 });
		this.chown(this.hostArchive);
		// `-o`: do not restore the owners recorded in the archive (GNU and BusyBox tar).
		const res = await runInBox(this.driver, this.spec, ["tar", "-xzf", this.boxArchive, "-C", this.boxDir, "-o"], { timeoutMs: 30_000 });
		rmSync(this.hostArchive, { force: true });
		if (res.code !== 0) throw new Error(`could not unpack agent credentials: ${res.stderr.trim().slice(0, 200)}`);
		this.originalPrint = await this.fingerprint();
	}

	/** Hashes of every file, by path: equal exactly when the contents are. */
	private async fingerprint(): Promise<string | null> {
		const res = await runInBox(this.driver, this.spec, ["sh", "-c", `cd "$1" && find . ${NOT_CREDENTIALS.map((n) => `-path './${n}' -prune -o`).join(" ")} -type f -exec sha256sum {} + | LC_ALL=C sort`, "sh", this.boxDir], { timeoutMs: 30_000 });
		return res.code === 0 ? digest(Buffer.from(res.stdout)) : null;
	}

	/** The directory packed up again. `changed` is false when it matches what was unpacked. */
	async collect(): Promise<{ bundle: string; changed: boolean } | null> {
		if (!existsSync(this.hostDir)) return null;
		const print = await this.fingerprint();
		const res = await runInBox(this.driver, this.spec, ["tar", "-czf", this.boxArchive, "-C", this.boxDir, ...NOT_CREDENTIALS.flatMap((n) => ["--exclude", `./${n}`]), "."], { timeoutMs: 30_000 });
		if (res.code !== 0 || !existsSync(this.hostArchive)) {
			log.warn("creds_collect_failed", { stderr: res.stderr.trim().slice(0, 200) });
			return null;
		}
		const data = readFileSync(this.hostArchive);
		rmSync(this.hostArchive, { force: true });
		return { bundle: data.toString("base64"), changed: print === null || print !== this.originalPrint };
	}

	/** Removes every trace from the box's run directory. */
	dispose(): void {
		rmSync(this.hostDir, { recursive: true, force: true });
		rmSync(this.hostArchive, { force: true });
	}
}
