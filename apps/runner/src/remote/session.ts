/**
 * Remote agent sessions (plan 20, docs/runner.md → Remote runs): an agent of a workspace that lives on another
 * computer works here, in a folder of its own.
 *
 * The session runs in the box of an account that belongs to no workspace (`REMOTE_SESSIONS_WORKSPACE`), like a remote
 * run (but not the remote runs' account, so their commands never see a session's folder), so it sees no workspace's
 * files. Its folder is `sessions/<id>` in that account's home: made by the runner on the
 * session's first turn, through the path jail; the packed worktrees arrive by signed URL and are unpacked inside the
 * box, as the box's user, each into a git repository of its own (the project's state as its first commit), never a
 * checkout another session shares. Later turns of the same session work in the same folder.
 *
 * The folder stays after the session, for review. It goes like the runner's other kept directories do: once nothing
 * has used it for `keepDays` (the runner's archive retention), removed inside the box, so the runner host never
 * follows a path the box could have planted.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import type { RemoteSessionParams } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { safeList, safeMkdir, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";

/** Where sessions keep their folders, in the remote account's home. */
export const SESSIONS_DIR = "sessions";
/** A session id is its folder's name: nothing that could climb out of `sessions/`. */
const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Repository slugs as the link protocol allows them (`RepoName`): safe to put in a shell command unquoted-free. */
const REPO = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const SHA = /^[0-9a-f]{40,64}$/;
/** One packed worktree may be this large (as for a remote run). */
const MAX_SOURCE_BYTES = 512 * 1024 * 1024;

export interface RemoteSessionDeps {
	driver: BoxDriver;
	/** The remote account's box, started (with a GPU or KVM when asked); `release` lets it idle again. */
	box(options: { gpu: boolean; kvm: boolean }): Promise<{ spec: BoxSpec; release: () => void }>;
	/** Gives a path the runner wrote (as root) to the box's account. */
	chown(spec: BoxSpec, path: string): void;
	/** The account's home when it exists on this runner (null: no session ever ran here, nothing to sweep). */
	home(): string | null;
	/** How long a folder no session used is kept, in days; 0 or less keeps them. */
	keepDays: number;
	fetcher?: typeof fetch;
}

/** A session's folder, ready for its turn. `path` is how the box sees it; `dir` the host path the turn's cwd takes. */
export interface PreparedSession {
	spec: BoxSpec;
	dir: string;
	path: string;
	repos: string[];
	created: boolean;
	release(): void;
}

/** A session's folder as `RemoteSessions.list` sees it. */
export interface RemoteSessionFolder {
	id: string;
	repos: string[];
	/** When a turn last used it (the folder's time; `prepare` touches it). */
	usedAt: string;
	/** A turn runs in it now. */
	running: boolean;
}

/** `sessions/<id>`, or `invalid_params` for an id that is not one. */
export function sessionRel(id: string): string {
	if (!SESSION_ID.test(id)) throw new RpcError("invalid_params", "a session id");
	return join(SESSIONS_DIR, id);
}

/**
 * What the agent is told on this computer: the project's layout its prompt describes is on the project's own computer,
 * not here; here it has this folder.
 */
export function remoteSessionNote(path: string, repos: string[]): string {
	const list = repos.length ? `It holds ${repos.map((r) => `\`${r}/\``).join(", ")}, each a git repository of its own on the branch \`yard-session\`, whose first commit is the project's state.` : "It holds no repositories: the project had none to bring.";
	return `# This session's folder\n\nThis turn runs on another computer, not in the project's container: the project's files, spec and canvas described above are not here. Your working directory is this session's own folder, \`${path}\`. ${list} Stay inside it. It is kept after the session for review, and nothing in it reaches the project by itself.`;
}

export class RemoteSessions {
	/** Sessions with a turn running now: never swept. */
	private readonly busy = new Map<string, number>();

	constructor(private readonly deps: RemoteSessionDeps) {}

	/**
	 * The session's folder for a turn: made, filled and turned into git repositories on its first turn; touched on every
	 * turn, so a session still in use is never swept. Throws (and leaves no half-made folder) when the sources cannot
	 * be fetched or unpacked.
	 */
	async prepare(session: RemoteSessionParams): Promise<PreparedSession> {
		const { driver } = this.deps;
		const rel = sessionRel(session.id);
		for (const s of session.sources) if (!REPO.test(s.repo) || !SHA.test(s.sha)) throw new RpcError("invalid_params", "a source of the session");
		const { spec, release } = await this.deps.box({ gpu: !!session.gpu, kvm: !!session.kvm });
		this.busy.set(session.id, (this.busy.get(session.id) ?? 0) + 1);
		let done = false;
		const free = () => {
			if (done) return;
			done = true;
			const left = (this.busy.get(session.id) ?? 1) - 1;
			if (left > 0) this.busy.set(session.id, left);
			else this.busy.delete(session.id);
			release();
		};
		try {
			safeMkdir(spec.home, SESSIONS_DIR);
			const created = !safeList(spec.home, SESSIONS_DIR).includes(session.id);
			const dir = safeMkdir(spec.home, rel);
			const path = driver.boxPath(spec, dir);
			if (created) {
				try {
					await this.fill(spec, rel, dir, path, session.sources);
				} catch (err) {
					// A folder without its sources would be taken for a made one on the next turn: it goes again.
					await runInBox(driver, spec, ["rm", "-rf", "--", path], { timeoutMs: 5 * 60_000 }).catch(() => {});
					throw err;
				}
			} else this.deps.chown(spec, dir);
			// Its age is when a turn last used it (`sweep`).
			await runInBox(driver, spec, ["touch", "-c", "--", path], { timeoutMs: 15_000 }).catch(() => {});
			const repos = created ? session.sources.map((s) => s.repo) : safeList(spec.home, rel).filter((name) => REPO.test(name)).sort();
			log.info("remote_session_ready", { session: session.id, created, repos: repos.length });
			return { spec, dir, path, repos, created, release: free };
		} catch (err) {
			free();
			throw err;
		}
	}

	/** Downloads each source into the new folder, then unpacks it in the box into a git repository of its own. */
	private async fill(spec: BoxSpec, rel: string, dir: string, path: string, sources: RemoteSessionParams["sources"]): Promise<void> {
		for (const source of sources) safeWrite(spec.home, join(rel, `${source.repo}.tar.gz`), await this.download(source.url), 0o640);
		this.deps.chown(spec, dir);
		if (!sources.length) return;
		const steps = sources.map((s) =>
			[
				`mkdir "${s.repo}"`,
				`tar -xzf "${s.repo}.tar.gz" -C "${s.repo}"`,
				`rm -f "${s.repo}.tar.gz"`,
				// Its own repository: the session's changes are a diff against the project's state, in this folder only.
				`(cd "${s.repo}" && git init -q && git symbolic-ref HEAD refs/heads/yard-session && git add -A && git -c user.name=Yard -c user.email=yard@localhost -c commit.gpgsign=false commit -q --allow-empty -m "Project state ${s.sha.slice(0, 12)}")`,
			].join(" && "),
		);
		const res = await runInBox(this.deps.driver, spec, ["sh", "-c", steps.join(" && ")], { cwd: path, timeoutMs: 10 * 60_000, maxBytes: 64 * 1024 });
		if (res.code !== 0) throw new RpcError("source_unpack_failed", `unpacking the source failed: ${res.stderr.trim().slice(0, 300)}`);
	}

	private async download(raw: string): Promise<Uint8Array> {
		const url = new URL(raw);
		if (url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_params", "a source URL that is not http(s)");
		const res = await (this.deps.fetcher ?? fetch)(url, { redirect: "follow", signal: AbortSignal.timeout(300_000) });
		if (!res.ok) throw new RpcError("source_unavailable", `fetching the source answered ${res.status}`);
		if (Number(res.headers.get("content-length") ?? 0) > MAX_SOURCE_BYTES) throw new RpcError("source_too_large", "the packed source is larger than 512 MB");
		const body = new Uint8Array(await res.arrayBuffer());
		if (body.length > MAX_SOURCE_BYTES) throw new RpcError("source_too_large", "the packed source is larger than 512 MB");
		return body;
	}

	/**
	 * The session folders on this computer, newest first, for the desktop app: each one's id, its repositories and when
	 * a turn last used it. Read from the host without starting the box; nothing in them is opened.
	 */
	list(): RemoteSessionFolder[] {
		const home = this.deps.home();
		if (!home) return [];
		const out: RemoteSessionFolder[] = [];
		for (const id of safeList(home, SESSIONS_DIR)) {
			if (!SESSION_ID.test(id)) continue;
			try {
				// The entry itself, never what it may point to.
				const st = lstatSync(assertEntryUnderRoot(home, join(SESSIONS_DIR, id)));
				if (!st.isDirectory()) continue;
				const repos = safeList(home, join(SESSIONS_DIR, id)).filter((name) => REPO.test(name)).sort();
				out.push({ id, repos, usedAt: new Date(st.mtimeMs).toISOString(), running: this.busy.has(id) });
			} catch {
				// Gone meanwhile, or not a path inside: left out.
			}
		}
		return out.sort((a, b) => b.usedAt.localeCompare(a.usedAt));
	}

	/**
	 * Removes the folders no turn used for `keepDays`, inside the box as its own user. A session with a turn running is
	 * left alone. Answers the ids removed.
	 */
	async sweep(now = Date.now()): Promise<string[]> {
		const home = this.deps.home();
		if (this.deps.keepDays <= 0 || !home) return [];
		const old = new Map<string, number>();
		for (const id of safeList(home, SESSIONS_DIR)) {
			if (!SESSION_ID.test(id) || this.busy.has(id)) continue;
			try {
				// The entry itself, never what it may point to.
				const age = now - lstatSync(assertEntryUnderRoot(home, join(SESSIONS_DIR, id))).mtimeMs;
				if (age >= this.deps.keepDays * 86_400_000) old.set(id, age);
			} catch {
				// Gone meanwhile, or not a path inside: nothing to do.
			}
		}
		// The box starts only when there is something to remove.
		if (!old.size) return [];
		const { spec, release } = await this.deps.box({ gpu: false, kvm: false });
		const removed: string[] = [];
		try {
			for (const [id, age] of old) {
				if (this.busy.has(id)) continue;
				const path = `${this.deps.driver.boxPath(spec, join(spec.home, SESSIONS_DIR))}/${id}`;
				const res = await runInBox(this.deps.driver, spec, ["rm", "-rf", "--", path], { timeoutMs: 5 * 60_000 }).catch((err) => ({ code: 1, stderr: String(err) }));
				if (res.code !== 0) {
					log.warn("remote_session_sweep_failed", { session: id, error: String(res.stderr).slice(0, 200) });
					continue;
				}
				removed.push(id);
				log.info("remote_session_swept", { session: id, ageDays: Math.round((age / 86_400_000) * 10) / 10 });
			}
		} finally {
			release();
		}
		return removed;
	}
}
