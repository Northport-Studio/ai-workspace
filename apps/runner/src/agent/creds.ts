import { createHash } from "node:crypto";
import { chmodSync, existsSync, lchownSync, lstatSync, mkdirSync, readdirSync, rmdirSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { join, posix } from "node:path";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { safeMkdir, safeRead, safeWrite } from "../fs/safe.ts";
import { USER_HOME_DIR } from "../fs/layout.ts";
import { log } from "../log.ts";

/** Largest credential bundle read back from a box. */
const MAX_BUNDLE = 64 * 1024 * 1024;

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
 * They exist in a run directory only while a turn (or a login) runs: the
 * member's own (`<member>/run/creds/`, their uid, 0700) when the turn acts
 * for a person, so no other member's process can read them; otherwise the
 * box's. Packing and unpacking happen *inside the box*, as that uid, so a
 * hostile archive cannot write anywhere on the host. The host side reaches
 * the directory only through the path jail: its owner can plant links in it.
 */
export class TurnCredentials {
	/** The run directory the credentials live under, on the host. */
	private readonly root: string;
	private readonly rel: string;
	private readonly relArchive: string;
	private readonly hostDir: string;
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
		const member = spec.member;
		this.root = member ? join(member.dir, "run") : spec.runDir;
		const boxRoot = member ? posix.join(driver.memberDir(spec, member), "run") : driver.runPath(spec);
		this.rel = `creds/${id}`;
		this.relArchive = `creds/${id}.tgz`;
		this.hostDir = join(this.root, "creds", id);
		this.boxDir = posix.join(boxRoot, this.rel);
		this.boxArchive = posix.join(boxRoot, this.relArchive);
	}

	/** Gives a path under the run directory to the uid the CLI runs as: the member's, or the box user's. */
	private own(rel: string): void {
		const member = this.spec.member;
		if (!member) return this.chown(join(this.root, rel));
		if (process.getuid?.() !== 0) return;
		try {
			lchownSync(assertEntryUnderRoot(this.root, rel), member.uid, this.spec.gid);
		} catch (err) {
			log.warn("creds_chown_failed", { error: String(err) });
		}
	}

	/** Removes a path under the run directory, never through a link its owner planted. */
	private remove(rel: string): void {
		try {
			rmSync(assertEntryUnderRoot(this.root, rel), { recursive: true, force: true });
		} catch {
			// Gone, or no longer inside the run directory: nothing of ours to remove.
		}
	}

	/** Creates the (empty) directory; with a bundle, unpacks it there. */
	async materialize(bundle?: string): Promise<void> {
		safeMkdir(this.root, this.rel);
		for (const rel of ["creds", this.rel]) {
			chmodSync(assertEntryUnderRoot(this.root, rel), 0o700);
			this.own(rel);
		}
		if (!bundle) return;
		safeWrite(this.root, this.relArchive, Buffer.from(bundle, "base64"), 0o600);
		this.own(this.relArchive);
		// `-o`: do not restore the owners recorded in the archive (GNU and BusyBox tar).
		const res = await runInBox(this.driver, this.spec, ["tar", "-xzf", this.boxArchive, "-C", this.boxDir, "-o"], { timeoutMs: 30_000 });
		this.remove(this.relArchive);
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
		const data = res.code === 0 ? safeReadOrNull(this.root, this.relArchive) : null;
		this.remove(this.relArchive);
		if (!data) {
			log.warn("creds_collect_failed", { stderr: res.stderr.trim().slice(0, 200) });
			return null;
		}
		return { bundle: data.toString("base64"), changed: print === null || print !== this.originalPrint, print };
	}

	/**
	 * Keeps the CLI's transcripts (`dirs`: Claude's `projects`, Codex's `sessions`) past this turn: each is a link to a
	 * folder of the chat's own in the workspace user's box home, `~/.yard/agent-sessions/<chatId>/<provider>/`, so the next turn (or a
	 * terminal) can resume the session. Made inside the box as the turn's uid: the host never follows a path in
	 * the home. `dispose` removes the links, not what they point to. Returns that folder as the box sees it.
	 */
	async linkSessions(chatId: string, provider: string, dirs: string[]): Promise<string | null> {
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(chatId) || !/^[a-z]{1,16}$/.test(provider) || !dirs.length) return null;
		// In the workspace user's home, not the member's: whoever of the workspace carries the chat on resumes it.
		if (process.platform === "win32" && this.driver.name === "process") return this.junctionSessions(chatId, provider, dirs);
		const shared = this.driver.boxPath(this.spec, join(this.spec.home, USER_HOME_DIR));
		// A folder may be nested (Gemini's `.gemini/tmp`): its parent is made in the run directory first.
		const script = 'set -e; root="$4/.yard/agent-sessions/$1/$2"; into="$3"; shift 4; for n in "$@"; do mkdir -p "$root/$n" "$(dirname "$into/$n")"; rm -rf "${into:?}/$n"; ln -sfn "$root/$n" "$into/$n"; done; printf %s "$root"';
		const res = await runInBox(this.driver, this.spec, ["sh", "-c", script, "sh", chatId, provider, this.boxDir, shared, ...dirs], { timeoutMs: 15_000 });
		if (res.code !== 0) {
			log.warn("creds_link_sessions_failed", { stderr: res.stderr.trim().slice(0, 200) });
			return null;
		}
		return res.stdout.trim() || null;
	}

	/**
	 * Windows (direct mode): the same links, made by the runner as directory junctions, which need neither admin rights
	 * nor Developer Mode (Git Bash's `ln -s` needs one of them). The runner and the CLI run as the same account there.
	 * Only top-level folders are linked, as `dispose` unlinks junctions at the top only: a nested one (Gemini's) is not kept.
	 */
	private junctionSessions(chatId: string, provider: string, dirs: string[]): string | null {
		const root = join(this.spec.home, USER_HOME_DIR, ".yard", "agent-sessions", chatId, provider);
		try {
			for (const name of dirs) {
				if (!/^[A-Za-z0-9._-]{1,64}$/.test(name) || name === "." || name === "..") continue;
				mkdirSync(join(root, name), { recursive: true });
				const link = join(this.hostDir, name);
				unlinkJunction(link);
				rmSync(link, { recursive: true, force: true });
				symlinkSync(join(root, name), link, "junction");
			}
			return root;
		} catch (err) {
			log.warn("creds_link_sessions_failed", { error: String(err) });
			return null;
		}
	}

	/** Removes every trace from the run directory. */
	dispose(): void {
		// Junctions first, on their own: a recursive remove must never walk through one into the sessions it points to.
		if (process.platform === "win32") {
			try {
				for (const name of readdirSync(this.hostDir)) unlinkJunction(join(this.hostDir, name));
			} catch {
				// No directory: nothing linked.
			}
		}
		this.remove(this.rel);
		this.remove(this.relArchive);
	}
}

/** Removes `path` when it is a link or junction (never what it points to); anything else is left alone. */
function unlinkJunction(path: string): void {
	const found = lstatSync(path, { throwIfNoEntry: false });
	if (!found?.isSymbolicLink()) return;
	try {
		unlinkSync(path);
	} catch {
		rmdirSync(path);
	}
}

function safeReadOrNull(root: string, rel: string): Buffer | null {
	try {
		return safeRead(root, rel, MAX_BUNDLE);
	} catch {
		return null;
	}
}
