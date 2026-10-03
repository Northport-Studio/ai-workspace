import { chmodSync, existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { updateKind, type UpdateKind } from "@yard/shared";
import type { HostExec } from "./exec.ts";
import { RUNNER_VERSION } from "./version.ts";

/**
 * Self-update. The runner asks the API it is enrolled with for the newest
 * build (`GET /v1/runner/releases`), downloads the archive for this
 * platform, checks its SHA-256 against the manifest and swaps the
 * executable in place. The service manager (or the person) then starts the
 * new one.
 */
export interface ReleaseFile {
	name: string;
	os: string;
	arch: string;
	size: number;
	sha256: string;
	url: string;
}

export interface AvailableUpdate {
	current: string;
	latest: string;
	kind: UpdateKind;
	file: ReleaseFile | null;
}

const platform = () => (process.platform === "win32" ? "windows" : process.platform);

/** The newest build the API serves, when it is newer than this one. Null when up to date or when the API serves no builds. */
export async function checkForUpdate(apiUrl: string, options: { fetch?: typeof fetch; current?: string; timeoutMs?: number } = {}): Promise<AvailableUpdate | null> {
	const current = options.current ?? RUNNER_VERSION;
	const res = await (options.fetch ?? fetch)(`${apiUrl.replace(/\/$/, "")}/v1/runner/releases`, { signal: AbortSignal.timeout(options.timeoutMs ?? 15_000) });
	if (!res.ok) throw new Error(`the API answered ${res.status}`);
	const body = (await res.json()) as { latest: { version: string; files: ReleaseFile[] } | null };
	const kind = updateKind(current, body.latest?.version);
	if (!body.latest || !kind) return null;
	return { current, latest: body.latest.version, kind, file: body.latest.files.find((f) => f.os === platform() && f.arch === process.arch) ?? null };
}

/** One line for a person: what is available and how to get it. */
export function updateNotice(update: AvailableUpdate): string {
	const what = update.kind === "major" ? "A new major version" : update.kind === "minor" ? "A new version" : "An update";
	return `${what} of yard is available: ${update.current} → ${update.latest}. Run: yard update`;
}

const sha256 = (data: Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");

/**
 * Downloads `update` and replaces `target` (the running executable) with
 * it. The old file is renamed aside first, which works while it is running
 * on every platform, and put back if anything fails.
 */
export async function installUpdate(update: AvailableUpdate, target: string, exec: HostExec, options: { fetch?: typeof fetch } = {}): Promise<void> {
	const file = update.file;
	if (!file) throw new Error(`there is no ${update.latest} build for ${platform()}-${process.arch}`);
	const res = await (options.fetch ?? fetch)(file.url);
	if (!res.ok) throw new Error(`download failed with ${res.status}`);
	const archive = new Uint8Array(await res.arrayBuffer());
	if (sha256(archive) !== file.sha256) throw new Error("the download does not match its checksum; nothing was changed");

	const work = mkdtempSync(join(tmpdir(), "yard-update-"));
	try {
		const archivePath = join(work, file.name);
		writeFileSync(archivePath, archive);
		// bsdtar (macOS, Windows 10+) and GNU tar both unpack these; bsdtar reads zip as well.
		const unpack = await exec(["tar", "-xf", archivePath, "-C", work]);
		if (unpack.code !== 0) throw new Error(`could not unpack the download: ${unpack.stderr.trim()}`);
		// Builds since the rename carry `yard`; older ones `yard-runner`.
		const exe = (name: string) => join(work, process.platform === "win32" ? `${name}.exe` : name);
		const fresh = [exe("yard"), exe("yard-runner")].find((path) => existsSync(path));
		if (!fresh) throw new Error("the download does not contain the yard executable");

		// Stage next to the target so the final rename stays on one filesystem.
		const staged = join(dirname(target), `.yard-${update.latest}.new`);
		const aside = `${target}.old`;
		await Bun.write(staged, Bun.file(fresh));
		chmodSync(staged, 0o755);
		const check = await exec([staged, "version"]);
		if (check.code !== 0 || check.stdout.trim() !== update.latest) {
			rmSync(staged, { force: true });
			throw new Error("the downloaded build does not run on this machine; nothing was changed");
		}
		rmSync(aside, { force: true });
		renameSync(target, aside);
		try {
			renameSync(staged, target);
		} catch (err) {
			renameSync(aside, target);
			throw err;
		}
		// On Windows the running file cannot be deleted; it is removed by the next update instead.
		if (process.platform !== "win32") rmSync(aside, { force: true });
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}
