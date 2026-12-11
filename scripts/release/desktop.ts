/**
 * Yard for desktop, for one target: `bun run release build desktop --target <target>`. It wraps `tauri build`:
 *
 *   1. puts this release's `yard` for that platform (dist/runner/<version>, built when missing) where Tauri's sidecar
 *      wants it (apps/desktop/src-tauri/binaries/yard-<rust target>);
 *   2. makes the icons from the logo;
 *   3. on macOS with APPLE_CERTIFICATE set, prepares the signing certificate (./apple-certificate.ts) so Tauri signs
 *      and notarizes; without it the app is built unsigned;
 *   4. builds, with the updater's public key (TAURI_UPDATER_PUBKEY) and where it looks for updates
 *      (DESKTOP_DOWNLOAD_URL, default https://api.useyard.app/v1/desktop/latest) when they are set. The updater's
 *      files are signed with TAURI_SIGNING_PRIVATE_KEY (and _PASSWORD); without it none are made;
 *   5. copies what a release publishes into dist/desktop/<version>: the installer under the name the API links to,
 *      the updater's file with its `.sig`, and `desktop-<target>.json`, which `bun run release manifest` turns into
 *      the updater's latest.json.
 *
 * Targets: darwin-arm64, darwin-x64, windows-x64, linux-x64 (or their Rust names, e.g. aarch64-apple-darwin). A
 * Mac builds the macOS ones, Windows the Windows one, Linux the AppImage (with WebKitGTK's development packages).
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipEntry } from "../lib/archive.ts";
import { appleSigningEnv } from "./apple-certificate.ts";
import { capture, dist, ReleaseError, root, run } from "./common.ts";
import { RUNNER_TARGETS, runnerArchive } from "./runner.ts";
import { readVersion } from "./version.ts";

export interface DesktopTarget {
	/** Our name, as the runner's archives use it. */
	yard: string;
	rust: string;
	/** The installer's published name (DESKTOP_INSTALLERS in apps/api/src/lib/desktop-releases.ts). */
	out: string;
	/** The file the app's updater downloads (on Windows and Linux the installer itself). */
	update: string;
	/** Its key in the updater's latest.json. */
	platform: string;
}

export const DESKTOP_TARGETS: DesktopTarget[] = [
	{ yard: "darwin-arm64", rust: "aarch64-apple-darwin", out: "Yard-macos-arm64.dmg", update: "Yard-macos-arm64.app.tar.gz", platform: "darwin-aarch64" },
	{ yard: "darwin-x64", rust: "x86_64-apple-darwin", out: "Yard-macos-x64.dmg", update: "Yard-macos-x64.app.tar.gz", platform: "darwin-x86_64" },
	{ yard: "windows-x64", rust: "x86_64-pc-windows-msvc", out: "Yard-windows-x64.exe", update: "Yard-windows-x64.exe", platform: "windows-x86_64" },
	{ yard: "linux-x64", rust: "x86_64-unknown-linux-gnu", out: "Yard-linux-x64.AppImage", update: "Yard-linux-x64.AppImage", platform: "linux-x86_64" },
];

/** What `build desktop` leaves for `manifest`: dist/desktop/<version>/desktop-<target>.json. */
export interface DesktopBuild {
	version: string;
	platform: string;
	update: string;
	sha: string;
}

export const desktopDir = (version = readVersion()) => dist("desktop", version);
const DEFAULT_DOWNLOAD_URL = "https://api.useyard.app/v1/desktop/latest";

export function findDesktopTarget(name: string | undefined): DesktopTarget {
	const t = DESKTOP_TARGETS.find((d) => d.yard === name || d.rust === name);
	if (!t) throw new ReleaseError(`--target is one of ${DESKTOP_TARGETS.map((d) => d.yard).join(", ")}`);
	return t;
}

/** The `yard` executable out of this release's archive, as the Tauri sidecar for `t`. */
function placeSidecar(t: DesktopTarget): void {
	const runner = RUNNER_TARGETS.find((r) => `${r.os}-${r.arch}` === t.yard)!;
	const archive = runnerArchive(runner);
	const dir = join(root, "apps/desktop/src-tauri/binaries");
	mkdirSync(dir, { recursive: true });
	if (runner.os === "windows") {
		// Read in-process: Git Bash's GNU tar cannot read the .zip, and Windows PowerShell's Expand-Archive fails
		// (without failing the command) when PowerShell 7's module path leaks into it, as on GitHub's runners.
		const exe = unzipEntry(readFileSync(archive), "yard.exe");
		if (!exe) throw new ReleaseError(`${archive} has no yard.exe`);
		writeFileSync(join(dir, `yard-${t.rust}.exe`), exe);
		return;
	}
	const unpack = mkdtempSync(join(tmpdir(), "yard-sidecar-"));
	try {
		// Options go before the file, since macOS's bsdtar reads anything after it as a member name.
		run(["tar", "-xzf", archive, "-C", unpack]);
		copyFileSync(join(unpack, "yard"), join(dir, `yard-${t.rust}`));
	} finally {
		rmSync(unpack, { recursive: true, force: true });
	}
}

const firstFile = (dir: string, suffix: string) => (existsSync(dir) ? readdirSync(dir).find((n) => n.endsWith(suffix)) : undefined);

export function buildDesktop(t: DesktopTarget): string {
	const version = readVersion();
	placeSidecar(t);
	run(["bunx", "@tauri-apps/cli@2", "icon", "apps/web/static/icon-512.png", "--output", "apps/desktop/src-tauri/icons"]);

	const env: Record<string, string> = {};
	if (t.yard.startsWith("darwin")) {
		if (process.platform !== "darwin") throw new ReleaseError(`${t.yard} builds on a Mac`);
		Object.assign(env, appleSigningEnv());
	}
	const updaterSigned = !!process.env.TAURI_SIGNING_PRIVATE_KEY?.trim();
	if (!updaterSigned) console.warn("warning: TAURI_SIGNING_PRIVATE_KEY is not set: no updater files are made, so installed apps will not update to this build");
	const pubkey = process.env.TAURI_UPDATER_PUBKEY?.trim();
	const endpoint = `${(process.env.DESKTOP_DOWNLOAD_URL?.trim() || DEFAULT_DOWNLOAD_URL).replace(/\/$/, "")}/latest.json`;
	const config = {
		...(updaterSigned ? {} : { bundle: { createUpdaterArtifacts: false } }),
		...(pubkey ? { plugins: { updater: { pubkey, endpoints: [endpoint] } } } : {}),
	};
	run(["bunx", "@tauri-apps/cli@2", "build", "--target", t.rust, ...(Object.keys(config).length ? ["--config", JSON.stringify(config)] : [])], {
		cwd: join(root, "apps/desktop"),
		// Without a usable certificate, no APPLE_* reaches Tauri: it would try to sign and fail.
		env: t.yard.startsWith("darwin") ? { APPLE_CERTIFICATE: undefined, APPLE_CERTIFICATE_PASSWORD: undefined, APPLE_SIGNING_IDENTITY: undefined, ...env } : env,
	});

	const bundle = join(root, "apps/desktop/src-tauri/target", t.rust, "release/bundle");
	const pick = (sub: string, suffix: string) => {
		const name = firstFile(join(bundle, sub), suffix);
		if (!name) throw new ReleaseError(`no ${suffix} under ${join(bundle, sub)}`);
		return join(bundle, sub, name);
	};
	const installer = t.out.endsWith(".dmg") ? pick("dmg", ".dmg") : t.out.endsWith(".exe") ? pick("nsis", "-setup.exe") : pick("appimage", ".AppImage");
	const out = desktopDir(version);
	mkdirSync(out, { recursive: true });
	copyFileSync(installer, join(out, t.out));
	if (updaterSigned) {
		const update = t.out.endsWith(".dmg") ? pick("macos", ".app.tar.gz") : installer;
		if (!existsSync(`${update}.sig`)) throw new ReleaseError(`no updater signature next to ${update}`);
		if (update !== installer) copyFileSync(update, join(out, t.update));
		copyFileSync(`${update}.sig`, join(out, `${t.update}.sig`));
		const sha = process.env.GITHUB_SHA ?? capture(["git", "rev-parse", "HEAD"]).stdout.trim();
		writeFileSync(join(out, `desktop-${t.yard}.json`), `${JSON.stringify({ version, platform: t.platform, update: t.update, sha } satisfies DesktopBuild)}\n`);
	}
	console.log(`${t.out} in ${out}`);
	return out;
}
