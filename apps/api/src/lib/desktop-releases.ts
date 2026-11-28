import type { Env } from "../env.ts";
import { type GithubApp, readScope } from "./github/app.ts";
import { githubRest } from "./github/rest.ts";

/** The installers' published names (the desktop workflow's `out`), and the updater's manifest. */
export const DESKTOP_INSTALLERS = ["Yard-macos-arm64.dmg", "Yard-macos-x64.dmg", "Yard-windows-x64.exe", "Yard-linux-x64.AppImage"] as const;
export const DESKTOP_UPDATER_JSON = "latest.json";

const TAG = /^desktop-v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
/** Tauri's own file names (`Yard_0.1.0_aarch64.app.tar.gz`, `.sig`, …) and ours: nothing that could be a path. */
const ASSET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
const REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const LATEST_TTL_MS = 5 * 60_000;
const FAILED_TTL_MS = 60_000;

interface Release {
	tag: string;
	assets: { id: number; name: string }[];
}

interface GithubRelease {
	tag_name: string;
	draft: boolean;
	prerelease: boolean;
	assets: { id: number; name: string }[];
}

/**
 * Yard for desktop's installers, served from the GitHub releases of DESKTOP_RELEASES_REPO (the desktop workflow
 * publishes them there). The repository may be private: the deployment's GitHub App reads it, and a download is a
 * redirect to GitHub's short-lived signed link, so nothing is stored or streamed here. Only published releases
 * (not drafts, not pre-releases) tagged `desktop-v…` are offered.
 */
export class DesktopReleases {
	private latestCache: { at: number; ttl: number; release: Release | null } | null = null;
	private installationId: number | null = null;

	constructor(
		private readonly env: Env,
		private readonly github: GithubApp,
	) {}

	/** `owner/name`, when this deployment publishes desktop builds from GitHub. */
	get repo(): string | null {
		const r = this.env.DESKTOP_RELEASES_REPO?.trim();
		return r && REPO.test(r) && this.github.configured ? r : null;
	}

	private async token(repo: string): Promise<string> {
		if (this.installationId === null) {
			const inst = await githubRest<{ id: number }>(this.env, `/repos/${repo}/installation`, { token: this.github.appJwt() });
			this.installationId = inst.id;
		}
		return this.github.installationToken(this.installationId, readScope([repo]));
	}

	/** The newest published desktop release, cached for a few minutes; null when there is none or GitHub fails. */
	async latest(): Promise<Release | null> {
		const repo = this.repo;
		if (!repo) return null;
		const c = this.latestCache;
		if (c && Date.now() - c.at < c.ttl) return c.release;
		try {
			const list = await githubRest<GithubRelease[]>(this.env, `/repos/${repo}/releases`, { token: await this.token(repo), query: { per_page: 30 } });
			const found = list.find((r) => !r.draft && !r.prerelease && TAG.test(r.tag_name));
			const release = found ? { tag: found.tag_name, assets: found.assets.map((a) => ({ id: a.id, name: a.name })) } : null;
			this.latestCache = { at: Date.now(), ttl: LATEST_TTL_MS, release };
			return release;
		} catch (err) {
			this.installationId = null;
			console.error(JSON.stringify({ tag: "desktop_releases_failed", repo, error: String(err) }));
			this.latestCache = { at: Date.now(), ttl: FAILED_TTL_MS, release: c?.release ?? null };
			return this.latestCache.release;
		}
	}

	private async release(tag: string): Promise<Release | null> {
		const repo = this.repo;
		if (!repo || !TAG.test(tag)) return null;
		const latest = await this.latest();
		if (latest?.tag === tag) return latest;
		try {
			const r = await githubRest<GithubRelease>(this.env, `/repos/${repo}/releases/tags/${tag}`, { token: await this.token(repo) });
			if (r.draft || r.prerelease) return null;
			return { tag: r.tag_name, assets: r.assets.map((a) => ({ id: a.id, name: a.name })) };
		} catch {
			return null;
		}
	}

	/** Every installer is in the newest release: what the Register runner dialog may link to. */
	async available(): Promise<boolean> {
		const latest = await this.latest();
		return !!latest && DESKTOP_INSTALLERS.every((n) => latest.assets.some((a) => a.name === n));
	}

	/** GitHub's signed, short-lived link to one file of a release (`latest` or a `desktop-v…` tag); null when there is none. */
	async downloadUrl(tag: string, name: string): Promise<string | null> {
		const repo = this.repo;
		if (!repo || !ASSET.test(name)) return null;
		const release = tag === "latest" ? await this.latest() : await this.release(tag);
		const asset = release?.assets.find((a) => a.name === name);
		if (!asset) return null;
		const res = await fetch(`${this.env.GITHUB_API_URL.replace(/\/$/, "")}/repos/${repo}/releases/assets/${asset.id}`, {
			headers: { accept: "application/octet-stream", authorization: `Bearer ${await this.token(repo)}`, "user-agent": "yard", "x-github-api-version": "2022-11-28" },
			redirect: "manual",
			signal: AbortSignal.timeout(30_000),
		});
		await res.body?.cancel();
		return res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
	}

	/**
	 * The updater's `latest.json` of the newest release, with every download pointed at this API (the release's own
	 * links need GitHub access the app does not have). Null when the release has none.
	 */
	async updaterJson(apiBase: string): Promise<unknown | null> {
		const latest = await this.latest();
		const url = latest && (await this.downloadUrl(latest.tag, DESKTOP_UPDATER_JSON));
		if (!latest || !url) return null;
		const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
		if (!res.ok) return null;
		const manifest = (await res.json()) as { platforms?: Record<string, { url?: string }> };
		for (const p of Object.values(manifest.platforms ?? {})) {
			const name = p.url ? decodeURIComponent(new URL(p.url).pathname.split("/").pop() ?? "") : "";
			if (ASSET.test(name)) p.url = `${apiBase}/v1/desktop/releases/${latest.tag}/${encodeURIComponent(name)}`;
		}
		return manifest;
	}
}
