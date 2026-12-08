/**
 * Decided before any paid minute on macOS or Windows: `bun run release plan [--publish]`, the release workflow's first
 * job. Prints the version, and whether there is anything to build: a version whose release is already published is
 * refused on a manual run (bump VERSION) and skipped on a tag push (a draft published by hand creates its tag, and
 * that run has nothing left to do). With GITHUB_OUTPUT set, writes `version`, `publish` and `build` there.
 */
import { appendFileSync } from "node:fs";
import { capture, ReleaseError } from "./common.ts";
import { readVersion } from "./version.ts";

export function plan(options: { publish: boolean }): void {
	const version = readVersion();
	const tag = process.env.GITHUB_REF_TYPE === "tag";
	const publish = tag || options.publish;
	const repo = process.env.GITHUB_REPOSITORY;
	const view = repo ? capture(["gh", "release", "view", `v${version}`, "-R", repo, "--json", "isDraft", "--jq", ".isDraft"]) : null;
	const published = view?.ok === true && view.stdout.trim() === "false";

	let build = true;
	if (published && publish) {
		if (!tag) throw new ReleaseError(`the release v${version} is already published. Bump VERSION. Nothing was built.`);
		console.log(`::notice::The release v${version} is already published; nothing to do.`);
		build = false;
	} else console.log(publish ? `Building ${version} into the draft release v${version}` : `Building ${version} (build only)`);

	const out = process.env.GITHUB_OUTPUT;
	if (out) appendFileSync(out, `version=${version}\npublish=${publish}\nbuild=${build}\n`);
}
