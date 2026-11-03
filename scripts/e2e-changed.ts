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
 *   bun run e2e:changed --all              every file (what `bun run e2e` does)
 *   bun run e2e:changed --jobs 8            how many files run at once (default: 6, or fewer with fewer CPUs; 1 = one after another)
 *   bun run e2e:changed -- <bun test args>  passed on to `bun test`; e2e/x.test.ts paths among them are the files to run
 *
 * Which files map to which journeys is e2e/coverage.ts; the logic is scripts/lib/e2e-select.ts.
 * Docs-only changes run nothing. A changed file the map does not know runs everything and is
 * printed, so the map can be fixed. `bun run e2e` still runs every file (CI on main, releases).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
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
// Files named after `--` are what runs, as with `bun test`; `--all` runs every file.
const named = passThrough.filter((a) => a.endsWith(".test.ts")).map((a) => e2eName(a.replace(/^\.\//, ""))).filter((n): n is string => !!n && e2eFiles.includes(n));
const files = flag("all") ? e2eFiles : named.length ? named : selection ? (flag("quick") ? quickFiles(selection, e2eFiles) : selection.files) : e2eFiles;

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

// Every file boots its own stack (own ports, own data dir, own browser), so files run side by side, each in its own
// `bun test` process (bun's own --parallel crashes on these files). A process is a whole stack plus Chromium:
// a few per CPU core is the limit, not the core count.
const cpus = navigator.hardwareConcurrency || 4;
const asked = Number(opt("jobs"));
const wanted = Math.max(1, Math.min(files.length, Number.isFinite(asked) && asked > 0 ? asked : Math.min(6, Math.floor(cpus / 2) || 1)));

/**
 * How many files fit under the cgroup's task limit (`pids.max`, which counts threads): one file peaks at about
 * 1,150 tasks, nearly all Chromium's (measured 2026-10-20 in a Yard box, `org.test.ts`). Past the limit no thread
 * or process can start, and Chromium's tabs die with "Target crashed". Null where there is no such limit.
 */
const TASKS_PER_FILE = 1_300;
function jobsForTaskLimit(): { fit: number; max: number; free: number } | null {
	try {
		const max = Number(readFileSync("/sys/fs/cgroup/pids.max", "utf8").trim());
		if (!Number.isFinite(max)) return null;
		const used = Number(readFileSync("/sys/fs/cgroup/pids.current", "utf8").trim()) || 0;
		return { fit: Math.max(1, Math.floor((max - used) / TASKS_PER_FILE)), max, free: max - used };
	} catch {
		return null;
	}
}
const tasks = jobsForTaskLimit();
const jobs = tasks ? Math.min(wanted, tasks.fit) : wanted;
if (jobs < wanted && tasks) {
	console.log(`
This machine allows ${tasks.max} tasks (threads included) and each file's stack and Chromium take about ${TASKS_PER_FILE}: running ${jobs} at a time instead of ${wanted}, as more would crash the browsers.`);
}
const bunArgs = ["--timeout", "180000", ...passThrough.filter((a) => !a.endsWith(".test.ts"))];
// The browsers of files that run at once share /dev/shm: each one's share decides where it keeps its shared memory
// (`smallDevShm` in e2e/harness.ts).
const env = { ...process.env, E2E_JOBS: String(jobs) };
// A crashed Chromium would leave a core dump of hundreds of MB in the checkout: no core files from these runs.
const testCommand = (testArgs: string[]) => ["sh", "-c", 'ulimit -c 0; exec "$@"', "sh", "bun", "test", ...testArgs];

if (jobs === 1) {
	const test = Bun.spawnSync(testCommand([...files.map((name) => `./e2e/${name}.test.ts`), ...bunArgs]), { cwd: root, env, stdout: "inherit", stderr: "inherit", stdin: "inherit" });
	process.exit(test.exitCode ?? 1);
}

console.log(`Running ${jobs} files at a time (--jobs 1 for one after another). Each file's output is printed when it finishes.\n`);
// The biggest files first: they are the slowest, so they should not be what is left at the end.
const queue = [...files].sort((a, b) => statSync(join(root, "e2e", `${b}.test.ts`)).size - statSync(join(root, "e2e", `${a}.test.ts`)).size);
const results: { name: string; code: number; seconds: number }[] = [];
const started = Date.now();
let runningFiles = 0;
/**
 * Before a file starts: what the box can still start now (`pids.max - pids.current`), which counts every other run
 * side by side, not only this one's. A file waits while less than its share is free, as long as another file of this
 * run is going (it frees tasks when it ends); the first one always starts.
 */
async function roomForAFile(): Promise<void> {
	let told = false;
	for (;;) {
		const now = jobsForTaskLimit();
		if (!now || runningFiles === 0 || now.free >= TASKS_PER_FILE) return;
		if (!told) console.log(`Waiting for room: the box has ${now.free} of its ${now.max} tasks free, and a file takes about ${TASKS_PER_FILE}.`);
		told = true;
		await Bun.sleep(2_000);
	}
}
async function worker(): Promise<void> {
	for (let name = queue.shift(); name; name = queue.shift()) {
		await roomForAFile();
		runningFiles++;
		const t0 = Date.now();
		const proc = Bun.spawn(testCommand([`./e2e/${name}.test.ts`, ...bunArgs]), { cwd: root, env, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
		const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		runningFiles--;
		const seconds = Math.round((Date.now() - t0) / 1000);
		results.push({ name, code, seconds });
		const tail = code === 0 ? "" : `\n${(out + err).trimEnd()}\n`;
		console.log(`${code === 0 ? "PASS" : "FAIL"} ${name} (${seconds}s) [${results.length}/${files.length}]${tail}`);
	}
}
await Promise.all(Array.from({ length: jobs }, worker));
const failed = results.filter((r) => r.code !== 0);
console.log(`\n${results.length - failed.length} of ${results.length} files passed in ${Math.round((Date.now() - started) / 1000)}s.${failed.length ? ` Failed: ${failed.map((f) => f.name).join(", ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
