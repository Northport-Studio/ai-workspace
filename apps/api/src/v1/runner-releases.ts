import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { RequestError } from "@yard/shared";
import { DesktopRelease, RunnerReleases } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { isProduction } from "../env.ts";
import { DESKTOP_INSTALLERS, DESKTOP_UPDATER_JSON, DesktopReleases, UpstreamDesktopFeed } from "../lib/desktop-releases.ts";
import { RUNNER_COMPOSE_VERSION } from "../lib/install-scripts.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";
import { openReleaseStores, type ServedFile } from "../lib/release-store.ts";
import { RunnerDist, runnerDownloadUrl } from "../lib/runner-dist.ts";

const tags = ["runners"];

const releases = createRoute({
	method: "get",
	path: "/runner/releases",
	tags,
	summary: "Downloadable runner builds (public)",
	responses: { 200: jsonRes(RunnerReleases), ...errorResponses },
});

const desktopLatest = createRoute({
	method: "get",
	path: "/desktop/latest",
	tags,
	summary: "The Yard for desktop version served now, with its versioned installer links (public)",
	responses: { 200: jsonRes(DesktopRelease), ...errorResponses },
});

/** Yard for desktop's installers under DESKTOP_DOWNLOAD_URL, or null when it is not set. */
export function desktopDownloads(base: string | undefined): { macArm: string; macIntel: string; windows: string; linux: string } | null {
	const b = base?.trim().replace(/\/$/, "");
	if (!b) return null;
	return { macArm: `${b}/Yard-macos-arm64.dmg`, macIntel: `${b}/Yard-macos-x64.dmg`, windows: `${b}/Yard-windows-x64.exe`, linux: `${b}/Yard-linux-x64.AppImage` };
}

/** `v1.2.3` or `latest`; file names are matched against the manifest, never used as paths. */
const VERSION = /^(latest|\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)$/;
const FILE = /^yard(-runner)?-[a-z0-9-]+\.(tar\.gz|zip)(\.sha256)?$/;

/**
 * Runner downloads and Yard for desktop. Public: the archives and installers
 * are the product's own, and the install scripts fetch them without a
 * session. Both come from the release store (lib/release-store.ts:
 * RELEASE_STORE, else RUNNER_DIST_DIR and DESKTOP_RELEASES_REPO), which
 * `bun run release publish` fills.
 */
export function registerRunnerReleaseRoutes(v1: App, deps: AppDeps): void {
	const { env } = deps;
	const base = `${env.PUBLIC_API_URL.replace(/\/$/, "")}`;
	const stores = openReleaseStores(env, deps.github, env.RELEASE_STORE);
	const runnerDist = new RunnerDist(stores.runner);
	const desktop = new DesktopReleases(stores.desktop);
	// A self-hosted server without desktop builds of its own passes the official, signed manifest on (in production:
	// tests and dev servers make no calls out).
	const upstream = isProduction(env) && !UpstreamDesktopFeed.isSelf(base) ? new UpstreamDesktopFeed() : null;
	// DESKTOP_DOWNLOAD_URL wins; otherwise this API serves the newest published release once it holds every installer.
	const desktopBase = async () => (env.DESKTOP_DOWNLOAD_URL?.trim() ? env.DESKTOP_DOWNLOAD_URL : (await desktop.available()) ? `${base}/v1/desktop/latest` : undefined);

	v1.openapi(releases, async (c) => {
		const latest = await runnerDist.latest();
		c.header("Cache-Control", "public, max-age=60");
		return c.json(
			{
				latest: latest
					? { version: latest.version, builtAt: latest.builtAt, files: latest.files.map((f) => ({ ...f, url: runnerDownloadUrl(base, latest.version, f) })) }
					: null,
				installScript: { sh: `${base}/install.sh`, ps1: `${base}/install.ps1` },
				composeFile: `${base}/runner-compose.yml`,
				composeVersion: RUNNER_COMPOSE_VERSION,
				desktop: desktopDownloads(await desktopBase()),
			} satisfies z.infer<typeof RunnerReleases>,
			200,
		);
	});

	// Raw bytes, so a plain route (listed in authz.test.ts as public).
	v1.get("/runner/releases/:version/:file", async (c) => {
		const version = c.req.param("version");
		const name = c.req.param("file");
		if (!VERSION.test(version) || !FILE.test(name)) throw new RequestError(404, "release_not_found");
		const file = await runnerDist.file(version, name);
		if (!file) throw new RequestError(404, "release_not_found");
		if ("redirect" in file) return redirectTo(c, file.redirect);
		c.header("Content-Type", file.contentType);
		// Immutable only at the URL that names these exact bytes (`?sha256=`, runnerDownloadUrl): a version published again
		// with `--replace` gets new bytes under the same path, and a CDN holding the old ones for a year broke `yard update`.
		const exact = version !== "latest" && c.req.query("sha256") === file.sha256;
		c.header("Cache-Control", exact ? "public, max-age=31536000, immutable" : "public, max-age=60");
		if ("inline" in file) {
			c.header("Content-Length", String(file.inline.length));
			return c.body(file.inline, 200);
		}
		c.header("Content-Length", String(file.size));
		c.header("Content-Disposition", `attachment; filename="${name}"`);
		return c.body(Bun.file(file.path).stream(), 200);
	});

	// Yard for desktop (lib/desktop-releases.ts). Which version is live, and where each installer of it is.
	v1.openapi(desktopLatest, async (c) => {
		const latest = await desktop.latest();
		if (!latest) throw new RequestError(404, "release_not_found");
		const at = `${base}/v1/desktop/releases/${encodeURIComponent(latest.tag)}`;
		c.header("Cache-Control", "public, max-age=60");
		return c.json(
			{
				version: latest.version,
				tag: latest.tag,
				publishedAt: await desktop.publishedAt(latest),
				installers: DESKTOP_INSTALLERS.filter((n) => latest.files.includes(n)).map((name) => ({ name, url: `${at}/${name}` })),
			} satisfies z.infer<typeof DesktopRelease>,
			200,
		);
	});
	// An installer under `latest` is a redirect to the same file of the newest release by its tag, so the address it
	// lands on (and `X-Yard-Version`) says which version is downloaded. That one is streamed from a directory store, or
	// a redirect to a bucket's or GitHub's signed link, which expires within minutes, so nothing is cached for long.
	v1.get("/desktop/latest/:file", async (c) => {
		const name = c.req.param("file");
		if (name === DESKTOP_UPDATER_JSON) {
			const manifest = (await desktop.updaterJson(base)) ?? (await upstream?.manifest()) ?? null;
			if (!manifest) throw new RequestError(404, "release_not_found");
			c.header("Cache-Control", "public, max-age=60");
			return c.json(manifest, 200);
		}
		if (!(DESKTOP_INSTALLERS as readonly string[]).includes(name)) throw new RequestError(404, "release_not_found");
		const latest = await desktop.latest();
		if (!latest?.files.includes(name)) throw new RequestError(404, "release_not_found");
		c.header("X-Yard-Version", latest.version);
		return redirectTo(c, `${base}/v1/desktop/releases/${encodeURIComponent(latest.tag)}/${name}`);
	});
	// Versioned files, for the updater: `latest.json` points here.
	v1.get("/desktop/releases/:tag/:file", async (c) => desktopFile(c, c.req.param("file"), await desktop.file(c.req.param("tag"), c.req.param("file"))));
}

function redirectTo(c: Context, url: string): Response {
	c.header("Cache-Control", "no-store");
	return c.redirect(url, 302);
}

function desktopFile(c: Context, name: string, file: ServedFile | null): Response {
	if (!file) throw new RequestError(404, "release_not_found");
	if ("redirect" in file) return redirectTo(c, file.redirect);
	c.header("Content-Type", "application/octet-stream");
	c.header("Content-Length", String(file.size));
	c.header("Content-Disposition", `attachment; filename="${name}"`);
	c.header("Cache-Control", "public, max-age=60");
	return c.body(Bun.file(file.path).stream(), 200);
}
