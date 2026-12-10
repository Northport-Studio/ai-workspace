import { chmodSync, existsSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { updateKind, type UpdateKind } from "@yard/shared";
import { verifyRelease } from "@yard/shared/release-signing";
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
	/** The release pipeline's signature (`@yard/shared/release-signing`), on signed builds. */
	signature?: string;
	url: string;
}

export interface AvailableUpdate {
	current: string;
	latest: string;
	kind: UpdateKind;
	file: ReleaseFile | null;
}

const platform = () => (process.platform === "win32" ? "windows" : process.platform);

/**
 * The newest build the API serves, when it is newer than this one. Null when up to date or when the API serves no
 * builds. With `force`, the newest build is answered whatever this one is (`yard update --force` installs it again).
 */
export async function checkForUpdate(apiUrl: string, options: { fetch?: typeof fetch; current?: string; timeoutMs?: number; force?: boolean } = {}): Promise<AvailableUpdate | null> {
	const current = options.current ?? RUNNER_VERSION;
	const res = await (options.fetch ?? fetch)(`${apiUrl.replace(/\/$/, "")}/v1/runner/releases`, { signal: AbortSignal.timeout(options.timeoutMs ?? 15_000) });
	if (!res.ok) throw new Error(`the API answered ${res.status}`);
	const body = (await res.json()) as { latest: { version: string; files: ReleaseFile[] } | null };
	const kind = updateKind(current, body.latest?.version);
	if (!body.latest || (!kind && !options.force)) return null;
	return { current, latest: body.latest.version, kind: kind ?? "patch", file: body.latest.files.find((f) => f.os === platform() && f.arch === process.arch) ?? null };
}

/**
 * The commands that update a checkout: `git pull` and `bun install` in its root. `yard update` cannot swap a checkout's
 * executable (it runs as `bun`), so these are what a person runs, or `yard update --pull` runs for them.
 */
export function checkoutUpdateCommands(root: string): string[] {
	return [`cd "${root}"`, "git pull --ff-only", "bun install"];
}

/** The checkout's commands on one line, for a notice: `cd "<root>" && git pull --ff-only && bun install`. */
export const checkoutUpdateLine = (root: string) => checkoutUpdateCommands(root).join(" && ");

/**
 * One line for a person: what is available and how to get it. An installed build is updated with `yard update`; a
 * checkout (`checkoutRoot` given) with git in its root, then a restart: `yard update` would only refuse there.
 */
export function updateNotice(update: AvailableUpdate, checkoutRoot: string | null = null): string {
	const what = update.kind === "major" ? "A new major version" : update.kind === "minor" ? "A new version" : "An update";
	const head = `${what} of yard is available: ${update.current} → ${update.latest}.`;
	if (checkoutRoot) return `${head} Yard here runs from a checkout; update it with: ${checkoutUpdateLine(checkoutRoot)} (or: yard update --pull), then restart Yard`;
	return `${head} Run: yard update`;
}

/**
 * What to tell a person whose shell does not find `yard`: the line that puts `binDir` (the folder of the
 * executable) on `PATH`, for their shell, and the profile file to keep it in. Null when the folder is on `PATH`
 * already, or when a folder on it holds a link to this executable. The wording is the install script's
 * (`apps/api/src/lib/install-scripts.ts`).
 */
export function pathNotice(binDir: string, options: { env?: Record<string, string | undefined>; platform?: NodeJS.Platform; exe?: string } = {}): string | null {
	const env = options.env ?? process.env;
	const os = options.platform ?? process.platform;
	const windows = os === "win32";
	const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
	const trim = (dir: string) => (dir.length > 1 ? dir.replace(/[\\/]+$/, "") : dir);
	const real = (path: string) => {
		try {
			return realpathSync(path);
		} catch {
			return null;
		}
	};
	const bin = trim(binDir);
	const dirs = (env.PATH ?? env.Path ?? "").split(windows ? ";" : ":").filter(Boolean).map(trim);
	if (dirs.some((dir) => same(dir, bin) || same(real(dir) ?? dir, real(bin) ?? bin))) return null;
	// `/usr/local/bin/yard` linked to `~/.yard/bin/yard`: the shell finds it, whatever folder the file is in.
	const exe = options.exe ? real(options.exe) : null;
	if (exe && dirs.some((dir) => real(join(dir, basename(options.exe!))) === exe)) return null;

	if (windows) return `${bin} is not on your Path. Add it for new terminals with:\n  [Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";${bin}", "User")\nTo use yard in this one, run:\n  $env:Path += ";${bin}"`;
	const shell = env.SHELL ?? "";
	if (shell.endsWith("/fish")) return `${bin} is not on your PATH. Add it with:\n  fish_add_path "${bin}"`;
	const line = `  export PATH="${bin}:$PATH"`;
	if (shell.endsWith("/zsh") || shell.endsWith("/bash")) {
		const profile = shell.endsWith("/zsh") ? "~/.zshrc" : os === "darwin" ? "~/.bash_profile" : "~/.bashrc";
		return `${bin} is not on your PATH. Add this line to ${profile}, and run it here to use yard in this terminal:\n${line}`;
	}
	return `${bin} is not on your PATH. Add it with (put the line in your shell's profile to keep it):\n${line}`;
}

/**
 * Another `yard` that the shell finds before this one (`command -v yard`): an older install in `/usr/local/bin`
 * from a root install, say, while this one is in `~/.yard/bin`. Its path, or null when the first `yard` on `PATH` is
 * this executable (also through a link), or there is none.
 */
export function shadowingYard(exe: string, options: { env?: Record<string, string | undefined>; platform?: NodeJS.Platform } = {}): string | null {
	const env = options.env ?? process.env;
	if ((options.platform ?? process.platform) === "win32") return null;
	const real = (path: string) => {
		try {
			return realpathSync(path);
		} catch {
			return null;
		}
	};
	const first = Bun.which("yard", { PATH: env.PATH ?? "" });
	if (!first) return null;
	const mine = real(exe) ?? exe;
	return (real(first) ?? first) === mine ? null : first;
}

/** One warning for a shadowing `yard`, with what removes it. `version` is what that one says about itself, when it does. */
export function shadowWarning(path: string, version: string | null): string {
	return `Another yard${version ? ` (${version})` : ""} at ${path} comes first on PATH. Remove it: rm ${path}`;
}

const sha256 = (data: Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");

/** The version a `yard version` printed: its first line, without a leading `yard ` or `v`. */
export function reportedVersion(stdout: string): string | null {
	const first = stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
	return first ? first.replace(/^yard\s+/i, "").replace(/^v(?=\d)/, "") : null;
}

/**
 * Why a downloaded build is not installed after it was run once (`<build> version`), or null when it answered with
 * the version it should be. Says what happened (the exit code or signal, what it printed) and the build's platform, so
 * a person or support can tell a CPU the build does not support from a build that crashes or prints something else.
 */
export function buildCheckFailure(check: { code: number; stdout: string; stderr: string }, expected: string, file: Pick<ReleaseFile, "os" | "arch">): string | null {
	const got = reportedVersion(check.stdout);
	if (check.code === 0 && got === expected) return null;
	const said = (text: string) => text.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" / ").slice(0, 300);
	const signal = check.code === 132 ? " (illegal instruction: this processor lacks an instruction the build needs)" : check.code === 137 ? " (killed by the system)" : check.code === 139 ? " (crashed)" : "";
	const why =
		check.code !== 0
			? `it exited with code ${check.code}${signal}${said(check.stderr) ? `: ${said(check.stderr)}` : said(check.stdout) ? `: ${said(check.stdout)}` : ""}`
			: `it says it is ${got ? `"${got.slice(0, 40)}"` : "nothing"}, not ${expected}`;
	return `the downloaded ${expected} build (${file.os}-${file.arch}) does not run on this machine: ${why}. Nothing was changed. To install it another way, run the install script again (Computers page in Yard, Add a computer)`;
}

/**
 * Downloads `update` and replaces `target` (the running executable) with
 * it. The old file is renamed aside first, which works while it is running
 * on every platform, and put back if anything fails.
 */
export async function installUpdate(
	update: AvailableUpdate,
	target: string,
	exec: HostExec,
	options: {
		fetch?: typeof fetch;
		/** Install only a build signed by one of these release keys (the desktop app's runners, which update without asking). */
		requireSignature?: readonly string[];
		/** Keep the build being replaced as `<target>.prev`, for the update guard to put back (`desktop-update.ts`). */
		keepPrevious?: boolean;
	} = {},
): Promise<void> {
	const file = update.file;
	if (!file) throw new Error(`there is no ${update.latest} build for ${platform()}-${process.arch}`);
	// Checked before downloading: an unsigned or wrongly signed build is never fetched, let alone run.
	if (options.requireSignature && !verifyRelease(file, options.requireSignature)) throw new Error(file.signature ? "the build's signature does not match Yard's release key; nothing was changed" : "the build is not signed; nothing was changed");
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

		// Stage next to the target so the final rename stays on one filesystem. On Windows it must end in `.exe` to be run
		// for its check below: Windows runs only files with an executable extension.
		const staged = join(dirname(target), `.yard-${update.latest}.new${process.platform === "win32" ? ".exe" : ""}`);
		const aside = `${target}.old`;
		await Bun.write(staged, Bun.file(fresh));
		chmodSync(staged, 0o755);
		const check = await exec([staged, "version"], { timeoutMs: 60_000 });
		const refused = buildCheckFailure(check, update.latest, file);
		if (refused) {
			rmSync(staged, { force: true });
			throw new Error(refused);
		}
		rmSync(aside, { force: true });
		renameSync(target, aside);
		try {
			renameSync(staged, target);
		} catch (err) {
			renameSync(aside, target);
			throw err;
		}
		if (options.keepPrevious) {
			// The build that worked, for the update guard; copied, since Windows keeps the running `.old` locked.
			const previous = `${target}.prev`;
			rmSync(previous, { force: true });
			await Bun.write(previous, Bun.file(aside));
			chmodSync(previous, 0o755);
		}
		// On Windows the running file cannot be deleted; it is removed by the next update instead.
		if (process.platform !== "win32") rmSync(aside, { force: true });
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}
