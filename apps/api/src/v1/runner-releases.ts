import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { RequestError } from "@yard/shared";
import { RunnerReleases } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { DESKTOP_INSTALLERS, DESKTOP_UPDATER_JSON, DesktopReleases } from "../lib/desktop-releases.ts";
import { RUNNER_COMPOSE_VERSION } from "../lib/install-scripts.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";

const tags = ["runners"];

const releases = createRoute({
	method: "get",
	path: "/runner/releases",
	tags,
	summary: "Downloadable runner builds (public)",
	responses: { 200: jsonRes(RunnerReleases), ...errorResponses },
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
 * Runner downloads. Public: the archives are the product's own installer,
 * and the install scripts fetch them without a session. The builds come
 * from `scripts/build-runner.ts` (RUNNER_DIST_DIR).
 */
export function registerRunnerReleaseRoutes(v1: App, deps: AppDeps): void {
	const { env, runnerDist } = deps;
	const base = `${env.PUBLIC_API_URL.replace(/\/$/, "")}`;
	const desktop = new DesktopReleases(env, deps.github);
	// DESKTOP_DOWNLOAD_URL wins; otherwise this API serves the newest published release once it holds every installer.
	const desktopBase = async () => (env.DESKTOP_DOWNLOAD_URL?.trim() ? env.DESKTOP_DOWNLOAD_URL : (await desktop.available()) ? `${base}/v1/desktop/latest` : undefined);

	v1.openapi(releases, async (c) => {
		const latest = runnerDist.latest();
		c.header("Cache-Control", "public, max-age=60");
		return c.json(
			{
				latest: latest
					? { version: latest.version, builtAt: latest.builtAt, files: latest.files.map((f) => ({ ...f, url: `${base}/v1/runner/releases/${latest.version}/${f.name}` })) }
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
		const file = runnerDist.file(version, name);
		if (!file) throw new RequestError(404, "release_not_found");
		c.header("Content-Type", file.contentType);
		c.header("Content-Length", String(file.size));
		c.header("Cache-Control", version === "latest" ? "public, max-age=60" : "public, max-age=31536000, immutable");
		if (file.inline !== undefined) return c.body(file.inline, 200);
		c.header("Content-Disposition", `attachment; filename="${name}"`);
		return c.body(Bun.file(file.path).stream(), 200);
	});

	// Yard for desktop from DESKTOP_RELEASES_REPO's releases (lib/desktop-releases.ts). Public like the runner builds:
	// a redirect to GitHub's signed link, which expires within minutes, so nothing here is cached for long.
	v1.get("/desktop/latest/:file", async (c) => {
		const name = c.req.param("file");
		if (name === DESKTOP_UPDATER_JSON) {
			const manifest = await desktop.updaterJson(base);
			if (!manifest) throw new RequestError(404, "release_not_found");
			c.header("Cache-Control", "public, max-age=60");
			return c.json(manifest, 200);
		}
		if (!(DESKTOP_INSTALLERS as readonly string[]).includes(name)) throw new RequestError(404, "release_not_found");
		return redirectTo(c, await desktop.downloadUrl("latest", name));
	});
	// Versioned files, for the updater: `latest.json` points here.
	v1.get("/desktop/releases/:tag/:file", async (c) => redirectTo(c, await desktop.downloadUrl(c.req.param("tag"), c.req.param("file"))));
}

function redirectTo(c: Context, url: string | null): Response {
	if (!url) throw new RequestError(404, "release_not_found");
	c.header("Cache-Control", "no-store");
	return c.redirect(url, 302);
}
