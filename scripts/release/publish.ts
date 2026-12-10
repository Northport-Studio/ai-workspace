/**
 * Puts one version's release where the API reads it (apps/api/src/lib/release-store.ts, RELEASE_STORE): the runner's
 * archives, .sha256 files and manifest.json from dist/runner/<version>, and Yard for desktop's installers, updater
 * files, .sig files and latest.json from dist/desktop/<version>, side by side.
 *
 *   bun run release publish --to dir <path>                  <path>/<version>/ (RELEASE_STORE=dir:<path>)
 *   bun run release publish --to s3 s3://<bucket>/<prefix>   <prefix>/<version>/ (S3_ENDPOINT, S3_REGION,
 *                                                            S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY)
 *   bun run release publish --to github [<owner>/<repo>]     a draft release v<version> (default GITHUB_REPOSITORY,
 *                                                            with `gh` and GH_TOKEN); a person publishes it
 *
 * Options: --version <v> (default VERSION), --dist <dir> (default dist), --replace to overwrite a version already in a
 * directory or bucket. A published GitHub release is never changed: a new version is. The manifests go last, so a
 * reader never sees a manifest naming files not there yet.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { capture, dist, ReleaseError, root, run } from "./common.ts";
import { readVersion } from "./version.ts";

const RELEASE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
const MANIFESTS = ["manifest.json", "latest.json"];

/** The files of one version's release, manifests last. */
export function releaseFiles(distDir: string, version: string): string[] {
	const files: string[] = [];
	for (const kind of ["runner", "desktop"]) {
		const dir = join(distDir, kind, version);
		if (!existsSync(dir)) continue;
		for (const name of readdirSync(dir).sort()) {
			const path = join(dir, name);
			// desktop-<target>.json only feeds `release manifest`.
			if (!RELEASE_FILE.test(name) || /^desktop-.*\.json$/.test(name) || !statSync(path).isFile()) continue;
			if (files.some((f) => basename(f) === name)) throw new ReleaseError(`${name} is in both dist/runner/${version} and dist/desktop/${version}`);
			files.push(path);
		}
	}
	if (!files.length) throw new ReleaseError(`nothing to publish for ${version} under ${distDir} (bun run release build runner, then manifest)`);
	const isManifest = (f: string) => MANIFESTS.includes(basename(f));
	return [...files.filter((f) => !isManifest(f)), ...files.filter(isManifest)];
}

function toDir(target: string, version: string, files: string[], replace: boolean): string {
	const base = resolve(target);
	const dest = join(base, version);
	if (existsSync(dest) && !replace) throw new ReleaseError(`${dest} already exists: publish a new version, or pass --replace`);
	// Into a hidden folder first (the store skips it), then renamed into place: readers see all of it or none.
	const work = join(base, `.${version}.${process.pid}`);
	rmSync(work, { recursive: true, force: true });
	mkdirSync(work, { recursive: true });
	for (const f of files) cpSync(f, join(work, basename(f)));
	rmSync(dest, { recursive: true, force: true });
	renameSync(work, dest);
	return dest;
}

async function toS3(target: string, version: string, files: string[], replace: boolean): Promise<string> {
	const m = target.match(/^s3:\/\/([^/]+)\/?(.*)$/);
	if (!m) throw new ReleaseError(`--to s3 takes s3://<bucket>/<prefix>, not ${target}`);
	const prefix = (m[2] ?? "").replace(/^\/+|\/+$/g, "");
	const env = process.env;
	const client = new Bun.S3Client({ bucket: m[1], endpoint: env.S3_ENDPOINT, region: env.S3_REGION, accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY });
	const key = (name: string) => [prefix, version, name].filter(Boolean).join("/");
	if (!replace && (await client.list({ prefix: `${key("")}`, maxKeys: 1 })).contents?.length)
		throw new ReleaseError(`s3://${m[1]}/${key("")} already holds files: publish a new version, or pass --replace`);
	for (const f of files) {
		await client.write(key(basename(f)), Bun.file(f));
		console.log(`  ${basename(f)}`);
	}
	return `s3://${m[1]}/${key("")}`;
}

function toGithub(repo: string | undefined, version: string, files: string[]): string {
	const r = repo ?? process.env.GITHUB_REPOSITORY;
	if (!r) throw new ReleaseError("--to github needs <owner>/<repo> or GITHUB_REPOSITORY");
	const tag = `v${version}`;
	const view = capture(["gh", "release", "view", tag, "-R", r, "--json", "isDraft"]);
	if (view.ok && JSON.parse(view.stdout).isDraft !== true) throw new ReleaseError(`the release ${tag} in ${r} is already published: pick a new version`);
	if (!view.ok) {
		const sha = process.env.GITHUB_SHA ?? capture(["git", "rev-parse", "HEAD"]).stdout.trim();
		const runUrl = process.env.GITHUB_RUN_ID ? ` by ${process.env.GITHUB_SERVER_URL}/${r}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";
		run(["gh", "release", "create", tag, "-R", r, "--draft", "--target", sha, "--title", `Yard ${tag}`, "--notes", `Built from ${sha}${runUrl}.`]);
	}
	const isManifest = (f: string) => MANIFESTS.includes(basename(f));
	const rest = files.filter((f) => !isManifest(f));
	if (rest.length) run(["gh", "release", "upload", tag, "-R", r, "--clobber", ...rest]);
	const manifests = files.filter(isManifest);
	if (manifests.length) run(["gh", "release", "upload", tag, "-R", r, "--clobber", ...manifests]);
	return `the draft release ${tag} in ${r} (publish it on GitHub)`;
}

export async function publish(options: { to: string; target?: string; version?: string; dist?: string; replace: boolean }): Promise<void> {
	const version = options.version ?? readVersion();
	const files = releaseFiles(resolve(root, options.dist ?? dist()), version);
	let where: string;
	if (options.to === "dir") {
		if (!options.target) throw new ReleaseError("usage: bun run release publish --to dir <path>");
		where = toDir(options.target, version, files, options.replace);
	} else if (options.to === "s3") {
		if (!options.target) throw new ReleaseError("usage: bun run release publish --to s3 s3://<bucket>/<prefix>");
		where = await toS3(options.target, version, files, options.replace);
	} else if (options.to === "github") where = toGithub(options.target, version, files);
	else throw new ReleaseError("--to is dir, s3 or github");
	console.log(`published ${files.length} files of ${version} to ${where}`);
}
