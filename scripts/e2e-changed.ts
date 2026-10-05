/**
 * Runs only the browser journeys (e2e/) that the changes on this branch can break.
 *
 *   bun run e2e:changed                    changes since the branch left main, plus uncommitted and new files
 *   bun run e2e:changed --base origin/main  compare with another ref (its merge-base with HEAD)
 *   bun run e2e:changed --quick             when shared infrastructure would run everything, run only the journeys
 *                                           the changes map to directly, plus smoke (the pull request runs the rest)
 *   bun run e2e:step                        the check for one work step: --base HEAD --quick
 *   bun run e2e:changed --dry-run           print what would run and why, run nothing
 *   bun run e2e:changed --list              print the map: which areas run each e2e file, and unmapped files
 *   bun run e2e:changed --no-build          do not rebuild the web app when it is older than its sources
 *   bun run e2e:changed -- <bun test args>  passed on to `bun test`
 *
 * Which files map to which journeys is e2e/coverage.ts; the logic is scripts/lib/e2e-select.ts.
 * Docs-only changes run nothing. A changed file the map does not know runs everything and is
 * printed, so the map can be fixed. `bun run e2e` still runs every file (CI on main, releases).
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { RULES } from "../e2e/coverage.ts";
import { e2eName, importClosure, quickFiles, selectE2E, uncovered, unknownTargets } from "./lib/e2e-select.ts";

const root = join(import.meta.dir, "..");
const argv = process.argv.slice(2);
const dash = argv.indexOf("--");
const args = dash === -1 ? argv : argv.slice(0, dash);
const passThrough = dash === -1 ? [] : argv.slice(dash + 1);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => {
	const i = args.indexOf(`--${name}`);
	return i > -1 ? args[i + 1] : undefined;
};

function git(...cmd: string[]): { ok: boolean; out: string } {
	const res = Bun.spawnSync(["git", "-c", `safe.directory=${root}`, ...cmd], { cwd: root, stdout: "pipe", stderr: "pipe" });
	return { ok: res.exitCode === 0, out: res.stdout.toString().trim() };
}
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

const e2eFiles = readdirSync(join(root, "e2e"))
	.map((f) => e2eName(`e2e/${f}`))
	.filter((n): n is string => !!n)
	.sort();
const imports = new Map(e2eFiles.map((name) => [name, importClosure(root, join(root, "e2e", `${name}.test.ts`))]));

// --- problems with the map itself --------------------------------------------------------------------------
const unknown = unknownTargets(RULES, e2eFiles);
if (unknown.length) {
	console.error(`e2e/coverage.ts names e2e files that do not exist: ${unknown.join(", ")}`);
	process.exit(1);
}

if (flag("list")) {
	for (const name of e2eFiles) {
		const areas = RULES.filter((r) => Array.isArray(r.run) && r.run.includes(name)).map((r) => r.why);
		console.log(`${name}\n  ${areas.length ? areas.join("\n  ") : "(no area: runs only when it changes, or with everything)"}`);
	}
	console.log(`\nRun every file: ${RULES.filter((r) => r.run === "all").map((r) => r.why).join("; ")}; and anything an e2e file imports from all of them.`);
	const tracked = lines(git("ls-files").out);
	const check = selectE2E({ changed: tracked, e2e: e2eFiles, rules: RULES, imports });
	console.log(check.unmapped.length ? `\nTracked files no rule maps (they run everything):\n  ${check.unmapped.join("\n  ")}` : "\nEvery tracked file is mapped.");
	process.exit(0);
}

// --- what changed ------------------------------------------------------------------------------------------
function baseCommit(): { sha: string; label: string } | null {
	const asked = opt("base");
	const candidates = asked ? [asked] : ["origin/main", "main"];
	for (const ref of candidates) {
		const mb = git("merge-base", "HEAD", ref);
		if (mb.ok && mb.out) return { sha: mb.out, label: ref === "HEAD" ? "HEAD" : `the merge-base of HEAD and ${ref}` };
		// A commit that is not an ancestor-sharing ref (or a shallow clone): compare with it directly.
		const direct = git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
		if (asked && direct.ok) return { sha: direct.out, label: ref };
	}
	return null;
}

const base = baseCommit();
if (!base) {
	console.log(`e2e:changed: no base to compare with (${opt("base") ?? "origin/main or main"} not found). Running every e2e file.`);
}
const changed = base
	? [...new Set([...lines(git("diff", "--name-only", "--no-renames", base.sha).out), ...lines(git("ls-files", "--others", "--exclude-standard").out)])]
	: [];
const selection = base ? selectE2E({ changed, e2e: e2eFiles, rules: RULES, imports }) : null;
const quick = flag("quick") && !!selection?.all;
const files = selection ? (flag("quick") ? quickFiles(selection, e2eFiles) : selection.files) : e2eFiles;

// --- say what will run and why -----------------------------------------------------------------------------
if (base && selection) {
	console.log(`e2e:changed: ${changed.length} changed file${changed.length === 1 ? "" : "s"} since ${base.label} (${base.sha.slice(0, 9)}), uncommitted and new files included.`);
	if (selection.unmapped.length) {
		console.log(`\nNot in e2e/coverage.ts, so everything runs (add them to the map):\n  ${selection.unmapped.join("\n  ")}`);
	}
	if (selection.everything.length) console.log(`\nEverything runs because of:\n  ${selection.everything.slice(0, 15).join("\n  ")}${selection.everything.length > 15 ? `\n  … and ${selection.everything.length - 15} more` : ""}`);
	if (quick) console.log(`\n--quick: running only the journeys the changes map to directly, plus smoke. The other ${e2eFiles.length - files.length} run in the pull request's checks (or drop --quick).`);
	if (!selection.all || quick) {
		for (const name of files) {
			const why = selection.reasons.get(name) ?? ["the smoke journey (--quick)"];
			console.log(`\n${name}\n  ${why.slice(0, 6).join("\n  ")}${why.length > 6 ? `\n  … and ${why.length - 6} more` : ""}`);
		}
	}
	if (selection.skipped.length) console.log(`\nNo browser test needed for ${selection.skipped.length} file${selection.skipped.length === 1 ? "" : "s"} (docs, unit tests, tooling).`);
	const never = uncovered(RULES, e2eFiles);
	if (never.length) console.log(`\nNote: no area in e2e/coverage.ts names ${never.join(", ")}; they run only when they change or with everything.`);
}
if (files.length === 0) {
	console.log(`\nNo e2e file to run.${opt("base") === "HEAD" && changed.length === 0 ? " Nothing is uncommitted: --base HEAD~1 checks the last commit." : ""}`);
	process.exit(0);
}
console.log(`\nRunning ${files.length === e2eFiles.length ? `all ${files.length} e2e files` : `${files.length} of ${e2eFiles.length} e2e files`}: ${files.join(", ")}`);
if (flag("dry-run")) process.exit(0);

// --- a web build at least as new as its sources -------------------------------------------------------------
function newestSource(): { path: string; mtime: number } {
	let newest = { path: "", mtime: 0 };
	const walk = (dir: string) => {
		if (!existsSync(dir)) return;
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (!entry.name.endsWith(".test.ts")) {
				const mtime = statSync(full).mtimeMs;
				if (mtime > newest.mtime) newest = { path: full, mtime };
			}
		}
	};
	for (const dir of ["apps/web/src", "apps/web/static", "packages/shared/ui", "packages/shared/src"]) walk(join(root, dir));
	for (const file of ["apps/web/vite.config.ts", "apps/web/package.json"]) {
		const full = join(root, file);
		if (existsSync(full) && statSync(full).mtimeMs > newest.mtime) newest = { path: full, mtime: statSync(full).mtimeMs };
	}
	return newest;
}
const built = join(root, "apps", "web", "build", "200.html");
if (!flag("no-build")) {
	const source = newestSource();
	const stale = !existsSync(built) || statSync(built).mtimeMs < source.mtime;
	if (stale) {
		console.log(existsSync(built) ? `\nThe web build is older than ${relative(root, source.path)}: building it again (--no-build skips this).` : "\nNo web build yet: building it.");
		const build = Bun.spawnSync(["bun", "run", "build:web"], { cwd: root, stdout: "inherit", stderr: "inherit" });
		if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
	}
}

const test = Bun.spawnSync(["bun", "test", ...files.map((name) => `./e2e/${name}.test.ts`), "--timeout", "180000", ...passThrough], { cwd: root, stdout: "inherit", stderr: "inherit", stdin: "inherit" });
process.exit(test.exitCode ?? 1);
