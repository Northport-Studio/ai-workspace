/**
 * Everything a change must pass, as the checks workflow runs it: `bun run check`, the API tests that must also hold
 * on postgres-js (with TEST_DATABASE_URL), the web build, a runner compiled for this machine that starts, and the
 * end-to-end tests (Playwright's browser must be installed: `bunx playwright install chromium`).
 *
 *   bun run release check                      every e2e journey
 *   bun run release check --base origin/main   the journeys a branch's changes can break (e2e/coverage.ts)
 *   bun run release check --no-e2e
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Args, ReleaseError, root, run } from "./common.ts";
import { archiveName, buildRunner, hostTarget, runnerDir } from "./runner.ts";
import { buildWeb } from "./web.ts";

export function check(args: Args): void {
	run(["bun", "run", "check"]);
	if (process.env.TEST_DATABASE_URL) run(["bun", "run", "test:postgres"], { cwd: join(root, "apps", "api") });
	else console.log("TEST_DATABASE_URL is not set: the API tests on postgres-js are skipped");
	buildWeb();

	// A runner for this machine, into a folder of its own so dist/runner keeps the release's archives.
	const host = hostTarget();
	if (!host) throw new ReleaseError(`no runner build for ${process.platform}-${process.arch}`);
	const out = mkdtempSync(join(tmpdir(), "yard-check-"));
	try {
		buildRunner({ targets: [host], sign: false, out });
		const unpack = join(out, "unpack");
		mkdirSync(unpack);
		const archive = join(runnerDir(undefined, out), archiveName(host));
		if (host.os === "windows") run(["powershell", "-NoProfile", "-Command", `Expand-Archive -Force -Path '${archive}' -DestinationPath '${unpack}'`]);
		else run(["tar", "-xzf", archive, "-C", unpack]);
		run([join(unpack, host.os === "windows" ? "yard.exe" : "yard"), "version"]);
		if (host.os !== "windows") run([join(unpack, "yard-runner"), "version"]);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}

	if (args.has("no-e2e")) return;
	const base = args.opt("base");
	run(base ? ["bun", "run", "e2e:changed", "--base", base, "--no-build"] : ["bun", "run", "e2e"]);
}
