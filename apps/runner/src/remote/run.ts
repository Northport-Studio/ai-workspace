/**
 * Remote runs (docs/runner.md → Remote runs): a project of another workspace of this org runs a command here.
 *
 * On the target runner (`remote.run`): every run gets a fresh directory in the home of an account that belongs to no
 * workspace (`REMOTE_RUNS_WORKSPACE`), so its box sees no workspace's files. The packed worktrees arrive through signed
 * URLs and are unpacked inside the box, as the box's own user. The command runs there with `$YARD_OUT`; what it leaves
 * there is packed, again inside the box, and uploaded to the signed PUT the API handed over. The directory is removed
 * afterwards, inside the box too: the runner host never follows a path the box could have planted.
 *
 * On the workspace's runner (`container.remoteArtifacts`): the output is read in memory and only its regular files are
 * written into the project's `.yard/remote/<run>/`, through the path jail (`unpackArtifacts`).
 */
import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { writeFileAtomic } from "../persist.ts";
import type { RemoteRunParams, RemoteRunStatus } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec, ExecHandle } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { RpcError } from "../rpc.ts";
import { log } from "../log.ts";
import { safeMkdir, safeWrite } from "../fs/safe.ts";
import { cleanPath, readTar, type TarEntry } from "../hosting/preflight.ts";

/** The account remote runs run as: it belongs to no workspace, and its home holds nothing but run directories. */
export const REMOTE_RUNS_WORKSPACE = "ws_remoteruns";
/** Accounts the runner keeps for itself, never listed as workspaces. */
export const isInternalWorkspace = (workspaceId: string): boolean => workspaceId === "ws_agentlogin" || workspaceId === REMOTE_RUNS_WORKSPACE || workspaceId === REMOTE_SESSIONS_WORKSPACE;
/** The account remote agent sessions run as (`remote/session.ts`): apart from remote runs, so a run's command never sees a session's folder. */
export const REMOTE_SESSIONS_WORKSPACE = "ws_remotesessions";

/**
 * `git ls-tree -r -l -z` output as the permission prompt shows it: every blob counted and summed, the first `keep`
 * listed (submodules and symlinks count as files of size 0 or their own size, as git reports them).
 */
export function listTree(out: string, keep: number): { fileCount: number; fileBytes: number; files: { path: string; size: number }[] } {
	const files: { path: string; size: number }[] = [];
	let fileCount = 0;
	let fileBytes = 0;
	for (const entry of out.split("\0")) {
		const tab = entry.indexOf("\t");
		if (tab < 0) continue;
		const [, type, , sizeText] = entry.slice(0, tab).split(/\s+/);
		if (type !== "blob" && type !== "commit") continue;
		const size = Number(sizeText) || 0;
		fileCount++;
		fileBytes += size;
		if (files.length < keep) files.push({ path: entry.slice(tab + 1), size });
	}
	return { fileCount, fileBytes, files };
}

/** The run's first log line: who let it run here, and how. */
export function approvalLine(a: NonNullable<RemoteRunParams["approval"]>): string {
	const how = a.choice === "once" ? "for this run" : a.choice === "project" ? "always for this project" : "always on this computer";
	const who = a.by ?? "someone";
	return a.via === "standing" ? `allowed without asking: ${who} said ${how}` : `allowed by ${who} ${how}${a.via === "desktop" ? " (on this computer)" : ""}`;
}

/** One packed worktree may be this large. */
const MAX_SOURCE_BYTES = 512 * 1024 * 1024;
/** How often (and at most how many lines at once) output goes to the API. */
const FLUSH_MS = 400;
const FLUSH_LINES = 200;
/** How long output is still read once the command has exited. */
const READ_AFTER_EXIT_MS = 2000;
/** A line longer than this is cut. */
const MAX_LINE = 4000;
/** Runs at once on this runner, from every workspace of the org. */
export const MAX_REMOTE_RUNS = 4;

/** What the probe runs: says where it is, and takes a picture of the screen into `$YARD_OUT/probe.png`. */
export const PROBE_SCRIPT = [
	'echo "os: $(uname -s 2>/dev/null || echo unknown) $(uname -m 2>/dev/null)"',
	'if [ -z "$DISPLAY" ] && command -v yard-display >/dev/null 2>&1; then DISPLAY="$(yard-display)"; export DISPLAY; fi',
	'echo "display: ${DISPLAY:-none}"',
	'yard-shot screen -o "$YARD_OUT/probe.png" || exit 1',
	'[ -s "$YARD_OUT/probe.png" ] || { echo "the screenshot is empty" >&2; exit 1; }',
	'echo "screenshot: probe.png"',
].join("\n");

export interface RemoteRunDeps {
	driver: BoxDriver;
	/** Runner-owned state, outside every box mount: durable dispatch deduplication. */
	journalDir?: string;
	/** The box remote runs go in, started, with a GPU or KVM when the need asks; `release` lets it idle again. */
	box(options: { gpu: boolean; kvm: boolean }): Promise<{ spec: BoxSpec; release: () => void }>;
	/** Gives a path the runner wrote (as root) to the box's account. */
	chown(spec: BoxSpec, path: string): void;
	emit(name: "remote.log", payload: { runId: string; lines: { stream: "out" | "err" | "yard"; text: string }[] }): void;
	emit(name: "remote.status", payload: RemoteRunStatus): void;
	fetcher?: typeof fetch;
}

interface Running {
	handle: ExecHandle | null;
	cancelled: boolean;
	timedOut: boolean;
}

export class RemoteRunner {
	private readonly runs = new Map<string, Running>();

	constructor(private readonly deps: RemoteRunDeps) {}

	get active(): number {
		return this.runs.size;
	}

	/** Starts a run and answers at once; it ends with a `remote.status` event. */
	start(p: RemoteRunParams): { accepted: true } {
		if (this.runs.has(p.runId)) return { accepted: true };
		if (this.runs.size >= MAX_REMOTE_RUNS) throw new RpcError("runner_busy", `This computer already has ${MAX_REMOTE_RUNS} remote runs going; try again when one has ended.`);
		if (!p.probe && !p.command.trim()) throw new RpcError("invalid_params", "a command to run");
		let journal: string | null = null;
		if (this.deps.journalDir) {
			if (!/^rrn_[A-Za-z0-9_-]+$/.test(p.runId)) throw new RpcError("invalid_params", "a remote run id");
			mkdirSync(this.deps.journalDir, { recursive: true, mode: 0o700 });
			journal = join(this.deps.journalDir, `${p.runId}.json`);
			try {
				writeFileSync(journal, JSON.stringify({ started: true }), { flag: "wx", mode: 0o600 });
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
				const saved = JSON.parse(readFileSync(journal, "utf8")) as RemoteRunStatus & { started?: boolean };
				this.deps.emit("remote.status", saved.started ? { runId: p.runId, state: "error", exitCode: null, error: "This run was already dispatched before the runner restarted. It will not be executed twice; inspect its output and start a new run if needed.", outputBytes: null } : saved);
				return { accepted: true };
			}
		}
		const report = (status: RemoteRunStatus) => {
			if (journal) writeFileAtomic(journal, JSON.stringify(status));
			this.deps.emit("remote.status", status);
		};
		const state: Running = { handle: null, cancelled: false, timedOut: false };
		this.runs.set(p.runId, state);
		void this.run(p, state)
			.then(report)
			.catch((err) => report({ runId: p.runId, state: "error", exitCode: null, error: String(err instanceof Error ? err.message : err).slice(0, 2000), outputBytes: null }))
			.finally(() => this.runs.delete(p.runId));
		return { accepted: true };
	}

	cancel(runId: string): { ok: true } {
		const run = this.runs.get(runId);
		if (run) {
			run.cancelled = true;
			run.handle?.kill();
		}
		return { ok: true };
	}

	private async run(p: RemoteRunParams, state: Running): Promise<RemoteRunStatus> {
		const { driver } = this.deps;
		const say = (text: string) => this.deps.emit("remote.log", { runId: p.runId, lines: [{ stream: "yard", text }] });
		if (p.approval) say(approvalLine(p.approval));
		const { spec, release } = await this.deps.box({ gpu: !!p.need.gpu, kvm: !!p.need.kvm });
		const rel = join("runs", p.runId);
		const dir = safeMkdir(spec.home, rel);
		const boxDir = driver.boxPath(spec, dir);
		try {
			// Sources: fetched by the runner, written as one file each into the fresh directory, unpacked in the box.
			for (const source of p.sources) {
				const body = await this.download(source.url);
				safeWrite(spec.home, join(rel, `${source.repo}.tar.gz`), body, 0o640);
			}
			safeMkdir(spec.home, join(rel, "out"));
			this.deps.chown(spec, dir);
			if (p.sources.length) {
				const unpack = p.sources.map((s) => `mkdir -p "${s.repo}" && tar -xzf "${s.repo}.tar.gz" -C "${s.repo}" && rm -f "${s.repo}.tar.gz"`).join(" && ");
				const res = await runInBox(driver, spec, ["sh", "-c", unpack], { cwd: boxDir, timeoutMs: 10 * 60_000, maxBytes: 64 * 1024 });
				if (res.code !== 0) throw new RpcError("source_unpack_failed", `unpacking the source failed: ${res.stderr.trim().slice(0, 300)}`);
				say(`unpacked ${p.sources.map((s) => `${s.repo}@${s.sha.slice(0, 10)}`).join(", ")}`);
			}
			if (state.cancelled) return { runId: p.runId, state: "cancelled", exitCode: null, error: null, outputBytes: null };

			const handle = driver.exec(spec, ["bash", "-lc", p.probe ? PROBE_SCRIPT : p.command], { cwd: boxDir, env: { YARD_OUT: `${boxDir}/out`, YARD_REMOTE_RUN: p.runId } });
			state.handle = handle;
			const timer = setTimeout(() => {
				state.timedOut = true;
				handle.kill();
			}, p.timeoutMs);
			const lines = new LineBatcher((batch) => this.deps.emit("remote.log", { runId: p.runId, lines: batch }));
			const reading = Promise.all([lines.read(handle.stdout, "out"), lines.read(handle.stderr, "err")]).catch(() => {});
			const code = await handle.exited;
			clearTimeout(timer);
			// Something the command started in the background can hold its output open: a moment more, then on.
			await Promise.race([reading, Bun.sleep(READ_AFTER_EXIT_MS)]);
			lines.flush();
			state.handle = null;

			// Whatever ended it, the output is packed: a failing test's screenshots are what someone wants to see.
			let outputBytes: number | null = null;
			let outputError: string | null = null;
			try {
				outputBytes = await this.upload(spec, boxDir, p.outputUrl, p.maxOutputBytes);
				if (outputBytes) say(`output: ${Math.ceil(outputBytes / 1024)} KB packed`);
			} catch (err) {
				outputError = String(err instanceof Error ? err.message : err);
			}
			if (state.cancelled) return { runId: p.runId, state: "cancelled", exitCode: null, error: null, outputBytes };
			if (state.timedOut) return { runId: p.runId, state: "failed", exitCode: code, error: `Stopped after ${Math.round(p.timeoutMs / 60_000)} minutes, its time limit.${outputError ? ` ${outputError}` : ""}`, outputBytes };
			return { runId: p.runId, state: code === 0 && !outputError ? "passed" : "failed", exitCode: code, error: outputError, outputBytes };
		} finally {
			// Removed inside the box, as its own user: nothing of the workspace stays on this machine.
			await runInBox(driver, spec, ["rm", "-rf", "--", boxDir], { timeoutMs: 5 * 60_000 }).catch((err) => log.warn("remote_run_cleanup_failed", { runId: p.runId, error: String(err) }));
			release();
		}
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

	/** Packs `out/` in the box and PUTs it. Null when the command left nothing there. */
	private async upload(spec: BoxSpec, boxDir: string, outputUrl: string, maxBytes: number): Promise<number | null> {
		const handle = this.deps.driver.exec(spec, ["sh", "-c", 'cd out || exit 3; [ -n "$(ls -A)" ] || exit 4; tar -czf - .'], { cwd: boxDir });
		const chunks: Uint8Array[] = [];
		let size = 0;
		let tooLarge = false;
		const reader = handle.stdout.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > maxBytes) {
				tooLarge = true;
				handle.kill();
				break;
			}
			chunks.push(value);
		}
		const code = await handle.exited;
		if (tooLarge) throw new Error(`Its output ($YARD_OUT) is larger than ${Math.round(maxBytes / 1048576)} MB packed, so none of it was kept.`);
		if (code === 4) return null;
		if (code !== 0) throw new Error(`Packing its output failed (exit ${code}).`);
		const url = new URL(outputUrl);
		if (url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_params", "an output URL that is not http(s)");
		const res = await (this.deps.fetcher ?? fetch)(url, { method: "PUT", body: Buffer.concat(chunks), headers: { "content-type": "application/gzip" }, signal: AbortSignal.timeout(300_000) });
		if (!res.ok) throw new Error(`Uploading its output answered ${res.status}.`);
		return size;
	}
}

/** Output lines, sent in batches. */
class LineBatcher {
	private batch: { stream: "out" | "err"; text: string }[] = [];
	private timer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly send: (lines: { stream: "out" | "err"; text: string }[]) => void) {}

	async read(stream: ReadableStream<Uint8Array>, kind: "out" | "err"): Promise<void> {
		const decoder = new TextDecoder();
		let rest = "";
		for await (const chunk of stream) {
			rest += decoder.decode(chunk, { stream: true });
			const parts = rest.split(/\r?\n/);
			rest = parts.pop() ?? "";
			for (const line of parts) this.push(kind, line);
		}
		rest += decoder.decode();
		if (rest) this.push(kind, rest);
	}

	private push(stream: "out" | "err", text: string): void {
		this.batch.push({ stream, text: text.length > MAX_LINE ? `${text.slice(0, MAX_LINE - 1)}…` : text });
		if (this.batch.length >= FLUSH_LINES) this.flush();
		else this.timer ??= setTimeout(() => this.flush(), FLUSH_MS);
	}

	flush(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (!this.batch.length) return;
		const out = this.batch;
		this.batch = [];
		this.send(out);
	}
}

/** The most files one run's output may bring back. */
const MAX_ARTIFACTS = 2000;

/**
 * The files of a run's output worth writing into a project: regular files only, by clean relative paths, never under
 * an entry that is a symlink, and at most `maxBytes` in all. A path with `..` never reaches here (`readTar` drops it).
 */
export function artifactFiles(entries: TarEntry[], maxBytes: number): { path: string; data: Uint8Array }[] {
	const links = entries.filter((e) => e.type === "symlink").map((e) => e.path);
	const underLink = (path: string) => links.some((l) => path === l || path.startsWith(`${l}/`));
	const out: { path: string; data: Uint8Array }[] = [];
	let total = 0;
	for (const e of entries) {
		if (e.type !== "file") continue;
		const path = cleanPath(e.path);
		if (!path || underLink(path) || path.split("/").some((p) => p.startsWith(".yard-tmp-"))) continue;
		total += e.data.length;
		if (total > maxBytes) throw new RpcError("output_too_large", `the run's output is larger than ${Math.round(maxBytes / 1048576)} MB`);
		out.push({ path, data: e.data });
		if (out.length > MAX_ARTIFACTS) throw new RpcError("output_too_large", `the run's output has more than ${MAX_ARTIFACTS} files`);
	}
	return out;
}

/** The screenshot name a returned PNG gets: `remote-<run>-<path with dashes>.png`. */
export const screenshotName = (runId: string, path: string): string => `remote-${runId}-${path.replace(/\.png$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 80)}.png`;

/**
 * `container.remoteArtifacts`: the run's output, fetched and checked in memory first, then written under the project
 * root (`write` goes through the path jail). Nothing is written when anything about it is wrong.
 */
export async function unpackArtifacts(
	input: { runId: string; url: string; maxBytes: number },
	write: (relPath: string, data: Uint8Array) => void,
	fetcher: typeof fetch = fetch,
): Promise<{ files: { path: string; size: number }[]; screenshots: string[] }> {
	const url = new URL(input.url);
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_params", "an output URL that is not http(s)");
	const res = await fetcher(url, { signal: AbortSignal.timeout(300_000) });
	if (!res.ok) throw new RpcError("output_unavailable", `fetching the run's output answered ${res.status}`);
	const packed = new Uint8Array(await res.arrayBuffer());
	if (packed.length > input.maxBytes) throw new RpcError("output_too_large", `the run's output is larger than ${Math.round(input.maxBytes / 1048576)} MB`);
	const files = artifactFiles(readTar(packed), input.maxBytes * 4);
	const screenshots: string[] = [];
	for (const f of files) {
		write(join(".yard", "remote", input.runId, f.path), f.data);
		if (/\.png$/i.test(f.path)) {
			const shot = join(".yard", "screenshots", screenshotName(input.runId, f.path));
			write(shot, f.data);
			screenshots.push(shot);
		}
	}
	return { files: files.map((f) => ({ path: f.path, size: f.data.length })), screenshots };
}
