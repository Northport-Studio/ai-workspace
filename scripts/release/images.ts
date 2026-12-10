/**
 * The release's container images, from what is already built (built with DIST=prebuilt, so nothing is compiled inside them):
 *
 *   yard-api   apps/api/Dockerfile, with dist/runner/<version> (built here when missing, signed when
 *              YARD_RELEASE_SIGNING_KEY is set)
 *   yard-web   apps/web/Dockerfile, with dist/web (built here when missing)
 *   yard-box   docker/box/Dockerfile, the image every workspace runs
 *
 *   bun run release build images [--only api,web,box] [--registry ghcr.io/owner/] [--push]
 *
 * Each is tagged <registry><name>:<version> and :latest.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ReleaseError, run, signingKey } from "./common.ts";
import { buildRunner, RUNNER_TARGETS, runnerDir } from "./runner.ts";
import { readVersion } from "./version.ts";
import { ensureWeb } from "./web.ts";

const IMAGES = {
	api: { dockerfile: "apps/api/Dockerfile", context: "." },
	web: { dockerfile: "apps/web/Dockerfile", context: "." },
	box: { dockerfile: "docker/box/Dockerfile", context: "docker/box" },
} as const;
type Image = keyof typeof IMAGES;

export function buildImages(options: { only?: string; registry?: string; push: boolean }): void {
	const version = readVersion();
	const wanted = (options.only?.split(",") ?? Object.keys(IMAGES)) as Image[];
	const unknown = wanted.filter((w) => !(w in IMAGES));
	if (unknown.length) throw new ReleaseError(`--only takes ${Object.keys(IMAGES).join(", ")}, not ${unknown.join(", ")}`);
	if (wanted.includes("api") && !existsSync(join(runnerDir(version), "manifest.json"))) buildRunner({ targets: RUNNER_TARGETS, sign: !!signingKey() });
	if (wanted.includes("web")) ensureWeb();
	const registry = options.registry ?? "";
	for (const name of wanted) {
		const { dockerfile, context } = IMAGES[name];
		const tags = [`${registry}yard-${name}:${version}`, `${registry}yard-${name}:latest`];
		// api and web copy the dist/ made above instead of building it again inside the image (their default, for a bare checkout).
		const prebuilt = name === "box" ? [] : ["--build-arg", "DIST=prebuilt"];
		run(["docker", "build", "-f", dockerfile, ...prebuilt, ...tags.flatMap((t) => ["-t", t]), context]);
		if (options.push) for (const t of tags) run(["docker", "push", t]);
	}
}
