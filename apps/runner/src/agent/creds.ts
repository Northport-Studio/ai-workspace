import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { log } from "../log.ts";

/**
 * Things agent CLIs keep next to their credentials that are not credentials:
 * transcripts, caches, logs. They stay out of the bundle, so it is small and
 * holds nothing about what was worked on.
 */
const NOT_CREDENTIALS = [
	"projects", "todos", "shell-snapshots", "statsig", "sessions", "logs", "log", "cache", "history.jsonl", "ide", "plugins", "telemetry", "debug", "file-history", "tmp",
	// Codex: its plugins and scratch (~100 MB), the app-server daemon it installs for its TUI (~200 MB), shell snapshots.
	".tmp", "packages", "app-server-daemon", "app-server-control", "shell_snapshots", "thread-writer-locks",
	// Grok: what it fills its home with on every start.
	"memtrace", "docs", "installed-plugins", "README.md", "agent_id", ".metadata_version", ".config-init.lock", "managed_config.lock",
];

const digest = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** What the API compares to decide whether a returned bundle still follows the one it holds. */
export const bundleDigest = (bundle: string) => digest(bundle);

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
	/** The digest of the bundle the API holds as far as this turn knows: the one it was handed, then each one it took back. */
	base = "";

	constructor(
		private readonly driver: BoxDriver,
		private readonly spec: BoxSpec,
		id: string,
		private readonly chown: (path: string) => void,
	) {
		const base = join(spec.runDir, "creds");
		this.hostDir = join(base, id);
		this.hostArchive = join(base, `${id}.tgz`);
		this.boxDir = posix.join(driver.runPath(spec), "creds", id);
		this.boxArchive = posix.join(driver.runPath(spec), "creds", `${id}.tgz`);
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
		this.base = bundleDigest(bundle);
	}

	/**
	 * A cheap sign that something in the directory changed: names, sizes and modification times, read with `lstat`
	 * (nothing is followed or opened). Used to notice a refresh while the CLI still runs; `collect` decides.
	 */
	stamp(): string {
		const parts: string[] = [];
		const walk = (dir: string, rel: string, depth: number) => {
			let names: string[];
			try {
				names = readdirSync(dir).sort();
			} catch {
				return;
			}
			for (const name of names) {
				if (depth === 0 && NOT_CREDENTIALS.includes(name)) continue;
				try {
					const st = lstatSync(join(dir, name));
					if (st.isDirectory()) {
						if (depth < 2) walk(join(dir, name), `${rel}${name}/`, depth + 1);
					} else parts.push(`${rel}${name}:${st.size}:${st.mtimeMs}`);
				} catch {
					// Gone while looking: the next look sees it.
				}
			}
		};
		walk(this.hostDir, "", 0);
		return parts.join("\n");
	}

	/** The API took `collected` back: later changes are measured against it. */
	accept(collected: { bundle: string; print: string | null }): void {
		this.originalPrint = collected.print;
		this.base = bundleDigest(collected.bundle);
	}

	/** Hashes of every file, by path: equal exactly when the contents are. */
	private async fingerprint(): Promise<string | null> {
		const res = await runInBox(this.driver, this.spec, ["sh", "-c", `cd "$1" && find . ${NOT_CREDENTIALS.map((n) => `-path './${n}' -prune -o`).join(" ")} -type f -exec sha256sum {} + | LC_ALL=C sort`, "sh", this.boxDir], { timeoutMs: 30_000 });
		return res.code === 0 ? digest(Buffer.from(res.stdout)) : null;
	}

	/** The directory packed up again. `changed` is false when it matches what was unpacked (or last accepted). */
	async collect(): Promise<{ bundle: string; changed: boolean; print: string | null } | null> {
		if (!existsSync(this.hostDir)) return null;
		const print = await this.fingerprint();
		const res = await runInBox(this.driver, this.spec, ["tar", "-czf", this.boxArchive, "-C", this.boxDir, ...NOT_CREDENTIALS.flatMap((n) => ["--exclude", `./${n}`]), "."], { timeoutMs: 30_000 });
		if (res.code !== 0 || !existsSync(this.hostArchive)) {
			log.warn("creds_collect_failed", { stderr: res.stderr.trim().slice(0, 200) });
			return null;
		}
		const data = readFileSync(this.hostArchive);
		rmSync(this.hostArchive, { force: true });
		return { bundle: data.toString("base64"), changed: print === null || print !== this.originalPrint, print };
	}

	/**
	 * Keeps the CLI's transcripts (`dirs`: Claude's `projects`, Codex's `sessions`) past this turn: each is a link to a
	 * folder of the chat's own in the box home, `~/.yard/agent-sessions/<chatId>/<provider>/`, so the next turn (or a
	 * terminal) can resume the session. Made inside the box as the workspace user: the host never follows a path in
	 * the home. `dispose` removes the links, not what they point to. Returns that folder as the box sees it.
	 */
	async linkSessions(chatId: string, provider: string, dirs: string[]): Promise<string | null> {
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(chatId) || !/^[a-z]{1,16}$/.test(provider) || !dirs.length) return null;
		const script = 'set -e; root="$HOME/.yard/agent-sessions/$1/$2"; into="$3"; shift 3; for n in "$@"; do mkdir -p "$root/$n" "$(dirname "$into/$n")"; rm -rf "${into:?}/$n"; ln -sfn "$root/$n" "$into/$n"; done; printf %s "$root"';
		const res = await runInBox(this.driver, this.spec, ["sh", "-c", script, "sh", chatId, provider, this.boxDir, ...dirs], { timeoutMs: 15_000 });
		if (res.code !== 0) {
			log.warn("creds_link_sessions_failed", { stderr: res.stderr.trim().slice(0, 200) });
			return null;
		}
		return res.stdout.trim() || null;
	}

	/** Removes every trace from the box's run directory. */
	dispose(): void {
		rmSync(this.hostDir, { recursive: true, force: true });
		rmSync(this.hostArchive, { force: true });
	}
}
