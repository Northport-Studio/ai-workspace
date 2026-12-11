import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { compareVersions } from "@yard/shared";
import type { Env } from "../env.ts";
import { type GithubApp, readScope } from "./github/app.ts";
import { githubRest } from "./github/rest.ts";

/**
 * Where the API finds the releases it hands out: the runner archives (install scripts, `yard update`) and Yard for
 * desktop (installers, the updater's `latest.json`). One release is one version's files side by side, as
 * `bun run release publish` writes them (scripts/release.ts):
 *
 *   dir:<path>              <path>/<version>/<file>, served from the directory itself (no GitHub, no bucket)
 *   s3://<bucket>/<prefix>  <prefix>/<version>/<file> in a bucket (S3_ENDPOINT, S3_REGION and S3_* keys), served by
 *                           short-lived presigned links
 *   github:<owner>/<repo>   the published releases tagged `v<version>` (and the older `desktop-v<version>`), read
 *                           with the deployment's GitHub App so the repository may be private
 *
 * RELEASE_STORE picks one for both. Unset: the runner archives come from RUNNER_DIST_DIR (default `dist/runner` at
 * the repository root, the API image's `/app/dist/runner`), and Yard for desktop from DESKTOP_RELEASES_REPO's
 * GitHub releases when it is set, else from that same directory.
 */
export interface StoredRelease {
	version: string;
	/** What the desktop routes name it by: `v<version>`, or a GitHub release's own tag. */
	tag: string;
	files: string[];
}

/** A file to stream from disk, or a link to send the client to. */
export type ServedFile = { path: string; size: number } | { redirect: string };

export interface ReleaseStore {
	readonly kind: "dir" | "s3" | "github";
	/** Published releases, newest first. Cached; a new release appears within a minute or so without a restart. */
	releases(): Promise<StoredRelease[]>;
	/** A small file's text (`manifest.json`, `latest.json`); null when it cannot be read. */
	text(release: StoredRelease, name: string): Promise<string | null>;
	serve(release: StoredRelease, name: string): Promise<ServedFile | null>;
}

export const RELEASE_VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const TAG = /^(desktop-)?v(\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)$/;
/** File names in a release: Tauri's (`Yard_0.1.0_aarch64.app.tar.gz`, `.sig`) and ours; nothing that could be a path. */
export const RELEASE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
const REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

const newestFirst = (list: StoredRelease[]) => list.sort((a, b) => compareVersions(b.version, a.version));

/** Re-reads the list after `ttl` ms, and keeps the last good one for `failedTtl` ms when reading fails. */
abstract class Cached implements ReleaseStore {
	abstract readonly kind: ReleaseStore["kind"];
	private cache: { at: number; ttl: number; list: StoredRelease[] } | null = null;
	constructor(
		private readonly ttl: number,
		private readonly failedTtl: number,
	) {}
	protected abstract list(): Promise<StoredRelease[]>;
	abstract text(release: StoredRelease, name: string): Promise<string | null>;
	abstract serve(release: StoredRelease, name: string): Promise<ServedFile | null>;

	async releases(): Promise<StoredRelease[]> {
		const c = this.cache;
		if (c && Date.now() - c.at < c.ttl) return c.list;
		try {
			const list = newestFirst(await this.list());
			this.cache = { at: Date.now(), ttl: this.ttl, list };
			return list;
		} catch (err) {
			console.error(JSON.stringify({ tag: "release_store_failed", store: this.kind, error: String(err) }));
			this.cache = { at: Date.now(), ttl: this.failedTtl, list: c?.list ?? [] };
			return this.cache.list;
		}
	}
}

/** `<dir>/<version>/<file>`. Only names listed from the directory are ever joined to it. */
export class DirReleaseStore extends Cached {
	readonly kind = "dir";
	readonly dir: string;
	constructor(dir: string) {
		super(30_000, 30_000);
		this.dir = resolve(dir);
	}

	protected async list(): Promise<StoredRelease[]> {
		if (!existsSync(this.dir)) return [];
		const out: StoredRelease[] = [];
		for (const version of readdirSync(this.dir)) {
			if (!RELEASE_VERSION.test(version)) continue;
			const at = join(this.dir, version);
			if (!statSync(at).isDirectory()) continue;
			const files = readdirSync(at).filter((name) => RELEASE_FILE.test(name) && statSync(join(at, name)).isFile());
			out.push({ version, tag: `v${version}`, files });
		}
		return out;
	}

	private path(release: StoredRelease, name: string): string | null {
		return release.files.includes(name) ? join(this.dir, release.version, name) : null;
	}

	async text(release: StoredRelease, name: string): Promise<string | null> {
		const path = this.path(release, name);
		try {
			return path ? readFileSync(path, "utf8") : null;
		} catch {
			return null;
		}
	}

	async serve(release: StoredRelease, name: string): Promise<ServedFile | null> {
		const path = this.path(release, name);
		if (!path || !existsSync(path)) return null;
		return { path, size: statSync(path).size };
	}
}

/** `<prefix>/<version>/<file>` in a bucket, through Bun's S3 client; downloads are presigned links. */
export class S3ReleaseStore extends Cached {
	readonly kind = "s3";
	private readonly prefix: string;
	constructor(
		private readonly client: Bun.S3Client,
		prefix: string,
	) {
		super(60_000, 60_000);
		this.prefix = prefix.replace(/^\/+|\/+$/g, "");
	}

	private key(release: StoredRelease, name: string): string {
		return [this.prefix, release.version, name].filter(Boolean).join("/");
	}

	protected async list(): Promise<StoredRelease[]> {
		const base = this.prefix ? `${this.prefix}/` : "";
		const byVersion = new Map<string, string[]>();
		let continuationToken: string | undefined;
		do {
			const page = await this.client.list({ prefix: base, continuationToken, maxKeys: 1000 });
			for (const object of page.contents ?? []) {
				const [version, name, ...rest] = object.key.slice(base.length).split("/");
				if (rest.length || !version || !name || !RELEASE_VERSION.test(version) || !RELEASE_FILE.test(name)) continue;
				byVersion.set(version, [...(byVersion.get(version) ?? []), name]);
			}
			continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
		} while (continuationToken);
		return [...byVersion].map(([version, files]) => ({ version, tag: `v${version}`, files }));
	}

	async text(release: StoredRelease, name: string): Promise<string | null> {
		if (!release.files.includes(name)) return null;
		return this.client
			.file(this.key(release, name))
			.text()
			.catch(() => null);
	}

	async serve(release: StoredRelease, name: string): Promise<ServedFile | null> {
		if (!release.files.includes(name)) return null;
		return { redirect: this.client.presign(this.key(release, name), { expiresIn: 300, method: "GET" }) };
	}
}

interface GithubRelease {
	tag_name: string;
	draft: boolean;
	prerelease: boolean;
	assets: { id: number; name: string }[];
}

/**
 * A repository's published GitHub releases (not drafts, not pre-releases) tagged `v<version>`, or `desktop-v<version>`
 * as the desktop app's were before one tag scheme. Read with the deployment's GitHub App, so the repository may be
 * private; a download is a redirect to GitHub's short-lived signed link, so nothing is stored or streamed here.
 */
export class GithubReleaseStore extends Cached {
	readonly kind = "github";
	private installationId: number | null = null;
	private assetIds = new Map<string, number>();

	constructor(
		private readonly env: Env,
		private readonly github: GithubApp,
		readonly repo: string,
	) {
		// Asked again every minute: the list is a conditional request (lib/github/rest.ts), and GitHub's 304 for an
		// unchanged list does not count against the rate limit, so a published release is served within a minute.
		super(60_000, 60_000);
	}

	private async token(): Promise<string> {
		try {
			if (this.installationId === null) {
				const inst = await githubRest<{ id: number }>(this.env, `/repos/${this.repo}/installation`, { token: this.github.appJwt() });
				this.installationId = inst.id;
			}
			return await this.github.installationToken(this.installationId, readScope([this.repo]));
		} catch (err) {
			this.installationId = null;
			throw err;
		}
	}

	protected async list(): Promise<StoredRelease[]> {
		const list = await githubRest<GithubRelease[]>(this.env, `/repos/${this.repo}/releases`, { token: await this.token(), query: { per_page: 30 } });
		const out: StoredRelease[] = [];
		const ids = new Map<string, number>();
		for (const r of list) {
			const version = r.tag_name.match(TAG)?.[2];
			if (r.draft || r.prerelease || !version) continue;
			out.push({ version, tag: r.tag_name, files: r.assets.map((a) => a.name).filter((n) => RELEASE_FILE.test(n)) });
			for (const a of r.assets) ids.set(`${r.tag_name}/${a.name}`, a.id);
		}
		this.assetIds = ids;
		return out;
	}

	/** GitHub's signed link to one asset, valid for a few minutes. */
	private async signedUrl(release: StoredRelease, name: string): Promise<string | null> {
		const id = release.files.includes(name) ? this.assetIds.get(`${release.tag}/${name}`) : undefined;
		if (id === undefined) return null;
		const res = await fetch(`${this.env.GITHUB_API_URL.replace(/\/$/, "")}/repos/${this.repo}/releases/assets/${id}`, {
			headers: { accept: "application/octet-stream", authorization: `Bearer ${await this.token()}`, "user-agent": "yard", "x-github-api-version": "2022-11-28" },
			redirect: "manual",
			signal: AbortSignal.timeout(30_000),
		});
		await res.body?.cancel();
		return res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
	}

	async text(release: StoredRelease, name: string): Promise<string | null> {
		const url = await this.signedUrl(release, name).catch(() => null);
		if (!url) return null;
		const res = await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
		return res?.ok ? res.text() : null;
	}

	async serve(release: StoredRelease, name: string): Promise<ServedFile | null> {
		const url = await this.signedUrl(release, name).catch(() => null);
		return url ? { redirect: url } : null;
	}
}

/** The store a RELEASE_STORE value names; throws on one it cannot use, so a typo fails at boot. */
export function releaseStoreFrom(spec: string, env: Env, github: GithubApp): ReleaseStore {
	if (spec.startsWith("dir:")) return new DirReleaseStore(spec.slice("dir:".length));
	if (spec.startsWith("github:")) {
		const repo = spec.slice("github:".length);
		if (!REPO.test(repo)) throw new Error(`RELEASE_STORE: ${spec} is not github:<owner>/<repo>`);
		return new GithubReleaseStore(env, github, repo);
	}
	const s3 = spec.match(/^s3:\/\/([^/]+)\/?(.*)$/);
	if (s3) {
		const client = new Bun.S3Client({
			bucket: s3[1],
			endpoint: env.S3_ENDPOINT,
			region: env.S3_REGION,
			accessKeyId: env.S3_ACCESS_KEY_ID,
			secretAccessKey: env.S3_SECRET_ACCESS_KEY,
		});
		return new S3ReleaseStore(client, s3[2] ?? "");
	}
	throw new Error(`RELEASE_STORE: ${spec} is not dir:<path>, s3://<bucket>/<prefix> or github:<owner>/<repo>`);
}

/** The runner's store and Yard for desktop's (often the same one); see the comment at the top. */
export function openReleaseStores(env: Env, github: GithubApp, spec: string | undefined): { runner: ReleaseStore; desktop: ReleaseStore | null } {
	if (spec?.trim()) {
		const store = releaseStoreFrom(spec.trim(), env, github);
		return { runner: store, desktop: store };
	}
	const runner = new DirReleaseStore(env.RUNNER_DIST_DIR ?? join(import.meta.dir, "..", "..", "..", "..", "dist", "runner"));
	const repo = env.DESKTOP_RELEASES_REPO?.trim();
	if (repo) return { runner, desktop: REPO.test(repo) && github.configured ? new GithubReleaseStore(env, github, repo) : null };
	return { runner, desktop: runner };
}
