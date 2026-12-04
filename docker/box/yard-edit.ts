/**
 * `yard edit`: checked edits to many files in one call, for agents in a box. Each block replaces literal text in a
 * file; every block must match (exactly once, or at least once with `--all`) before any file is written, so a
 * mismatch never leaves half an edit behind. No dependencies and no network: `yard.ts` hands it its arguments before
 * it looks for a box session.
 *
 *   yard edit <<'EOF'
 *   <<<<edit apps/web/src/a.ts
 *   old text
 *   ====edit
 *   new text
 *   >>>>edit
 *   <<<<edit --all apps/** /*.ts
 *   oldName
 *   ====edit
 *   newName
 *   >>>>edit
 *   EOF
 */
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const EDIT_USAGE = `usage: yard edit [--file <path>]   (blocks on stdin, or in <path>)

  <<<<edit <path>            one file; the old text must match exactly once
  <<<<edit --all <path|glob> every match, in every file the glob names (not .git or node_modules); at least one
  old text
  ====edit
  new text
  >>>>edit

Text is literal (no regular expressions). Blocks apply in order, and nothing is written unless every block matches.
Paths are relative to the working directory. A new file is your write tool's job, not this one's.`;

const OPEN = "<<<<edit";
const MID = "====edit";
const CLOSE = ">>>>edit";

export type EditBlock = { path: string; all: boolean; old: string; new: string; line: number };
export type FileReport = { path: string; edits: number; added: number; removed: number };
export type EditResult = { ok: true; files: FileReport[] } | { ok: false; errors: string[] };

/** The blocks of an edit request, or the reasons it cannot be read. `line` is where a block starts in the request. */
export function parseEdits(text: string): { blocks: EditBlock[]; errors: string[] } {
	const lines = text.replace(/\r\n/g, "\n").split("\n");
	const blocks: EditBlock[] = [];
	const errors: string[] = [];
	let i = 0;
	while (i < lines.length) {
		const head = lines[i]!;
		if (!head.trim()) {
			i++;
			continue;
		}
		if (!head.startsWith(OPEN)) {
			errors.push(`line ${i + 1}: expected "${OPEN} <path>", found ${JSON.stringify(head.slice(0, 60))}`);
			break;
		}
		const start = i + 1;
		let spec = head.slice(OPEN.length).trim();
		const all = spec === "--all" || spec.startsWith("--all ");
		if (all) spec = spec.slice("--all".length).trim();
		const mid = lines.indexOf(MID, i + 1);
		const close = mid === -1 ? -1 : lines.indexOf(CLOSE, mid + 1);
		const next = lines.findIndex((l, n) => n > i && l.startsWith(OPEN));
		if (mid === -1 || close === -1 || (next !== -1 && next < close)) {
			errors.push(`line ${start}: block is not closed (it needs a "${MID}" line and then a "${CLOSE}" line)`);
			break;
		}
		if (!spec) errors.push(`line ${start}: no path after "${OPEN}"`);
		const old = lines.slice(i + 1, mid).join("\n");
		if (!old) errors.push(`line ${start}: the old text is empty (a new file is your write tool's job)`);
		blocks.push({ path: spec, all, old, new: lines.slice(mid + 1, close).join("\n"), line: start });
		i = close + 1;
	}
	if (!blocks.length && !errors.length) errors.push("no edit blocks given");
	return { blocks, errors };
}

const isGlob = (path: string) => /[*?[{]/.test(path);
const SKIPPED = /(^|\/)(\.git|node_modules)(\/|$)/;
const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

function positions(text: string, needle: string): number[] {
	const found: number[] = [];
	for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) found.push(at);
	return found;
}

/** Lines of `text` that equal the old text's first non-blank line apart from whitespace: where a near miss is. */
function nearMisses(text: string, old: string): number[] {
	const first = squash(old.split("\n").find((l) => l.trim()) ?? "");
	if (!first) return [];
	return text
		.split("\n")
		.flatMap((l, n) => (squash(l) === first ? [n + 1] : []))
		.slice(0, 3);
}

/** Works out every block against the files in memory; writes nothing. */
export function planEdits(blocks: EditBlock[], cwd: string): { contents: Map<string, string>; reports: Map<string, FileReport>; errors: string[] } {
	const contents = new Map<string, string>();
	const reports = new Map<string, FileReport>();
	const errors: string[] = [];
	const load = (path: string): string | null => {
		if (contents.has(path)) return contents.get(path)!;
		try {
			if (!statSync(resolve(cwd, path)).isFile()) return null;
			const text = readFileSync(resolve(cwd, path), "utf8");
			contents.set(path, text);
			return text;
		} catch {
			return null;
		}
	};
	for (const [n, block] of blocks.entries()) {
		const label = `block ${n + 1} (line ${block.line})`;
		const paths = block.all && isGlob(block.path) ? [...new Bun.Glob(block.path).scanSync({ cwd, onlyFiles: true })].filter((p) => !SKIPPED.test(p)).sort() : [block.path];
		if (!paths.length) {
			errors.push(`${block.path}: ${label}: no file matches`);
			continue;
		}
		let matched = 0;
		const before = errors.length;
		for (const path of paths) {
			const text = load(path);
			if (text === null) {
				errors.push(`${path}: ${label}: no such file (use your write tool for a new file)`);
				continue;
			}
			// A file with CRLF line endings keeps them: the blocks are written with plain newlines.
			const eol = text.includes("\r\n") ? "\r\n" : "\n";
			const old = block.old.replace(/\n/g, eol);
			const found = positions(text, old);
			if (!block.all && found.length !== 1) {
				if (!found.length) {
					const near = nearMisses(text.replace(/\r\n/g, "\n"), block.old);
					errors.push(`${path}: ${label}: old text not found${near.length ? `; line ${near.join(", ")} matches its first line apart from whitespace` : ""}`);
				} else {
					errors.push(`${path}: ${label}: old text matches ${found.length} times (lines ${found.map((at) => lineAt(text, at)).join(", ")}); add surrounding lines to make it unique, or use --all`);
				}
				continue;
			}
			if (!found.length) continue;
			matched += found.length;
			contents.set(path, text.split(old).join(block.new.replace(/\n/g, eol)));
			const report = reports.get(path) ?? { path, edits: 0, added: 0, removed: 0 };
			report.edits += found.length;
			report.removed += found.length * block.old.split("\n").length;
			report.added += found.length * (block.new === "" ? 0 : block.new.split("\n").length);
			reports.set(path, report);
		}
		if (block.all && !matched && errors.length === before) errors.push(`${block.path}: ${label}: --all found no match`);
	}
	return { contents, reports, errors };
}

/** Writes `text` over `path` through a temp file and a rename, keeping the file's mode; a symlink's target is written. */
function writeOver(path: string, text: string): void {
	const target = lstatSync(path).isSymbolicLink() ? realpathSync(path) : path;
	const temp = join(dirname(target), `.${basename(target)}.yard-edit-${process.pid}`);
	try {
		writeFileSync(temp, text, { mode: statSync(target).mode & 0o7777 });
		renameSync(temp, target);
	} catch (err) {
		rmSync(temp, { force: true });
		throw err;
	}
}

/** Applies the blocks: all of them, or (on any error) none. */
export function applyEdits(blocks: EditBlock[], cwd: string): EditResult {
	const { contents, reports, errors } = planEdits(blocks, cwd);
	if (errors.length) return { ok: false, errors };
	const written: string[] = [];
	for (const report of reports.values()) {
		try {
			writeOver(resolve(cwd, report.path), contents.get(report.path)!);
			written.push(report.path);
		} catch (err) {
			return { ok: false, errors: [`${report.path}: could not be written (${String(err)})${written.length ? `; already written: ${written.join(", ")}` : ""}`] };
		}
	}
	return { ok: true, files: [...reports.values()] };
}

/** `yard edit [--file <path>]`: the exit code. */
export async function main(argv: string[], cwd = process.cwd()): Promise<number> {
	if (argv.includes("--help") || argv.includes("-h")) {
		console.log(EDIT_USAGE);
		return 0;
	}
	const file = argv.indexOf("--file");
	if (file !== -1 && !argv[file + 1]) {
		console.error(EDIT_USAGE);
		return 2;
	}
	if (file === -1 && process.stdin.isTTY) {
		console.error(EDIT_USAGE);
		return 2;
	}
	const text = file !== -1 ? readFileSync(resolve(cwd, argv[file + 1]!), "utf8") : await Bun.stdin.text();
	const parsed = parseEdits(text);
	const result: EditResult = parsed.errors.length ? { ok: false, errors: parsed.errors } : applyEdits(parsed.blocks, cwd);
	if (!result.ok) {
		console.error(["yard edit: nothing written", ...result.errors.map((e) => `  ${e}`)].join("\n"));
		return 1;
	}
	for (const f of result.files) console.log(`${f.path}: ${f.edits} ${f.edits === 1 ? "edit" : "edits"}, +${f.added} -${f.removed}`);
	return 0;
}
