/**
 * The release's two manifests, from what the builds left in dist/ (it replaces the release workflow's jq):
 *
 *   dist/runner/<version>/manifest.json   every runner archive with its size, checksum and signature (signed again
 *                                         with --sign; otherwise signatures for unchanged archives are kept)
 *   dist/desktop/<version>/latest.json    the desktop updater's manifest, from each desktop build's
 *                                         desktop-<target>.json and the updater file's .sig
 *
 *   bun run release manifest [--sign] [--base-url <url>]
 *
 * latest.json links each platform's update by name under --base-url. The API rewrites those links to its own
 * download route whatever they are; on GitHub (GITHUB_REPOSITORY set) the default is the release's download URL, so
 * the file also works read straight from GitHub. Without either the links are bare file names.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJson, ReleaseError } from "./common.ts";
import { type DesktopBuild, desktopDir } from "./desktop.ts";
import { runnerDir, writeRunnerManifest } from "./runner.ts";
import { readVersion } from "./version.ts";

export interface UpdaterManifest {
	version: string;
	notes: string;
	pub_date: string;
	platforms: Record<string, { signature: string; url: string }>;
}

/** latest.json for the desktop builds in `dir`, or null when it holds none with updater files. */
export function writeUpdaterManifest(dir: string, version: string, baseUrl: string | undefined, now = new Date()): UpdaterManifest | null {
	if (!existsSync(dir)) return null;
	const builds = readdirSync(dir)
		.filter((n) => /^desktop-[a-z0-9-]+\.json$/.test(n))
		.sort()
		.map((n) => readJson<DesktopBuild>(join(dir, n))!);
	if (!builds.length) return null;
	const platforms: UpdaterManifest["platforms"] = {};
	for (const b of builds) {
		if (b.version !== version) throw new ReleaseError(`${dir} holds a desktop build of ${b.version}, not ${version}`);
		const sig = join(dir, `${b.update}.sig`);
		if (!existsSync(join(dir, b.update)) || !existsSync(sig)) throw new ReleaseError(`${b.update} or its .sig is missing from ${dir}`);
		platforms[b.platform] = { signature: readFileSync(sig, "utf8").trim(), url: baseUrl ? `${baseUrl.replace(/\/$/, "")}/${b.update}` : b.update };
	}
	const manifest = { version, notes: `Yard for desktop ${version}`, pub_date: now.toISOString(), platforms };
	writeFileSync(join(dir, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
	return manifest;
}

export function writeManifests(options: { sign: boolean; baseUrl?: string }): void {
	const version = readVersion();
	const runner = runnerDir(version);
	if (existsSync(runner)) {
		const m = writeRunnerManifest(runner, version, { sign: options.sign });
		console.log(`${join(runner, "manifest.json")}: ${m.files.length} archives${m.files.every((f) => f.signature) ? ", signed" : ", not all signed"}`);
	} else console.log(`no runner archives in ${runner}`);
	const repo = process.env.GITHUB_REPOSITORY;
	const baseUrl = options.baseUrl ?? (repo ? `https://github.com/${repo}/releases/download/v${version}` : undefined);
	const desktop = writeUpdaterManifest(desktopDir(version), version, baseUrl);
	console.log(desktop ? `${join(desktopDir(version), "latest.json")}: ${Object.keys(desktop.platforms).join(", ")}` : "no desktop builds with updater files: no latest.json");
}
