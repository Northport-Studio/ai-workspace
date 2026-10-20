#!/usr/bin/env bun
// @ts-nocheck — runs inside the box image, not in any workspace tsconfig; the runner embeds it as a file.
/**
 * Puts things on the canvas from inside a box, so an agent does not copy a
 * file into a note by hand. Works in the workspace (`~/workspace`, its first
 * sheet), in another sheet of it (`~/workspace/sheets/<id>`) and in a project
 * (`~/workspace/<project>`), on that directory's own canvas.
 *
 *   yard-canvas extract <repo> <path> [--lines A-B]
 *   yard-canvas size <target> <W>[x<H>]
 *   yard-canvas group "<title>" <target>... [--into <group id>]
 *   yard-canvas move <target> <x> <y>
 *   yard-canvas connect <a> <b> [--label "<text>"]
 *   yard-canvas layout <free|grid|column|radial|tree> [--root <target>]
 *   yard-canvas tree <outline.md|file.json> [--title "<title>"]
 *   yard-canvas monitor <flw_…|cmon_…|ibrd_…|menv_…> [--title "<name>"]
 *   yard-canvas goal <gol_…> [--title "<name>"]
 *   yard-canvas spec <file.md> [--link <target>]...
 *   yard-canvas prototype <dir> [--link <target>]... [--block <id>] [--sheet <id>]
 *   yard-canvas list
 *   yard-canvas file <path|block> --folder <folder>
 *   yard-canvas place <block> --doc <doc id or title> [--after "<heading>"]
 *   yard-canvas docs
 *
 * Adds a read-only code block for a file (or some of its lines) of a
 * repository, as "Extract to canvas" does in the app: in the workspace the
 * repository at `repos/<repo>/`, linked to that repository's block; in a
 * project its own checkout at `<repo>/`. The tool only leaves a request in
 * `.yard/run/canvas/`; the runner checks it and changes the canvas
 * (`apps/runner/src/doc/canvas-requests.ts`). Prints one line of JSON:
 * `{ ok, blockId, existing }` or `{ ok: false, error }`.
 *
 * `size` gives a block a width and, optionally, a height (without one it is as
 * tall as its content). `group` gathers blocks into a new group with that
 * title, or into an existing one. Blocks are kept from covering each other:
 * when a block resized (or a new group) would cover another, it moves to the
 * nearest free place, and the answer says where (`x`, `y`, `w`, `h`,
 * `relocated`); no other block ever moves. A <target> is a block id, a note's
 * file (`canvas/<name>.md`) or the file an image or file block shows
 * (`uploads/<name>`). `move` puts a block at a place (out of its group);
 * it lands on the nearest free place when that would cover another. `connect`
 * draws a connector between two blocks, with an optional label (connecting
 * them again changes the label). `layout` lays the canvas out once and places
 * new blocks that way from then on; `tree` arranges a hierarchy from the
 * connectors (out of `--root`, or from the blocks nothing points at), or else
 * from the groups, whose members come out beside them, connected. `free`
 * goes back to placing each new block in the nearest free place. `tree`
 * makes a tree block (a collapsible outline) from a Markdown outline (headings
 * and nested lists; `[[block:<id>]](label)` and paths in items become links)
 * or from JSON; run again on the same file, it updates that block. `monitor`
 * puts one of the workspace's monitors on the canvas: a flow (`flw_…`), a cron
 * monitor (`cmon_…`), an insight board (`ibrd_…`) or an environment
 * (`menv_…`); asked again for the same id, it answers the block already there.
 * Only the id's shape is checked: a block whose monitor does not exist shows
 * as missing. `yard-canvas connect <environment block> <flow block>` sets that
 * flow's environment. `goal` puts one of the workspace's goals (`gol_…`) on
 * the canvas the same way: its status, criteria and stages, read from the API;
 * asked again for the same id, it answers the block already there. `spec` puts a spec block on the canvas with the text of
 * a Markdown file (headings, pictures, `- [ ]` checklists), connected by thin
 * lines to each `--link` block it is about; a file in `canvas/` stays the
 * block's own file, and asking again for it only adds links. `prototype` makes or
 * updates the prototype block of a folder `prototypes/<slug>/` from its manifest
 * (`prototype.json`: title, rounds, each screen's id, name, page and picture,
 * sources), connected by thin lines to each `--link` block; every page and
 * picture the manifest names must exist. `--block <id>` fills the block that
 * is already on the canvas, `--sheet <id>` puts it on that tab of the workspace
 * instead of the first. In a project the folder is in the project's directory
 * and the block is the project's. `list` prints
 * the blocks of this canvas, one JSON line each with its position and size,
 * then its connectors (`type: "edge"`), read from `.yard/canvas/` here: no
 * request is made.
 *
 * The workspace library has no canvas: `size`, `move`, `connect` and
 * `layout` are refused there. `file` files a block into a folder of the
 * workspace library (`Research/editors-compared`) and out of Uploads; a file
 * that is no block yet (`canvas/<name>.md` here, or any file of the workspace
 * such as `research/editors.md` or `uploads/chart.png`) becomes one first.
 * It prints `{ ok, blockId, folder }`. `place` shows a block in a doc (named
 * by its id or its title), at its end or, with `--after`, at the end of the
 * section under that heading: `{ ok, blockId, docId }`. `docs` prints the
 * workspace's docs (`id`, `title`, `file`) and its folders with how many blocks
 * each.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

const USAGE =
	'usage: yard-canvas extract <repo> <path> [--lines A-B] | size <target> <W>[x<H>] | group "<title>" <target>... [--into <group id>] | move <target> <x> <y> | connect <a> <b> [--label "<text>"] | layout <free|grid|column|radial|tree> [--root <target>] | tree <outline.md|file.json> [--title "<title>"] | monitor <flw_…|cmon_…|ibrd_…|menv_…> [--title "<name>"] | goal <gol_…> [--title "<name>"] | spec <file.md> [--link <target>]... | prototype <dir> [--link <target>]... [--block <id>] [--sheet <id>] | list | file <path|block> --folder <folder> | place <block> --doc <doc> [--after "<heading>"] | docs';

const args = process.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i > -1 ? args[i + 1] : undefined;
};
const VALUED = new Set(["--lines", "--into", "--label", "--root", "--title", "--link", "--block", "--sheet", "--folder", "--doc", "--after"]);
/** Every value of a flag that may be given more than once (`--link a --link b`). */
const flags = (name: string) => args.flatMap((a, i) => (a === name && args[i + 1] !== undefined ? [args[i + 1]] : []));
// A negative coordinate (`move <id> -200 40`) is a value, not a flag.
const positional = args.filter((a, i) => (!a.startsWith("--") || /^-\d/.test(a)) && !VALUED.has(args[i - 1]));

function fail(message: string): never {
	console.log(JSON.stringify({ ok: false, error: message }));
	process.exit(1);
}

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();

/**
 * The directory whose canvas this changes: the nearest one up from here that is the workspace (`repos/` and
 * `.yard/`), a sheet of it (`sheets/<id>/` with `.yard/`) or a project (`spec.md` and `.yard/`). Sheets and projects
 * sit inside the workspace, so they are found first.
 */
function canvasRoot(): { dir: string; kind: "workspace" | "sheet" | "project"; workspace: string } | null {
	let dir = resolve(process.cwd());
	for (;;) {
		if (isDir(join(dir, ".yard"))) {
			if (isDir(join(dir, "repos"))) return { dir, kind: "workspace", workspace: dir };
			const parent = dirname(dir);
			if (/^sht_[0-9a-z]{26}$/.test(dir.slice(parent.length + 1)) && parent.endsWith("/sheets") && isDir(join(dirname(parent), "repos"))) return { dir, kind: "sheet", workspace: dirname(parent) };
			if (existsSync(join(dir, "spec.md"))) return { dir, kind: "project", workspace: dirname(dir) };
		}
		const up = dirname(dir);
		if (up === dir) return null;
		dir = up;
	}
}

const root = canvasRoot();
if (!root) fail("run this from the workspace (~/workspace), a sheet of it (~/workspace/sheets/<id>) or a project directory in it");

/** Where repositories are checked out here, and the names of those there are. */
const onWorkspace = root.kind !== "project";
const reposDir = onWorkspace ? join(root.workspace, "repos") : root.dir;
const repoNames = () => readdirSync(reposDir).filter((name) => isDir(join(reposDir, name)) && (onWorkspace || existsSync(join(reposDir, name, ".git"))));

/** Leaves a request for the runner and prints its answer. `canvasDir`: another canvas of this workspace (a tab named with `--sheet`). */
async function send(request: Record<string, unknown>, canvasDir: string = root.dir): Promise<never> {
	const dir = join(canvasDir, ".yard", "run", "canvas");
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
	const where = onWorkspace ? "the directory name under repos/" : "the repository's directory in this project";
	if (!repo || !rawPath) fail(`usage: yard-canvas extract <repo> <path> [--lines A-B]   (<repo> is ${where})`);
	if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo) || repo === "." || repo === ".." || !repoNames().includes(repo)) {
		fail(`no repository ${repo} ${onWorkspace ? "under repos/" : "in this project"}. There: ${repoNames().join(", ") || "none"}`);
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

async function size(): Promise<never> {
	const [, target, dims] = positional;
	const m = /^(\d+)(?:x(\d+))?$/.exec(dims ?? "");
	if (!target || !m) fail("usage: yard-canvas size <target> <W>[x<H>]   (e.g. canvas/design.md 520x480; without a height it is as tall as its content; it moves to free space if it would cover another block)");
	return send({ op: "size", target, w: Number(m[1]), h: m[2] ? Number(m[2]) : undefined });
}

async function group(): Promise<never> {
	const [, title, ...targets] = positional;
	if (!title || targets.length === 0) fail('usage: yard-canvas group "<title>" <target>... [--into <group id>]');
	return send({ op: "group", title, targets, into: flag("--into") });
}

async function move(): Promise<never> {
	const [, target, x, y] = positional;
	if (!target || !/^-?\d+$/.test(x ?? "") || !/^-?\d+$/.test(y ?? "")) fail("usage: yard-canvas move <target> <x> <y>   (canvas coordinates, as `list` prints them; it lands on the nearest free place if it would cover another block)");
	return send({ op: "move", target, x: Number(x), y: Number(y) });
}

async function connect(): Promise<never> {
	const [, from, to] = positional;
	if (!from || !to) fail('usage: yard-canvas connect <a> <b> [--label "<text>"]');
	return send({ op: "connect", from, to, label: flag("--label") });
}

const LAYOUTS = ["free", "grid", "column", "radial", "tree"];
async function layout(): Promise<never> {
	const [, kind] = positional;
	if (!LAYOUTS.includes(kind)) fail(`usage: yard-canvas layout <${LAYOUTS.join("|")}> [--root <target>]`);
	const root = flag("--root");
	if (root && kind !== "tree") fail("--root is for the tree layout");
	return send({ op: "layout", layout: kind, root });
}

async function tree(): Promise<never> {
	const [, file] = positional;
	if (!file) fail('usage: yard-canvas tree <outline.md|file.json> [--title "<title>"]   (headings and nested lists become branches; [[block:<id>]](label) and paths in items become links)');
	const abs = resolve(process.cwd(), file);
	if (!existsSync(abs) || !statSync(abs).isFile()) fail(`${file} is not a file`);
	// What the runner reads is the path inside this canvas's directory.
	const rel = abs.startsWith(`${root.dir}/`) ? abs.slice(root.dir.length + 1) : null;
	if (!rel || rel.split("/").some((part) => part === "" || part === "." || part === "..")) fail(`${file} must be inside ${root.dir}`);
	return send({ op: "tree", source: rel, title: flag("--title") });
}

const MONITOR_ID = /^(flw|cmon|ibrd|menv)_[0-9a-z]{6,40}$/;
async function monitor(): Promise<never> {
	const [, id] = positional;
	if (!id) fail('usage: yard-canvas monitor <flw_…|cmon_…|ibrd_…|menv_…> [--title "<name>"]   (a flow, cron monitor, insight board or environment of this workspace; `yard-canvas connect <environment block> <flow block>` sets the flow\'s environment)');
	if (!MONITOR_ID.test(id)) fail(`${id} is not a monitor id: it starts with flw_ (a flow), cmon_ (a cron monitor), ibrd_ (an insight board) or menv_ (an environment), then 6 to 40 lowercase letters and digits`);
	const title = flag("--title");
	if (title !== undefined && (title.trim() === "" || title.trim().length > 200)) fail("--title must be 1 to 200 characters");
	return send({ op: "monitor", id, title: title?.trim() });
}

const GOAL_ID = /^gol_[0-9a-z]{6,40}$/;
async function goal(): Promise<never> {
	const [, id] = positional;
	if (!id) fail('usage: yard-canvas goal <gol_…> [--title "<name>"]   (a goal of this workspace: its status, criteria and stages, with Pause, Preview and "Open the goal")');
	if (!GOAL_ID.test(id)) fail(`${id} is not a goal id: it starts with gol_, then 6 to 40 lowercase letters and digits`);
	const title = flag("--title");
	if (title !== undefined && (title.trim() === "" || title.trim().length > 200)) fail("--title must be 1 to 200 characters");
	return send({ op: "goal", id, title: title?.trim() });
}

async function spec(): Promise<never> {
	const [, file] = positional;
	if (!file) fail("usage: yard-canvas spec <file.md> [--link <target>]...   (a Markdown file of this canvas's directory, best in canvas/; each --link is a block the spec is about: its id, a note's file or the file it shows)");
	const abs = resolve(process.cwd(), file);
	if (!existsSync(abs) || !statSync(abs).isFile()) fail(`${file} is not a file`);
	const rel = abs.startsWith(`${root.dir}/`) ? abs.slice(root.dir.length + 1) : null;
	if (!rel || rel.split("/").some((part) => part === "" || part === "." || part === "..")) fail(`${file} must be inside ${root.dir}`);
	if (!/\.md$/i.test(rel)) fail(`${file} is not a Markdown file`);
	const links = flags("--link");
	if (links.length > 40) fail("a spec links 40 blocks at most");
	return send({ op: "spec", source: rel, links });
}

/**
 * `prototype <dir>`: the folder is `prototypes/<slug>` in the workspace directory (whatever tab the block is on), or in
 * the project's directory in a project. Its manifest is read here first, so a mistake in it is said at once.
 */
async function prototype(): Promise<never> {
	const [, given] = positional;
	const usage = "usage: yard-canvas prototype <dir> [--link <target>]... [--block <id>] [--sheet <id>]   (<dir> is prototypes/<slug>, holding prototype.json and round-<n>/; --block fills the prototype block already on the canvas; --sheet names the tab it is on when that is not the first)";
	if (!given) fail(usage);
	// Files of every tab are in the workspace directory; a project has its own.
	const filesRoot = root.kind === "project" ? root.dir : root.workspace;
	let abs = resolve(process.cwd(), given);
	if (!isDir(abs) && isDir(join(filesRoot, given))) abs = join(filesRoot, given);
	if (!isDir(abs)) fail(`${given} is not a folder`);
	const rel = abs.startsWith(`${filesRoot}/`) ? abs.slice(filesRoot.length + 1).replace(/\/+$/, "") : null;
	if (!rel || !/^prototypes\/[a-z0-9][a-z0-9-]{0,62}$/.test(rel)) fail(`a prototype's folder is prototypes/<slug> in ${filesRoot} (lowercase letters, digits and dashes), not ${given}`);
	const manifestFile = join(abs, "prototype.json");
	if (!existsSync(manifestFile)) fail(`${rel}/prototype.json is missing: write the manifest first ({ "title", "rounds": [{ "round": 1, "screens": [{ "id", "name", "page", "image" }] }], "sources": { "files", "urls", "blocks" } })`);
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
	} catch {
		fail(`${rel}/prototype.json is not valid JSON`);
	}
	if (!manifest || typeof manifest.title !== "string" || !Array.isArray(manifest.rounds) || manifest.rounds.length === 0) fail(`${rel}/prototype.json needs a "title" and "rounds" (each { "round": <n>, "screens": [{ "id", "name", "page", "image" }] })`);
	// Every page and picture it names must be there: the block shows them.
	const missing = [];
	for (const round of manifest.rounds) for (const screen of Array.isArray(round?.screens) ? round.screens : []) for (const key of ["page", "image", "phone"]) if (typeof screen?.[key] === "string" && !existsSync(join(abs, screen[key]))) missing.push(screen[key]);
	if (missing.length) fail(`missing in ${rel}/: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ` and ${missing.length - 8} more` : ""}. Paths in the manifest are relative to the prototype's folder, e.g. round-1/shots/library.png`);
	const links = flags("--link");
	if (links.length > 40) fail("a prototype links 40 blocks at most");
	const block = flag("--block");
	if (block !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(block)) fail(`${block} is not a block id`);
	const sheet = flag("--sheet");
	let canvasDir = root.dir;
	if (sheet !== undefined) {
		if (root.kind === "project") fail("--sheet is for the workspace's tabs: a project has one canvas");
		if (!/^sht_[0-9a-z]{26}$/.test(sheet)) fail(`${sheet} is not a tab id (sht_…)`);
		canvasDir = join(root.workspace, "sheets", sheet);
		if (!isDir(join(canvasDir, ".yard"))) fail(`there is no tab ${sheet} in this workspace`);
	}
	return send({ op: "prototype", dir: rel, links, ...(block ? { block } : {}) }, canvasDir);
}

const FOLDER = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[A-Za-z0-9][A-Za-z0-9 ._-]{0,60}(?:\/[A-Za-z0-9][A-Za-z0-9 ._-]{0,60}){0,5}$/;
const BLOCK_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A target as the runner reads it: a block id as given; a note of this canvas's `canvas/` as a path from this
 * directory; any other file as a path from the workspace home, where the workspace's files are.
 */
function targetOf(given: string): string {
	if (BLOCK_ID.test(given) && !existsSync(resolve(process.cwd(), given))) return given;
	const abs = resolve(process.cwd(), given);
	const filesRoot = root.kind === "project" ? root.dir : root.workspace;
	if (!existsSync(abs)) {
		// Already a path from the task directory or the workspace home (`canvas/x.md`, `uploads/x.png`).
		if (existsSync(join(root.dir, given)) || existsSync(join(filesRoot, given))) return given.replace(/^\.\//, "");
		fail(`${given} is not a file or a block id`);
	}
	if (!statSync(abs).isFile()) fail(`${given} is not a file`);
	const inBoard = abs.startsWith(`${root.dir}/`) ? abs.slice(root.dir.length + 1) : null;
	if (inBoard && /^canvas\/[^/]+\.md$/.test(inBoard)) return inBoard;
	const rel = abs.startsWith(`${filesRoot}/`) ? abs.slice(filesRoot.length + 1) : null;
	if (!rel || rel.split("/").some((part) => part === "" || part === "." || part === "..")) fail(`${given} must be inside ${filesRoot}`);
	return rel;
}

async function file(): Promise<never> {
	const [, given] = positional;
	const folder = flag("--folder");
	if (!given || !folder) fail("usage: yard-canvas file <path|block> --folder <folder>   (a folder of the workspace library, e.g. Research/editors-compared; a file that is no block yet becomes one)");
	if (!FOLDER.test(folder)) fail(`${folder} is not a folder name: letters, digits, spaces, dots, dashes and underscores, up to six levels joined by /`);
	return send({ op: "file", target: targetOf(given), folder });
}

async function place(): Promise<never> {
	const [, given] = positional;
	const doc = flag("--doc");
	if (!given || !doc) fail('usage: yard-canvas place <block> --doc <doc id or title> [--after "<heading>"]   (yard-canvas docs lists the docs)');
	const after = flag("--after");
	if (after !== undefined && (after.trim() === "" || after.length > 200)) fail("--after must be a heading of the doc");
	return send({ op: "place", target: targetOf(given), doc, ...(after ? { after } : {}) });
}

/** `docs`: one line of JSON, `{ ok, docs: [{ id, title, file }], folders: [{ folder, count }] }`. */
async function docs(): Promise<never> {
	return send({ op: "docs" });
}

/**
 * About how tall a block without a height is drawn, as the runner guesses it when it places blocks
 * (`heightOf`, `noteHeightFor`, `codeHeightFor` in packages/shared/src/canvas/ops.ts).
 */
function estimatedHeight(block): number {
	if (block.type === "code") {
		const lines = block.from === undefined ? 8 : Math.min(8, Math.max(1, (block.to ?? block.from) - block.from + 1));
		return 90 + lines * 16;
	}
	if (block.type !== "note") return { image: 200, repo: 140, link: 90, file: 90, chatlog: 110, setup: 220, flow: 300, cron: 200, insight: 220, environment: 220, goal: 260 }[block.type] ?? 160;
	let text = "";
	try {
		text = readFileSync(join(root.dir, block.file ?? `canvas/${block.id}.md`), "utf8");
	} catch {
		return 220;
	}
	const perLine = Math.max(16, Math.floor((block.w - 28) / 7));
	let height = 40;
	let fenced = false;
	for (const raw of text.split("\n")) {
		const line = raw.trimEnd();
		if (line.startsWith("```")) {
			fenced = !fenced;
			height += 18;
		} else if (fenced) height += 18;
		else if (/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(line)) height += Math.round((block.w - 28) * 0.6) + 8;
		else if (/^#{1,6}\s/.test(line)) height += 30;
		else if (line === "") height += 6;
		else height += 20 * Math.ceil(line.length / perLine);
	}
	return height;
}

/** The blocks of this canvas as their metadata files say, one JSON line each; `estimated` when the height is a guess (the block sizes itself). */
function list(): never {
	const dir = join(root.dir, ".yard", "canvas");
	const names = isDir(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
	for (const name of names.sort()) {
		let block;
		try {
			block = JSON.parse(readFileSync(join(dir, name), "utf8"));
		} catch {
			continue;
		}
		if (!block || typeof block.id !== "string" || block.type === "container") continue;
		const what = block.type === "note" || block.type === "spec" ? { title: block.title, file: block.file ?? `canvas/${block.id}.md`, ...(block.slug ? { project: block.slug } : {}) } : block.type === "code" ? { path: block.path, repo: block.repo } : block.type === "prototype" ? { title: block.title, dir: block.dir, round: block.round, screens: (block.screens ?? []).length } : block.file ? { title: block.title, file: block.file } : block.monitorId || block.environmentId ? { title: block.title, monitorId: block.monitorId ?? block.environmentId } : block.goalId ? { title: block.title, goalId: block.goalId } : { title: block.title };
		const size = block.h === undefined ? { h: estimatedHeight(block), estimated: true } : { h: block.h };
		console.log(JSON.stringify({ id: block.id, type: block.type, ...what, parent: block.parent, x: block.x, y: block.y, w: block.w, ...size }));
	}
	let edges = [];
	try {
		edges = JSON.parse(readFileSync(join(dir, "edges.json"), "utf8"));
	} catch {
		// No connectors yet.
	}
	for (const edge of Array.isArray(edges) ? edges : []) console.log(JSON.stringify({ id: edge.id, type: "edge", from: edge.from, to: edge.to, label: edge.label }));
	process.exit(0);
}

switch (positional[0]) {
	case "extract":
		await extract();
		break;
	case "size":
		await size();
		break;
	case "group":
		await group();
		break;
	case "move":
		await move();
		break;
	case "connect":
		await connect();
		break;
	case "layout":
		await layout();
		break;
	case "tree":
		await tree();
		break;
	case "monitor":
		await monitor();
		break;
	case "goal":
		await goal();
		break;
	case "spec":
		await spec();
		break;
	case "prototype":
		await prototype();
		break;
	case "list":
		list();
		break;
	case "file":
		await file();
		break;
	case "place":
		await place();
		break;
	case "docs":
		await docs();
		break;
	default:
		fail(USAGE);
}
