/**
 * One version for the runner and Yard for desktop, in the root `VERSION` file. `apps/runner/src/version.ts` and the
 * `version` of `apps/desktop/src-tauri/tauri.conf.json` are generated from it, and a release is tagged `v<version>`.
 *
 *   bun run release version              print it
 *   bun run release version set 0.67.0   change it, and the generated files with it
 *   bun run release version --check      fail when a generated file does not match (part of `bun run check`)
 *   bun run release version --tag v0.67.0  fail unless the tag is this version's (the release workflow)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ReleaseError, root } from "./common.ts";

const VERSION_FILE = join(root, "VERSION");
const RUNNER_TS = join(root, "apps/runner/src/version.ts");
const TAURI_CONF = join(root, "apps/desktop/src-tauri/tauri.conf.json");

/** MAJOR.MINOR.PATCH only: Windows installers (MSI) take no pre-release part. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function readVersion(): string {
	const v = readFileSync(VERSION_FILE, "utf8").trim();
	if (!SEMVER.test(v)) throw new ReleaseError(`VERSION holds "${v}", not MAJOR.MINOR.PATCH`);
	return v;
}

/** The whole of apps/runner/src/version.ts (one line, so a version change is a one-line diff). */
const runnerTs = (v: string) => `export const RUNNER_VERSION = "${v}";\n`;

/** tauri.conf.json with its top-level `version` replaced, the rest of the file as it is. */
function tauriConf(text: string, v: string): string {
	const next = text.replace(/^(\s{2}"version":\s*")[^"]*(")/m, `$1${v}$2`);
	if (next === text && JSON.parse(text).version !== v) throw new ReleaseError(`no top-level "version" in ${TAURI_CONF}`);
	return next;
}

/** The generated files that do not match VERSION. */
export function versionDrift(v = readVersion()): string[] {
	const out: string[] = [];
	if (readFileSync(RUNNER_TS, "utf8") !== runnerTs(v)) out.push("apps/runner/src/version.ts");
	if (JSON.parse(readFileSync(TAURI_CONF, "utf8")).version !== v) out.push("apps/desktop/src-tauri/tauri.conf.json");
	return out;
}

/** Writes VERSION (when given) and the files generated from it. */
export function writeVersion(v?: string): string {
	if (v !== undefined) {
		const bare = v.replace(/^v/, "");
		if (!SEMVER.test(bare)) throw new ReleaseError(`${v} is not MAJOR.MINOR.PATCH (e.g. 0.67.0)`);
		writeFileSync(VERSION_FILE, `${bare}\n`);
	}
	const version = readVersion();
	writeFileSync(RUNNER_TS, runnerTs(version));
	writeFileSync(TAURI_CONF, tauriConf(readFileSync(TAURI_CONF, "utf8"), version));
	return version;
}

export function versionCommand(words: string[], options: { check: boolean; tag?: string }): void {
	if (words[0] === "set") {
		if (!words[1]) throw new ReleaseError("usage: bun run release version set <MAJOR.MINOR.PATCH>");
		console.log(`version ${writeVersion(words[1])}: VERSION, apps/runner/src/version.ts and tauri.conf.json`);
		return;
	}
	if (words[0] === "write") {
		console.log(`version ${writeVersion()}: apps/runner/src/version.ts and tauri.conf.json`);
		return;
	}
	const v = readVersion();
	if (options.tag !== undefined && options.tag !== `v${v}`) throw new ReleaseError(`the tag ${options.tag} is not v${v}, the version in VERSION`);
	if (options.check) {
		const drift = versionDrift(v);
		if (drift.length) throw new ReleaseError(`${drift.join(" and ")} ${drift.length > 1 ? "do" : "does"} not match VERSION (${v}): run bun run release version write`);
		return;
	}
	if (options.tag === undefined) console.log(v);
}
