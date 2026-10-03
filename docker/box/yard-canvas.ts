#!/usr/bin/env bun
// @ts-nocheck — runs inside the box image, not in any workspace tsconfig; the runner embeds it as a file.
/**
 * Puts things on the canvas from inside a box, so an agent does not copy a
 * file into a note by hand. Works in the workspace (`~/workspace`) and in a
 * project (`~/workspace/<project>`), on that directory's own canvas.
 *
 *   yard-canvas extract <repo> <path> [--lines A-B]
 *
 * Adds a read-only code block for a file (or some of its lines) of a
 * repository, as "Extract to canvas" does in the app: in the workspace the
 * repository at `repos/<repo>/`, linked to that repository's block; in a
 * project its own checkout at `<repo>/`. The tool only leaves a request in
 * `.yard/run/canvas/`; the runner checks it and changes the canvas
 * (`apps/runner/src/doc/canvas-requests.ts`). Prints one line of JSON:
 * `{ ok, blockId, existing }` or `{ ok: false, error }`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

const USAGE = "usage: yard-canvas extract <repo> <path> [--lines A-B]";

const args = process.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i > -1 ? args[i + 1] : undefined;
};
const VALUED = new Set(["--lines"]);
const positional = args.filter((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1]));

function fail(message: string): never {
	console.log(JSON.stringify({ ok: false, error: message }));
	process.exit(1);
}

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();

/**
 * The directory whose canvas this changes: the nearest one up from here that is the workspace (`repos/` and
 * `.yard/`) or a project (`spec.md` and `.yard/`). A project sits inside the workspace, so it is found first.
 */
function canvasRoot(): { dir: string; kind: "workspace" | "project" } | null {
	let dir = resolve(process.cwd());
	for (;;) {
		if (isDir(join(dir, ".yard"))) {
			if (isDir(join(dir, "repos"))) return { dir, kind: "workspace" };
			if (existsSync(join(dir, "spec.md"))) return { dir, kind: "project" };
		}
		const up = dirname(dir);
		if (up === dir) return null;
		dir = up;
	}
}

const root = canvasRoot();
if (!root) fail("run this from the workspace (~/workspace) or a project directory in it");

/** Where repositories are checked out here, and the names of those there are. */
const reposDir = root.kind === "workspace" ? join(root.dir, "repos") : root.dir;
const repoNames = () => readdirSync(reposDir).filter((name) => isDir(join(reposDir, name)) && (root.kind === "workspace" || existsSync(join(reposDir, name, ".git"))));

/** Leaves a request for the runner and prints its answer. */
async function send(request: Record<string, unknown>): Promise<never> {
	const dir = join(root.dir, ".yard", "run", "canvas");
	mkdirSync(dir, { recursive: true });
	const id = `${Date.now()}-${randomBytes(4).toString("hex")}`;
	// Written aside, then renamed: the runner never reads half a request.
	const tmp = join(dir, `.${id}.tmp`);
	writeFileSync(tmp, JSON.stringify(request));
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
	console.log(JSON.stringify({ ok: true, queued: true, note: "the runner will change the canvas shortly" }));
	process.exit(0);
}

async function extract(): Promise<never> {
	const [, repo, rawPath] = positional;
	const where = root.kind === "workspace" ? "the directory name under repos/" : "the repository's directory in this project";
	if (!repo || !rawPath) fail(`usage: yard-canvas extract <repo> <path> [--lines A-B]   (<repo> is ${where})`);
	if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo) || repo === "." || repo === ".." || !repoNames().includes(repo)) {
		fail(`no repository ${repo} ${root.kind === "workspace" ? "under repos/" : "in this project"}. There: ${repoNames().join(", ") || "none"}`);
	}

	// Accept `repos/<repo>/…`, `./…` and the like: what is stored is the path inside the repository.
	let path = rawPath.replace(/^\.\//, "");
	for (const prefix of [`repos/${repo}/`, `${repo}/`]) if (path.startsWith(prefix) && !existsSync(join(reposDir, repo, path))) path = path.slice(prefix.length);
	path = path.replace(/^\/+/, "");
	if (path.split("/").some((part) => part === "" || part === "." || part === "..")) fail(`not a path inside the repository: ${rawPath}`);
	const file = join(reposDir, repo, path);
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
	return send({ op: "extract", repo, path, from, to });
}

switch (positional[0]) {
	case "extract":
		await extract();
		break;
	default:
		fail(USAGE);
}
