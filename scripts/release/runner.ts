/**
 * Compiles the runner into one self-contained executable per platform and packs each into an archive the API
 * serves for download (docs/runner.md).
 *
 *   bun run release build runner                          every target
 *   bun run release build runner --host                   this machine only (quick check)
 *   bun run release build runner --targets darwin-arm64,linux-x64
 *   bun run release build runner --sign                   sign with YARD_RELEASE_SIGNING_KEY (required then)
 *   bun run release build runner --out dist/runner
 *
 * Output: <out>/<version>/yard-<os>-<arch>.{tar.gz,zip} (the `yard` executable, a `yard-runner` link to it, a
 * README), a .sha256 next to each, and manifest.json describing every archive in the folder. The box build context
 * (docker/box) is embedded in the executable, and so are the web app (dist/web, built first when missing) and the
 * database migrations `yard server` serves (docs/self-hosting.md), so nothing else is needed on the machine that
 * runs it.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { signRelease } from "../../packages/shared/src/release-signing.ts";
import { tarGz, zip } from "../lib/archive.ts";
import { type Args, dist, readJson, ReleaseError, root, sha256, signingKey } from "./common.ts";
import { readVersion } from "./version.ts";
import { ensureWeb } from "./web.ts";

export interface RunnerTarget {
	os: "linux" | "darwin" | "windows";
	arch: "x64" | "arm64";
	bun: string;
}
export const RUNNER_TARGETS: RunnerTarget[] = [
	{ os: "linux", arch: "x64", bun: "bun-linux-x64" },
	{ os: "linux", arch: "arm64", bun: "bun-linux-arm64" },
	{ os: "darwin", arch: "x64", bun: "bun-darwin-x64" },
	{ os: "darwin", arch: "arm64", bun: "bun-darwin-arm64" },
	{ os: "windows", arch: "x64", bun: "bun-windows-x64" },
];
export const targetName = (t: RunnerTarget) => `${t.os}-${t.arch}`;
export const archiveName = (t: Pick<RunnerTarget, "os" | "arch">) => `yard-${t.os}-${t.arch}.${t.os === "windows" ? "zip" : "tar.gz"}`;
/** The archives of one version: dist/runner/<version>. */
export const runnerDir = (version = readVersion(), out = dist("runner")) => join(out, version);

export interface ManifestFile {
	name: string;
	os: string;
	arch: string;
	size: number;
	sha256: string;
	signature?: string;
}
export interface RunnerManifest {
	version: string;
	builtAt: string;
	files: ManifestFile[];
}

const ARCHIVE = /^yard-(linux|darwin|windows)-(x64|arm64)\.(tar\.gz|zip)$/;

/**
 * manifest.json for every archive in `dir`, with a `.sha256` next to each. Signed with YARD_RELEASE_SIGNING_KEY when
 * `sign` (it must be set then); otherwise a signature the old manifest has for the same checksum is kept.
 */
export function writeRunnerManifest(dir: string, version: string, options: { sign: boolean; builtAt?: string }): RunnerManifest {
	const key = signingKey();
	if (options.sign && !key) throw new ReleaseError("--sign needs YARD_RELEASE_SIGNING_KEY (an Ed25519 PKCS#8 key, base64 DER)");
	const old = readJson<RunnerManifest>(join(dir, "manifest.json"));
	const files: ManifestFile[] = [];
	const order = (n: string) => RUNNER_TARGETS.findIndex((t) => archiveName(t) === n);
	for (const name of readdirSync(dir).filter((n) => ARCHIVE.test(n)).sort((a, b) => order(a) - order(b))) {
		const [, os, arch] = name.match(ARCHIVE)!;
		const data = new Uint8Array(readFileSync(join(dir, name)));
		const digest = sha256(data);
		writeFileSync(join(dir, `${name}.sha256`), `${digest}  ${name}\n`);
		const kept = old?.files.find((f) => f.name === name && f.sha256 === digest)?.signature;
		const signature = options.sign ? signRelease(key!, name, digest) : kept;
		files.push({ name, os: os!, arch: arch!, size: data.length, sha256: digest, ...(signature ? { signature } : {}) });
	}
	if (!files.length) throw new ReleaseError(`no runner archives in ${dir}`);
	const manifest = { version, builtAt: options.builtAt ?? old?.builtAt ?? new Date().toISOString(), files };
	writeFileSync(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
	return manifest;
}

const readme = (version: string, t: RunnerTarget) => `Yard ${version} (${t.os}-${t.arch})

yard is Yard's command line: yard commands act as you, and a runner hosts
Yard workspaces on this machine (files, containers, terminals and agents).
A runner needs Docker (Docker Desktop on macOS and Windows, Docker Engine on
Linux) and connects out to Yard; no inbound port is needed.

Connect this machine:

  ${t.os === "windows" ? "yard.exe" : "./yard"} connect

It shows a code and a link: confirm them in the browser where you use Yard,
and choose what this machine may do (use Yard from this terminal, and, if you
want, run workspaces). A self-hosted Yard: add --server yard.example.com.
If it runs workspaces, it checks Docker, builds the box image the first time
(a few minutes), and keeps the runner running${t.os === "windows" ? "" : " as a service (launchd on macOS, systemd on Linux)"}.

  yard status                 which Yard, who you are, and the runner's state
  yard runner doctor          what this machine offers
  yard runner status          where it is enrolled, and whether a newer build exists
  yard update          install the newest build and restart the service
  yard runner service uninstall

The same executable runs a whole Yard instance (API, web app and database)
on this machine, and with --runner a runner next to it:

  ${t.os === "windows" ? "yard.exe" : "./yard"} server --runner

Then open http://localhost:8080. Options: ${t.os === "windows" ? "yard.exe" : "./yard"} server --help

Yard is beta software, provided as is, without warranty.

Settings and details: https://github.com/Northport-Studio/ai-workspace (docs/runner.md, docs/self-hosting.md).
`;

/** `yard server`'s files: the built web app, the migrations and Yard's own mods, one gzipped JSON the executable finds in `Bun.embeddedFiles` by its name (apps/runner/src/cli/server.ts). */
function serverAssets(web: string, path: string): void {
	const filesUnder = (base: string): Record<string, string> => {
		const out: Record<string, string> = {};
		const walk = (d: string) => {
			for (const name of readdirSync(d)) {
				// `mods/` is a workspace package too: its installed packages are not mod files.
				if (name === "node_modules") continue;
				const p = join(d, name);
				if (statSync(p).isDirectory()) walk(p);
				else out[relative(base, p).split("\\").join("/")] = readFileSync(p).toString("base64");
			}
		};
		walk(base);
		return out;
	};
	writeFileSync(path, gzipSync(JSON.stringify({ web: filesUnder(web), drizzle: filesUnder(join(root, "apps", "api", "drizzle")), mods: filesUnder(join(root, "mods")) }), { level: 9 }));
	console.log(`server assets: ${(statSync(path).size / 2 ** 20).toFixed(1)} MB`);
}

/** This machine's target, or null when no build runs here. */
export function hostTarget(): RunnerTarget | null {
	const os = process.platform === "win32" ? "windows" : process.platform;
	return RUNNER_TARGETS.find((t) => t.os === os && t.arch === process.arch) ?? null;
}

export function wantedTargets(args: Args): RunnerTarget[] {
	const list = args.opt("targets");
	const host = hostTarget();
	const wanted = args.has("host")
		? host
			? [host]
			: []
		: list
			? RUNNER_TARGETS.filter((t) => list.split(",").includes(targetName(t)))
			: RUNNER_TARGETS;
	if (!wanted.length || (list && wanted.length !== list.split(",").length)) throw new ReleaseError(`no such target in ${list ?? "this machine"}. Known: ${RUNNER_TARGETS.map(targetName).join(", ")}`);
	return wanted;
}

/**
 * Builds the archives of `targets` into <out>/<version>, then writes the manifest of every archive there. Building
 * every target starts from an empty folder; a few targets replace only theirs.
 */
export function buildRunner(options: { targets: RunnerTarget[]; sign: boolean; out?: string; rebuildWeb?: boolean }): string {
	const version = readVersion();
	if (options.sign && !signingKey()) throw new ReleaseError("--sign needs YARD_RELEASE_SIGNING_KEY (an Ed25519 PKCS#8 key, base64 DER)");
	if (!options.sign) console.log("not signed (no --sign): runners that require signatures will not install these builds");
	const out = resolve(options.out ?? dist("runner"));
	const dir = runnerDir(version, out);
	const work = join(out, ".build");
	if (options.targets.length === RUNNER_TARGETS.length) rmSync(dir, { recursive: true, force: true });
	rmSync(work, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	mkdirSync(work, { recursive: true });
	try {
		const assets = join(work, "yard-server-assets.gz");
		serverAssets(ensureWeb(options.rebuildWeb), assets);
		// The mods' API routes go into the executable through this static list (apps/api/src/generated/mod-routes.ts).
		if (Bun.spawnSync(["bun", "run", "apps/api/scripts/mod-routes.ts"], { cwd: root, stdout: "inherit", stderr: "inherit" }).exitCode !== 0) throw new ReleaseError("could not list the mods' API routes");
		for (const t of options.targets) {
			const exe = t.os === "windows" ? "yard.exe" : "yard";
			const buildDir = join(work, targetName(t));
			mkdirSync(buildDir, { recursive: true });
			console.log(`compiling ${targetName(t)}…`);
			const proc = Bun.spawnSync(["bun", "build", "--compile", `--target=${t.bun}`, "./apps/runner/src/cli.ts", assets, "--outfile", join(buildDir, exe)], { cwd: root, stdout: "inherit", stderr: "inherit" });
			if (proc.exitCode !== 0) throw new ReleaseError(`build failed for ${targetName(t)}`);
			const binary = new Uint8Array(readFileSync(join(buildDir, exe)));
			const entries = [
				{ name: exe, data: binary, mode: 0o755 },
				// Runners installed before the CLI was called `yard` update themselves by looking for `yard-runner` in the
				// archive: a hard link to the same file costs nothing and keeps them updatable.
				...(t.os === "windows" ? [] : [{ name: "yard-runner", data: new Uint8Array(), mode: 0o755, linkTo: exe }]),
				{ name: "README.txt", data: new TextEncoder().encode(readme(version, t)), mode: 0o644 },
			];
			const name = archiveName(t);
			const archive = t.os === "windows" ? zip(entries) : tarGz(entries);
			writeFileSync(join(dir, name), archive);
			console.log(`  ${name}  ${(archive.length / 2 ** 20).toFixed(1)} MB  (executable ${(binary.length / 2 ** 20).toFixed(1)} MB)`);
		}
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
	writeRunnerManifest(dir, version, { sign: options.sign, builtAt: new Date().toISOString() });
	console.log(`wrote ${join(dir, "manifest.json")}`);
	return dir;
}

/** The archive of one target in dist/runner/<version>, built (signed when the key is set) when it is not there yet. */
export function runnerArchive(t: RunnerTarget): string {
	const path = join(runnerDir(), archiveName(t));
	if (!existsSync(path)) buildRunner({ targets: [t], sign: !!signingKey() });
	return path;
}
