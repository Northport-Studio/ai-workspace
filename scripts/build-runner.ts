/**
 * Compiles the runner into one self-contained executable per platform and
 * packs each into an archive the API serves for download (docs/runner.md).
 *
 *   bun run build:runner                 every target
 *   bun run build:runner --host          this machine only (quick check)
 *   bun run build:runner --targets darwin-arm64,linux-x64
 *   bun run build:runner --out dist/runner
 *
 * Output: <out>/<version>/yard-<os>-<arch>.{tar.gz,zip} (the `yard` executable, a `yard-runner` link to it, a README), a .sha256
 * next to each, and manifest.json describing them. The box build context
 * (docker/box) is embedded in the executable, and so are the web app and the
 * database migrations `yard server` serves (docs/self-hosting.md), so nothing
 * else is needed on the machine that runs it. The web app is built first when
 * apps/web/build is missing, or always with --rebuild-web.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { tarGz, zip } from "./lib/archive.ts";
import { signRelease } from "../packages/shared/src/release-signing.ts";

const root = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
const opt = (name: string) => {
	const i = args.indexOf(`--${name}`);
	return i > -1 ? args[i + 1] : undefined;
};

const version = (await import(join(root, "apps/runner/src/version.ts"))).RUNNER_VERSION as string;

interface Target {
	os: "linux" | "darwin" | "windows";
	arch: "x64" | "arm64";
	bun: string;
}
const ALL: Target[] = [
	{ os: "linux", arch: "x64", bun: "bun-linux-x64" },
	{ os: "linux", arch: "arm64", bun: "bun-linux-arm64" },
	{ os: "darwin", arch: "x64", bun: "bun-darwin-x64" },
	{ os: "darwin", arch: "arm64", bun: "bun-darwin-arm64" },
	{ os: "windows", arch: "x64", bun: "bun-windows-x64" },
];
const hostOs = process.platform === "win32" ? "windows" : (process.platform as Target["os"]);
const wanted = args.includes("--host")
	? ALL.filter((t) => t.os === hostOs && t.arch === process.arch)
	: opt("targets")
		? ALL.filter((t) => opt("targets")!.split(",").includes(`${t.os}-${t.arch}`))
		: ALL;
if (wanted.length === 0) {
	console.error(`no such target. Known: ${ALL.map((t) => `${t.os}-${t.arch}`).join(", ")}`);
	process.exit(1);
}

const out = resolve(opt("out") ?? join(root, "dist", "runner"));
const dir = join(out, version);
const work = join(out, ".build");
rmSync(dir, { recursive: true, force: true });
rmSync(work, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
mkdirSync(work, { recursive: true });

// `yard server`'s files: the built web app and the migrations, one gzipped JSON the executable finds in
// `Bun.embeddedFiles` by its name (apps/runner/src/cli/server.ts).
const webBuild = join(root, "apps", "web", "build");
if (args.includes("--rebuild-web") || !existsSync(join(webBuild, "200.html"))) {
	console.log("building the web app…");
	const built = Bun.spawnSync(["bun", "run", "build:web"], { cwd: root, stdout: "inherit", stderr: "inherit" });
	if (built.exitCode !== 0) {
		console.error("the web app did not build");
		process.exit(1);
	}
}
const filesUnder = (base: string): Record<string, string> => {
	const out: Record<string, string> = {};
	const walk = (d: string) => {
		for (const name of readdirSync(d)) {
			const p = join(d, name);
			if (statSync(p).isDirectory()) walk(p);
			else out[relative(base, p).split("\\").join("/")] = readFileSync(p).toString("base64");
		}
	};
	walk(base);
	return out;
};
const serverAssets = join(work, "yard-server-assets.gz");
writeFileSync(serverAssets, gzipSync(JSON.stringify({ web: filesUnder(webBuild), drizzle: filesUnder(join(root, "apps", "api", "drizzle")), mods: filesUnder(join(root, "mods")) }), { level: 9 }));
console.log(`server assets: ${(statSync(serverAssets).size / 2 ** 20).toFixed(1)} MB`);

const readme = (t: Target) => `Yard ${version} (${t.os}-${t.arch})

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

const sha256 = (data: Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");

const files: { name: string; os: string; arch: string; size: number; sha256: string; signature?: string }[] = [];
// The release pipeline's secret: builds signed with it are the only ones the desktop app's runners install by themselves.
const signingKey = process.env.YARD_RELEASE_SIGNING_KEY?.trim() || null;
if (!signingKey) console.log("YARD_RELEASE_SIGNING_KEY is not set: the builds are not signed, and runners that require signatures will not install them");
for (const t of wanted) {
	const exe = t.os === "windows" ? "yard.exe" : "yard";
	const buildDir = join(work, `${t.os}-${t.arch}`);
	mkdirSync(buildDir, { recursive: true });
	console.log(`compiling ${t.os}-${t.arch}…`);
	const proc = Bun.spawnSync(["bun", "build", "--compile", `--target=${t.bun}`, "./apps/runner/src/cli.ts", serverAssets, "--outfile", join(buildDir, exe)], {
		cwd: root,
		stdout: "inherit",
		stderr: "inherit",
	});
	if (proc.exitCode !== 0) {
		console.error(`build failed for ${t.os}-${t.arch}`);
		process.exit(1);
	}
	const binary = new Uint8Array(readFileSync(join(buildDir, exe)));
	const entries = [
		{ name: exe, data: binary, mode: 0o755 },
		// Runners installed before the CLI was called `yard` update themselves by looking for `yard-runner` in the
		// archive: a hard link to the same file costs nothing and keeps them updatable.
		...(t.os === "windows" ? [] : [{ name: "yard-runner", data: new Uint8Array(), mode: 0o755, linkTo: exe }]),
		{ name: "README.txt", data: new TextEncoder().encode(readme(t)), mode: 0o644 },
	];
	const name = `yard-${t.os}-${t.arch}.${t.os === "windows" ? "zip" : "tar.gz"}`;
	const archive = t.os === "windows" ? zip(entries) : tarGz(entries);
	writeFileSync(join(dir, name), archive);
	const digest = sha256(archive);
	writeFileSync(join(dir, `${name}.sha256`), `${digest}  ${name}\n`);
	files.push({ name, os: t.os, arch: t.arch, size: archive.length, sha256: digest, ...(signingKey ? { signature: signRelease(signingKey, name, digest) } : {}) });
	console.log(`  ${name}  ${(archive.length / 2 ** 20).toFixed(1)} MB  (executable ${(binary.length / 2 ** 20).toFixed(1)} MB)`);
}
rmSync(work, { recursive: true, force: true });

writeFileSync(join(dir, "manifest.json"), `${JSON.stringify({ version, builtAt: new Date().toISOString(), files }, null, 2)}\n`);
console.log(`wrote ${join(dir, "manifest.json")}`);
