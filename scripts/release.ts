/**
 * Yard's release, one command per step, the same on a laptop and in the workflows (which only add what needs a
 * hosted Mac or Windows machine, or GitHub's token):
 *
 *   bun run release check [--base <ref>] [--no-e2e]     every check, as the checks workflow runs them
 *   bun run release check --system                      what differs per system, before a desktop build
 *   bun run release build web                           dist/web, once per release (runner and web image reuse it)
 *   bun run release build runner [--targets a,b | --host] [--sign] [--out <dir>] [--rebuild-web]
 *                                                       dist/runner/<version>: archives, .sha256, manifest.json
 *   bun run release build desktop --target <target>     dist/desktop/<version>: installer and updater files
 *   bun run release build images [--only api,web,box] [--registry <prefix>] [--push]
 *   bun run release manifest [--sign] [--base-url <url>]   manifest.json and latest.json from what was built
 *   bun run release publish --to dir|s3|github [<where>] [--version <v>] [--dist <dir>] [--replace]
 *   bun run release version [set <v> | write | --check | --tag <tag>]
 *   bun run release env [--check]                       the generated .env examples and runner compose file
 *   bun run release plan [--publish]                    the release workflow's first job (scripts/release/plan.ts)
 *
 * The version is the root VERSION file (scripts/release/version.ts); a release is tagged v<version>. Signing keys
 * come from the environment (YARD_RELEASE_SIGNING_KEY, TAURI_SIGNING_PRIVATE_KEY, APPLE_*) and are never printed.
 */
import { check } from "./release/check.ts";
import { Args, ReleaseError } from "./release/common.ts";
import { buildDesktop, findDesktopTarget } from "./release/desktop.ts";
import { releaseEnv } from "./release/env.ts";
import { plan } from "./release/plan.ts";
import { checkSystem } from "./release/system.ts";
import { buildImages } from "./release/images.ts";
import { writeManifests } from "./release/manifest.ts";
import { publish } from "./release/publish.ts";
import { buildRunner, wantedTargets } from "./release/runner.ts";
import { versionCommand } from "./release/version.ts";
import { buildWeb } from "./release/web.ts";

const VALUED = ["targets", "out", "target", "only", "registry", "base-url", "to", "version", "dist", "tag", "base"];

async function main(argv: string[]): Promise<void> {
	const args = new Args(argv);
	const [command, ...words] = args.words(VALUED);
	switch (command) {
		case "check":
			return args.has("system") ? checkSystem() : check(args);
		case "build":
			switch (words[0]) {
				case "web":
					buildWeb();
					return;
				case "runner":
					buildRunner({ targets: wantedTargets(args), sign: args.has("sign"), out: args.opt("out"), rebuildWeb: args.has("rebuild-web") });
					return;
				case "desktop":
					buildDesktop(findDesktopTarget(args.opt("target")));
					return;
				case "images":
					return buildImages({ only: args.opt("only"), registry: args.opt("registry"), push: args.has("push") });
				default:
					throw new ReleaseError("usage: bun run release build web|runner|desktop|images");
			}
		case "manifest":
			return writeManifests({ sign: args.has("sign"), baseUrl: args.opt("base-url") });
		case "publish": {
			const to = args.opt("to");
			if (!to) throw new ReleaseError("usage: bun run release publish --to dir|s3|github [<where>]");
			return publish({ to, target: words[0], version: args.opt("version"), dist: args.opt("dist"), replace: args.has("replace") });
		}
		case "version":
			return versionCommand(words, { check: args.has("check"), tag: args.opt("tag") });
		case "plan":
			return plan({ publish: args.has("publish") });
		case "env": {
			const problems = releaseEnv({ check: args.has("check") });
			if (problems.length) throw new ReleaseError(problems.join("\n"));
			console.log("✓ env examples and compose files are up to date");
			return;
		}
		default:
			throw new ReleaseError("usage: bun run release check|build|manifest|publish|version|env (see scripts/release.ts)");
	}
}

try {
	await main(process.argv.slice(2));
} catch (err) {
	if (!(err instanceof ReleaseError)) throw err;
	console.error(`release: ${err.message}`);
	process.exit(1);
}
