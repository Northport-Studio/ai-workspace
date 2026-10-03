#!/usr/bin/env bun
// @ts-nocheck — runs inside the box image, not in any workspace tsconfig; the runner embeds it as a file.
/**
 * Puts things on the workspace canvas from inside a box, so an agent does not
 * copy a file into a note by hand.
 *
 *   yard-canvas extract <repo> <path> [--lines A-B]
 *
 * Adds a read-only code block for a file (or some of its lines) of the
 * repository at `repos/<repo>/`, linked to that repository's block, as
 * "Extract to canvas" does in the app. The tool only leaves a request in
 * `.yard/run/canvas/`; the runner checks it and changes the canvas
 * (`apps/runner/src/doc/canvas-requests.ts`). Prints one line of JSON:
 * `{ ok, blockId, existing }` or `{ ok: false, error }`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

const args = process.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i > -1 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--lines");

function fail(message: string): never {
	console.log(JSON.stringify({ ok: false, error: message }));
	process.exit(1);
}

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();

/** The workspace directory: the nearest one up from here with `repos/` and `.yard/`. */
function workspaceRoot(): string | null {
	let dir = resolve(process.cwd());
	for (;;) {
		if (isDir(join(dir, "repos")) && isDir(join(dir, ".yard"))) return dir;
		const up = dirname(dir);
		if (up === dir) return null;
		dir = up;
	}
}

const [mode, repo, rawPath] = positional;
if (mode !== "extract" || !repo || !rawPath) fail("usage: yard-canvas extract <repo> <path> [--lines A-B]   (<repo> is the directory name under repos/)");

const root = workspaceRoot();
if (!root) fail("run this from the workspace (~/workspace); projects cannot extract yet");
const repos = join(root, "repos");
if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo) || !isDir(join(repos, repo))) {
	const known = readdirSync(repos).filter((name) => isDir(join(repos, name)));
	fail(`no repository ${repo} under repos/. There: ${known.join(", ") || "none"}`);
}

// Accept `repos/<repo>/…`, `./…` and the like: what is stored is the path inside the repository.
let path = rawPath.replace(/^\.\//, "");
for (const prefix of [`repos/${repo}/`, `${repo}/`]) if (path.startsWith(prefix) && !existsSync(join(repos, repo, path))) path = path.slice(prefix.length);
path = path.replace(/^\/+/, "");
if (path.split("/").some((part) => part === "" || part === "." || part === "..")) fail(`not a path inside the repository: ${rawPath}`);
const file = join(repos, repo, path);
if (!existsSync(file) || !statSync(file).isFile()) fail(`${path} is not a file in ${repo}`);

let from: number | undefined;
let to: number | undefined;
const lines = flag("--lines");
if (lines !== undefined) {
	const m = /^(\d+)(?:-(\d+))?$/.exec(lines);
	if (!m) fail("--lines must look like 10-40 or 12");
	from = Number(m[1]);
	to = m[2] ? Number(m[2]) : from;
	if (from < 1 || to < from) fail("--lines must be a range from 1 upwards, e.g. 10-40");
}

const dir = join(root, ".yard", "run", "canvas");
mkdirSync(dir, { recursive: true });
const id = `${Date.now()}-${randomBytes(4).toString("hex")}`;
// Written aside, then renamed: the runner never reads half a request.
const tmp = join(dir, `.${id}.tmp`);
writeFileSync(tmp, JSON.stringify({ op: "extract", repo, path, from, to }));
renameSync(tmp, join(dir, `${id}.json`));

const resultFile = join(dir, `${id}.result.json`);
const until = Date.now() + 8_000;
while (Date.now() < until) {
	if (existsSync(resultFile)) {
		let result;
		try {
			result = JSON.parse(readFileSync(resultFile, "utf8"));
		} catch {
			await Bun.sleep(100);
			continue;
		}
		rmSync(resultFile, { force: true });
		console.log(JSON.stringify(result));
		process.exit(result.ok ? 0 : 1);
	}
	await Bun.sleep(250);
}
console.log(JSON.stringify({ ok: true, queued: true, note: "the runner will add it to the canvas shortly" }));
