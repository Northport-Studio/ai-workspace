/**
 * The review digest of a range: every changed file classified, compared by structure where a grammar exists, read by
 * meaning where a reader exists, and the rest read as lines. Nothing here asks a model, so the same `(base, head)`
 * always gives the same digest. A change is folded only with a proof that holds; a file with no grammar, or one
 * that fails to parse, is never folded.
 *
 * `buildDigest` is pure over its source (the files with both sides, a way to read a file at head and to grep), so
 * the tests feed it fixtures; `ReviewDigester.compute` feeds it from git in the box.
 */
import { createHash } from "node:crypto";
import type { ReviewChange, ReviewDigest, ReviewGroup, ReviewHunk, ReviewMeaning, ReviewProof, ReviewReach, ReviewStats } from "@yard/shared/contract";
import { gitattributesGenerated, LOCKFILE } from "@yard/shared/review";
import type { BoxSpec } from "../box/driver.ts";
import type { Git } from "../git/run.ts";
import { type ChangedFile, ReviewGit } from "./git.ts";
import { languageFor, load } from "./languages.ts";
import { buildHunk, splitLines } from "./lines.ts";
import { type Grep, measureReach, TEST_PATH } from "./reach.ts";
import { JOURNAL, readJournal } from "./readers/drizzle-journal.ts";
import { previousSnapshot, readSnapshot, SNAPSHOT } from "./readers/drizzle-snapshot.ts";
import { readGenerated } from "./readers/generated.ts";
import { LOCKFILES, MANIFEST, readLockfile } from "./readers/lockfile.ts";
import { riskOf } from "./risk.ts";
import { addedLines, envNames, extractSetup, MIGRATION_SQL, removedLines } from "./setup.ts";
import { type StructChange, type StructFile, structuralChanges } from "./structure.ts";
import { parseSymbols } from "./symbols.ts";

export interface DigestFile {
	path: string;
	oldPath: string | null;
	status: ChangedFile["status"];
	additions: number;
	deletions: number;
	binary: boolean;
	/** Both sides as text; null for the side that does not exist, or when it was not read (size guard). */
	before: string | null;
	after: string | null;
	/** Not read: above the size guard. */
	skipped?: boolean;
}

export interface DigestSource {
	baseSha: string;
	headSha: string;
	files: DigestFile[];
	gitattributes: string | null;
	/** A file at head that is not part of the change (a previous snapshot). */
	readAtHead(path: string): Promise<string | null>;
	grep: Grep;
	truncated: boolean;
}

/** The size guard: past these, the rest of the diff is listed as lines without being read. */
export const DIGEST_LIMITS = { files: 2000, lines: 50_000, fileBytes: 1024 * 1024, fileLines: 20_000, hunkLines: 80_000 };

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Draft extends Omit<ReviewChange, "risk" | "reach"> {
	callNames: string[];
	jsLike: boolean;
	added: string[];
	defaultParam?: { name: string; oldArity: number };
	reach: ReviewReach | null;
}

function linesChange(f: DigestFile, kind: string, group: ReviewGroup, summary: string, opts: { readAs?: string; proof?: ReviewProof | null; meaning?: ReviewMeaning | null; hunk?: boolean } = {}): Draft {
	const before = splitLines(f.before ?? "");
	const after = splitLines(f.after ?? "");
	const hunks: ReviewHunk[] = opts.hunk === false || f.skipped || f.binary ? [] : [buildHunk(before, after, { path: f.path, header: f.oldPath && f.oldPath !== f.path ? `${f.oldPath} → ${f.path}` : f.path })];
	return {
		id: f.path,
		group,
		kind,
		paths: f.oldPath && f.oldPath !== f.path ? [f.path, f.oldPath] : [f.path],
		symbol: null,
		additions: f.additions,
		deletions: f.deletions,
		contentHash: hash(`${kind}\n${f.status}\n${f.after ?? "removed"}\n${f.before ?? ""}`),
		readAs: opts.readAs ?? "Lines",
		proof: opts.proof ?? null,
		meaning: opts.meaning ?? null,
		summary,
		hunks,
		callNames: [],
		jsLike: false,
		added: [],
		reach: null,
	};
}

function fromStruct(c: StructChange): Draft {
	return {
		id: c.id,
		group: c.group,
		kind: c.kind,
		paths: c.paths,
		symbol: c.symbol,
		additions: c.additions,
		deletions: c.deletions,
		contentHash: c.contentHash,
		readAs: `${c.language}, structure`,
		proof: c.proof,
		meaning: null,
		summary: c.summary,
		hunks: c.hunks,
		callNames: c.callNames,
		jsLike: /^(TypeScript|TSX|JavaScript)$/.test(c.language),
		added: c.added,
		defaultParam: c.defaultParam,
		reach: null,
	};
}

const ENV_READ = /\b(process\.env|Bun\.env|import\.meta\.env|Deno\.env|env::var|os\.Getenv|os\.environ|os\.getenv)\b/;

export async function buildDigest(src: DigestSource): Promise<ReviewDigest> {
	const attributes = src.gitattributes ? gitattributesGenerated(src.gitattributes) : [];
	const drafts: Draft[] = [];
	const structFiles: StructFile[] = [];
	const unparsed: ReviewStats["unparsed"] = [];
	const parsers = new Set<string>();
	const added = src.files.filter((f) => f.status === "A").map((f) => f.path);
	const manifests = src.files.filter((f) => MANIFEST.test(f.path)).map((f) => ({ path: f.path, lines: [...addedLines(f.before, f.after), ...removedLines(f.before, f.after)] }));
	const migrationSql = src.files.filter((f) => f.status === "A" && MIGRATION_SQL.test(f.path) && f.after).map((f) => ({ path: f.path, text: f.after! }));

	for (const f of src.files) {
		if (f.skipped) {
			drafts.push(linesChange(f, "Lines changed", f.status === "A" ? "newCode" : "readFirst", "Not read: the pull request is above the size the digest reads. Open it in the plain diff.", { hunk: false }));
			unparsed.push({ path: f.path, reason: "tooLarge" });
			continue;
		}
		if (f.binary) {
			drafts.push(linesChange(f, f.status === "A" ? "New file" : f.status === "D" ? "Removed file" : "Binary changed", f.status === "A" ? "newCode" : "readFirst", "A binary file: there are no lines to show.", { readAs: "Binary" }));
			unparsed.push({ path: f.path, reason: "binary" });
			continue;
		}
		if (f.status === "R" && f.before !== null && f.before === f.after) {
			drafts.push(
				linesChange(f, "Renamed, unchanged", "folded", `Moved from ${f.oldPath}; the content is the same.`, {
					readAs: "Git, same hash",
					proof: { rule: "Same hash", holds: true, detail: `${f.oldPath} and ${f.path} have the same git hash: not a byte differs. It opens again by itself when the content changes.` },
				}),
			);
			continue;
		}
		const lock = LOCKFILES.some((l) => l.match.test(f.path)) ? readLockfile(f.path, f.before, f.after, manifests) : null;
		if (lock) {
			parsers.add("Lockfile");
			drafts.push(linesChange(f, "Lockfile", lock.proof.holds ? "folded" : "readFirst", lock.summary, { readAs: "Lockfile, meaning", proof: lock.proof, meaning: lock.meaning }));
			continue;
		}
		if (SNAPSHOT.test(f.path) && f.after) {
			const prevPath = previousSnapshot(f.path);
			const previous = prevPath ? await src.readAtHead(prevPath) : null;
			const read = readSnapshot(f.path, prevPath, previous, f.after, migrationSql);
			if (read) {
				parsers.add("Drizzle snapshot");
				drafts.push(linesChange(f, "Generated", read.proof.holds ? "folded" : "readFirst", read.summary, { readAs: "Drizzle snapshot, meaning", proof: read.proof, meaning: read.meaning }));
				continue;
			}
		}
		if (JOURNAL.test(f.path)) {
			const read = readJournal(f.path, f.before, f.after, added);
			if (read) {
				parsers.add("Drizzle journal");
				drafts.push(linesChange(f, "Generated", read.proof.holds ? "folded" : "readFirst", read.summary, { readAs: "Drizzle journal, meaning", proof: read.proof, meaning: read.meaning }));
				continue;
			}
		}
		const generated = f.after !== null ? readGenerated(f.path, f.after, attributes) : null;
		if (generated && !LOCKFILE.test(f.path)) {
			drafts.push(linesChange(f, "Generated", "folded", `Generated: ${generated.meaning.detected}.`, { readAs: "Generated, meaning", proof: generated.proof, meaning: generated.meaning }));
			continue;
		}
		const lang = languageFor(f.path);
		const tooLarge = [f.before, f.after].some((t) => t !== null && (t.length > DIGEST_LIMITS.fileBytes || splitLines(t).length > DIGEST_LIMITS.fileLines));
		if (!lang || tooLarge) {
			unparsed.push({ path: f.path, reason: tooLarge ? "tooLarge" : "noGrammar" });
			drafts.push(lineDraft(f, tooLarge));
			continue;
		}
		const loaded = await load(lang).catch(() => null);
		const oldSide = loaded && f.before !== null ? parseSymbols(loaded, f.oldPath ?? f.path, f.before) : null;
		const newSide = loaded && f.after !== null ? parseSymbols(loaded, f.path, f.after) : null;
		if (!loaded || oldSide?.error || newSide?.error) {
			unparsed.push({ path: f.path, reason: "parseError" });
			drafts.push(lineDraft(f, false));
			continue;
		}
		parsers.add(lang.name);
		structFiles.push({ path: f.path, oldPath: f.oldPath, status: f.status, language: lang.name, callable: lang.callable, old: oldSide?.symbols ?? null, new: newSide?.symbols ?? null });
	}
	drafts.push(...structuralChanges(structFiles).map(fromStruct));

	// Setup: one pass to find env names that look gone, a grep to see whether other files still read them, then the real pass.
	const setupFiles = src.files.filter((f) => !f.skipped && !f.binary);
	const changedPaths = new Set(src.files.map((f) => f.path));
	const goneEnv = [...new Set(setupFiles.flatMap((f) => [...envNames(f.oldPath ?? f.path, f.before)].filter((n) => !envNames(f.path, f.after).has(n))))];
	const stillRead = new Set<string>();
	if (goneEnv.length) for (const m of await src.grep(goneEnv)) if (!changedPaths.has(m.path)) for (const n of goneEnv) if (m.text.includes(n) && ENV_READ.test(m.text)) stillRead.add(n);
	const setup = extractSetup(setupFiles, stillRead);

	// Renamed Terraform inputs: the file's variable changes become one change with the rename table.
	for (const [path, { rows, removed }] of setup.renames) {
		const parts = drafts.filter((d) => d.paths[0] === path && d.symbol && /^variable$/.test(d.symbol.kind));
		if (!parts.length) continue;
		for (const p of parts) drafts.splice(drafts.indexOf(p), 1);
		drafts.push({
			...parts[0]!,
			id: `${path}#inputs`,
			group: "readFirst",
			kind: "Breaking",
			symbol: null,
			additions: parts.reduce((n, p) => n + p.additions, 0),
			deletions: parts.reduce((n, p) => n + p.deletions, 0),
			contentHash: hash(parts.map((p) => p.contentHash).join(",")),
			readAs: "HCL, structure",
			proof: null,
			meaning: { type: "renames", rows, breaking: `A caller that passes ${rows.length ? "an old name" : "a removed input"} fails to plan.${removed.length ? ` Removed without a new name: ${removed.slice(0, 12).join(", ")}${removed.length > 12 ? ", …" : ""}.` : ""}` },
			summary: `${plural(rows.length, "input")} renamed, ${removed.length} removed${parts.length > rows.length + removed.length ? `, ${parts.length - rows.length - removed.length} more changed` : ""}.`,
			hunks: parts.flatMap((p) => p.hunks).slice(0, 50),
			callNames: [],
		});
	}

	// Groups by path: tests, then setup.
	for (const d of drafts) {
		if (d.group === "folded" || d.group === "sameEdit") continue;
		if (d.paths.every((p) => TEST_PATH.test(p))) d.group = "tests";
		else if (setup.setupPaths.has(d.paths[0]!) && d.group !== "moved" && d.kind !== "Breaking") d.group = "setup";
		else if (d.group === "readFirst" && d.kind === "Behaviour changed") {
			const meaningful = d.added.filter((l) => l && !/^(\/\/|#|\*|\/\*)/.test(l));
			if (meaningful.length && meaningful.filter((l) => ENV_READ.test(l)).length * 2 >= meaningful.length) d.kind = "Reads env";
		}
	}

	// Reach, for what callers can name.
	const targets = drafts.filter((d) => d.callNames.length && d.group !== "tests").map((d) => ({ id: d.id, names: d.callNames, ownPaths: d.paths, jsLike: d.jsLike }));
	const reach = await measureReach(targets, src.grep, src.headSha);
	for (const d of drafts) d.reach = reach.get(d.id) ?? null;

	// A default parameter folds only when no call passes it.
	if (drafts.some((d) => d.defaultParam)) {
		const names = drafts.filter((d) => d.defaultParam).map((d) => d.defaultParam!.name);
		const calls = await src.grep(names);
		for (const d of drafts) {
			if (!d.defaultParam) continue;
			const { name, oldArity } = d.defaultParam;
			const verdict = callsLeaveOut(calls.filter((m) => !TEST_PATH.test(m.path)), name, oldArity);
			d.proof = verdict.holds
				? { rule: "Default parameter", holds: true, detail: `Same result for every call that leaves out the new argument: all ${plural(verdict.calls, "call")} of ${name} found by text pass at most ${plural(oldArity, "argument")}. It opens again by itself when a call passes it.` }
				: { rule: "Default parameter", holds: false, detail: verdict.reason };
			if (!verdict.holds) d.group = "readFirst";
		}
	}

	// A pull request's sizes, then the budget of lines kept in hunks.
	const changes: ReviewChange[] = drafts.map((d) => {
		const { callNames: _c, jsLike: _j, added: _a, defaultParam: _d, ...rest } = d;
		return { ...rest, risk: d.group === "readFirst" ? riskOf(d.kind, d.paths[0]!, d.reach) : { score: 0, reason: d.group === "folded" ? "Folded with a proof" : `Listed under ${d.group}` } };
	});
	const order: ReviewGroup[] = ["readFirst", "moved", "sameEdit", "setup", "newCode", "tests", "folded"];
	changes.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || b.risk.score - a.risk.score || b.additions + b.deletions - (a.additions + a.deletions) || a.id.localeCompare(b.id));
	const seen = new Map<string, number>();
	for (const c of changes) {
		const n = seen.get(c.id) ?? 0;
		seen.set(c.id, n + 1);
		if (n) c.id = `${c.id}~${n + 1}`;
	}
	let budget = DIGEST_LIMITS.hunkLines;
	for (const c of changes) {
		const size = c.hunks.reduce((n, h) => n + h.lines.length, 0);
		if (size > budget) c.hunks = [];
		else budget -= size;
	}

	const sum = (g: (c: ReviewChange) => boolean) => changes.filter(g).reduce((n, c) => n + c.additions + c.deletions, 0);
	const stats: ReviewStats = {
		linesChanged: src.files.reduce((n, f) => n + f.additions + f.deletions, 0),
		linesToRead: sum((c) => c.group === "readFirst"),
		setupSteps: setup.items.length,
		foldedLines: sum((c) => c.group === "folded"),
		movedOrRepeated: sum((c) => c.group === "moved" || c.group === "sameEdit"),
		files: src.files.length,
		parsers: [...parsers].sort(),
		unparsed: unparsed.slice(0, 500),
	};
	return { baseSha: src.baseSha, headSha: src.headSha, truncated: src.truncated, stats, changes, setup: setup.items };
}

function lineDraft(f: DigestFile, tooLarge: boolean): Draft {
	if (f.status === "A") return linesChange(f, "New file", "newCode", `New file, ${plural(f.additions, "line")}.`, { hunk: !tooLarge });
	if (f.status === "D") return linesChange(f, "Removed file", "readFirst", `File removed, ${plural(f.deletions, "line")}.`, { hunk: !tooLarge });
	return linesChange(f, "Lines changed", "readFirst", `${plural(f.additions, "line")} added, ${plural(f.deletions, "line")} removed.`, { hunk: !tooLarge });
}

/** Whether every call of `name` found by text passes at most `arity` arguments. A call split over lines is not counted as safe. */
export function callsLeaveOut(matches: { path: string; text: string }[], name: string, arity: number): { holds: boolean; calls: number; reason: string } {
	let calls = 0;
	const re = new RegExp(`(?<![\\w$.]function\\s)(?<![\\w$])${name.replace(/\$/g, "\\$")}\\s*\\(`, "g");
	for (const m of matches) {
		if (/^\s*(export\s+)?(async\s+)?function\b/.test(m.text) || /^\s*(import|export\s*\{)/.test(m.text)) continue;
		for (const hit of m.text.matchAll(re)) {
			let depth = 0;
			let args = 0;
			let any = false;
			let closed = false;
			for (let i = hit.index! + hit[0].length - 1; i < m.text.length; i++) {
				const ch = m.text[i]!;
				if ("([{".includes(ch)) depth++;
				else if (")]}".includes(ch)) {
					depth--;
					if (depth === 0) {
						closed = true;
						break;
					}
				} else if (ch === "," && depth === 1) args++;
				else if (depth === 1 && !/\s/.test(ch)) any = true;
			}
			if (!closed) return { holds: false, calls, reason: `A call of ${name} in ${m.path} spans several lines: its arguments were not counted, so the fold is not made.` };
			const count = any ? args + 1 : 0;
			calls++;
			if (count > arity) return { holds: false, calls, reason: `${m.path} calls ${name} with ${plural(count, "argument")}: it passes the new one.` };
		}
	}
	return { holds: true, calls, reason: "" };
}

/** Reads a range from git in the box and builds its digest. */
export class ReviewDigester {
	private readonly reviewGit: ReviewGit;
	constructor(git: Git) {
		this.reviewGit = new ReviewGit(git);
	}

	async compute(spec: BoxSpec, dir: string, base: string): Promise<ReviewDigest> {
		const g = this.reviewGit;
		const { baseSha, headSha } = await g.range(spec, dir, base);
		const changed = await g.changedFiles(spec, dir, baseSha, headSha);
		changed.sort((a, b) => a.path.localeCompare(b.path));
		let lines = 0;
		let truncated = false;
		const read: ChangedFile[] = [];
		for (const [i, f] of changed.entries()) {
			lines += f.additions + f.deletions;
			if (i >= DIGEST_LIMITS.files || lines > DIGEST_LIMITS.lines) truncated = true;
			if (!truncated) read.push(f);
		}
		const shas = read.filter((f) => !f.binary).flatMap((f) => [f.oldBlob, f.newBlob]).filter((s): s is string => !!s);
		const blobs = await g.blobs(spec, dir, shas, 256 * 1024 * 1024);
		const readSet = new Set(read);
		const files: DigestFile[] = changed.map((f) => ({
			path: f.path,
			oldPath: f.oldPath,
			status: f.status,
			additions: f.additions,
			deletions: f.deletions,
			binary: f.binary,
			before: f.oldBlob ? (blobs.get(f.oldBlob) ?? null) : null,
			after: f.newBlob ? (blobs.get(f.newBlob) ?? null) : null,
			skipped: !readSet.has(f),
		}));
		return buildDigest({
			baseSha,
			headSha,
			files,
			truncated,
			gitattributes: await g.show(spec, dir, headSha, ".gitattributes"),
			readAtHead: (path) => g.show(spec, dir, headSha, path),
			grep: (words) => g.grep(spec, dir, headSha, words),
		});
	}
}
