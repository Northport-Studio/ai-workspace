/**
 * The structural diff: old and new symbols of every parsed file, paired by name, then by body across files, and
 * each pair classified. What comes out is a list of changes the digest groups, orders and folds. A fold here always
 * carries the rule that allowed it.
 *
 *  - Unchanged once comments and whitespace are ignored: folded as "Comment only" or "Formatting".
 *  - The same body under a new name, or at a new path: "Renamed, unchanged", "Moved".
 *  - The same name at a new path with edits: "Moved, N lines changed", only those lines shown.
 *  - Part of a body moved into a new symbol: "Extracted, N conditions added".
 *  - An identical edit in several files: one "Same edit ×N"; a near match is "Similar, not identical", not folded.
 *  - A new trailing parameter with a default: folded only when every call leaves it out.
 */
import { createHash } from "node:crypto";
import type { ReviewGroup, ReviewHunk, ReviewProof } from "@yard/shared/contract";
import { buildHunk, countOps, diffLines } from "./lines.ts";
import { flatten, type Sym } from "./symbols.ts";

export interface StructFile {
	path: string;
	oldPath: string | null;
	status: "A" | "M" | "D" | "R" | "T";
	language: string;
	callable: boolean;
	old: Sym[] | null;
	new: Sym[] | null;
}

export interface StructChange {
	id: string;
	group: ReviewGroup;
	kind: string;
	paths: string[];
	symbol: { name: string; kind: string } | null;
	/** The names callers use, for reach. */
	callNames: string[];
	exported: boolean;
	additions: number;
	deletions: number;
	hunks: ReviewHunk[];
	proof: ReviewProof | null;
	contentHash: string;
	summary: string;
	language: string;
	/** Lines it added, trimmed: what setup and "reads env" look at. */
	added: string[];
	/** A default parameter was added: reach decides whether the fold holds. */
	defaultParam?: { name: string; oldArity: number };
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);
/** Bodies shorter than this many tokens are too common to pair by body alone (`return null;`). */
const MIN_BODY_TOKENS = 12;
/** Places an identical edit must appear in to be one "Same edit ×N". */
const SAME_EDIT_MIN = 3;
const CONDITION = /\bif\b|&&|\|\||\?\?|\bcase\b|\bmatch\b|\bwhen\b|\belse if\b|\bguard\b|(?<![?.])\?(?![.?])/;

interface Side {
	file: StructFile;
	sym: Sym;
}

const key = (s: Sym) => `${s.kind}:${s.name}`;
const nonEmpty = (lines: string[]) => lines.map((l) => l.trim()).filter((l) => l && l !== "{" && l !== "}" && l !== ");" && l !== ")");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function symbolLabel(language: string, sym: Sym): string {
	if (sym.kind === "module") return "top level";
	return `${sym.kind} ${sym.name}`;
}

function changedKind(language: string, sym: Sym): string {
	if (sym.kind === "module") return "Top level changed";
	if (language === "JSON" || language === "YAML" || language === "TOML") return "Value changed";
	if (language === "SQL") return "Statement changed";
	if (language === "HCL") return "Block changed";
	if (sym.kind === "route") return "Route changed";
	return "Behaviour changed";
}

function arity(params: string | null): number {
	if (!params) return 0;
	const inner = params.trim().replace(/^\(|\)$/g, "").trim();
	if (!inner) return 0;
	let depth = 0;
	let count = 1;
	for (const ch of inner) {
		if ("([{<".includes(ch)) depth++;
		else if (")]}>".includes(ch)) depth--;
		else if (ch === "," && depth === 0) count++;
	}
	return inner.trim().endsWith(",") ? count - 1 : count;
}

/** `(a, b)` → `(a, b, c = 1)`: the new trailing parameter's name, when that is the only difference. */
function addedDefaultParam(oldParams: string | null, newParams: string | null): string | null {
	if (!oldParams || !newParams) return null;
	const o = oldParams.replace(/\s+/g, " ").replace(/,?\s*\)$/, "");
	const n = newParams.replace(/\s+/g, " ").replace(/,?\s*\)$/, "");
	if (!n.startsWith(o) || n === o) return null;
	const rest = n.slice(o.length).replace(/^\s*,\s*/, "");
	const m = /^([A-Za-z_$][\w$]*)\??\s*(?::[^=]+)?=\s*\S/.exec(rest) ?? /^([A-Za-z_$][\w$]*)\?\s*:/.exec(rest);
	if (!m || rest.includes(",")) return null;
	return m[1]!;
}

export function structuralChanges(files: StructFile[]): StructChange[] {
	const out: StructChange[] = [];
	const removedPool: Side[] = [];
	const addedPool: Side[] = [];
	const pairs: { file: StructFile; old: Sym; new: Sym }[] = [];

	for (const file of files) {
		const oldSyms = file.old ? flatten(file.old) : [];
		const newSyms = file.new ? flatten(file.new) : [];
		const oldByKey = new Map<string, Sym[]>();
		for (const s of oldSyms) oldByKey.set(key(s), [...(oldByKey.get(key(s)) ?? []), s]);
		for (const s of newSyms) {
			const twins = oldByKey.get(key(s));
			const twin = twins?.shift();
			if (twin) pairs.push({ file, old: twin, new: s });
			else if (s.kind !== "module") addedPool.push({ file, sym: s });
		}
		for (const rest of oldByKey.values()) for (const s of rest) if (s.kind !== "module") removedPool.push({ file, sym: s });
	}

	// Pairs that are the same symbol in the same place.
	const changed: { file: StructFile; old: Sym; new: Sym; ops: ReturnType<typeof diffLines> }[] = [];
	for (const p of pairs) {
		if (p.old.textHash === p.new.textHash && p.old.tokenHash === p.new.tokenHash) continue;
		const ops = diffLines(p.old.ownLines, p.new.ownLines);
		const { additions, deletions } = countOps(ops);
		if (additions + deletions === 0) continue;
		if (p.old.tokenHash === p.new.tokenHash) {
			const commentOnly = p.old.commentHash !== p.new.commentHash;
			out.push(
				make(p.file, p.new, {
					kind: commentOnly ? "Comment only" : "Formatting",
					group: "folded",
					proof: {
						rule: commentOnly ? "Comment only" : "Formatting",
						holds: true,
						detail: commentOnly
							? "Once comments are left out, the old and new trees are token for token the same. It opens again by itself when the code under the comments changes."
							: "Once whitespace and line breaks are left out, the old and new trees are token for token the same. It opens again by itself when a token changes.",
					},
					old: p.old,
					summary: commentOnly ? "Only comments changed." : "Only whitespace and line breaks changed.",
				}),
			);
			continue;
		}
		changed.push({ ...p, ops });
	}

	// Removed and added symbols with the same body: moved or renamed.
	const used = new Set<Side>();
	for (const a of addedPool) {
		if (a.sym.tokens.length < MIN_BODY_TOKENS) continue;
		const r = removedPool.find((r) => !used.has(r) && r.sym.bodyHash === a.sym.bodyHash && r.sym.kind === a.sym.kind);
		if (!r) continue;
		used.add(r);
		used.add(a);
		const samePath = r.file.path === a.file.path || r.file.path === a.file.oldPath;
		const sameName = r.sym.name === a.sym.name;
		const identical = r.sym.textHash === a.sym.textHash || r.sym.tokenHash === a.sym.tokenHash;
		if (samePath) {
			out.push(
				make(a.file, a.sym, {
					kind: "Renamed, unchanged",
					group: "folded",
					old: r.sym,
					oldPath: r.file.path,
					renamed: { from: r.sym.short, to: a.sym.short },
					proof: { rule: "Same body", holds: true, detail: `${r.sym.short} became ${a.sym.short}; with the name left out, the two bodies are token for token the same. It opens again by itself when the body changes.` },
					summary: `Renamed from ${r.sym.short}; the body is the same.`,
				}),
			);
		} else {
			out.push(
				make(a.file, a.sym, {
					kind: sameName ? "Moved" : "Moved and renamed",
					group: "moved",
					old: r.sym,
					oldPath: r.file.path,
					paths: [r.file.path],
					renamed: sameName ? undefined : { from: r.sym.short, to: a.sym.short },
					proof: identical || sameName ? { rule: "Same body", holds: true, detail: `Moved from ${r.file.path}; ${sameName ? "" : `renamed from ${r.sym.short}; `}with the name left out, the body is token for token the same.` } : null,
					summary: `Moved from ${r.file.path}${sameName ? "" : `, renamed from ${r.sym.short}`}, unchanged.`,
				}),
			);
		}
	}

	// The same name at another path, with edits: a move with what changed in it.
	const removedByName = new Map<string, Side[]>();
	for (const r of removedPool) if (!used.has(r)) removedByName.set(key(r.sym), [...(removedByName.get(key(r.sym)) ?? []), r]);
	const addedByName = new Map<string, Side[]>();
	for (const a of addedPool) if (!used.has(a)) addedByName.set(key(a.sym), [...(addedByName.get(key(a.sym)) ?? []), a]);
	for (const [k, adds] of addedByName) {
		const rems = removedByName.get(k);
		if (adds.length !== 1 || rems?.length !== 1) continue;
		const a = adds[0]!;
		const r = rems[0]!;
		if (a.sym.kind === "module" || a.sym.tokens.length < MIN_BODY_TOKENS) continue;
		used.add(a);
		used.add(r);
		const ops = diffLines(r.sym.ownLines, a.sym.ownLines);
		const { additions, deletions } = countOps(ops);
		out.push(
			make(a.file, a.sym, {
				kind: `Moved, ${plural(additions + deletions, "line")} changed`,
				group: "moved",
				old: r.sym,
				oldPath: r.file.path,
				paths: [r.file.path],
				summary: `Moved from ${r.file.path}; ${plural(additions, "line")} added and ${plural(deletions, "line")} removed in the move.`,
				unchanged: `moved from ${r.file.path}, unchanged`,
			}),
		);
	}

	// Part of a changed body moved into a new symbol: the changed symbol is reported as "Extracted", with the new
	// symbol's lines shown beside it. A rewrite while moving is still caught when the changed body now calls the new
	// symbol and most of the new symbol's words come from what was removed.
	const words = (lines: string[]) => new Set(lines.join(" ").match(/[A-Za-z_$][\w$]*/g) ?? []);
	const deletedBy = changed.map((c) => {
		const deletedLines = c.ops.filter((o) => o.op === "-").map((o) => c.old.ownLines[o.a]!);
		const addedLines = c.ops.filter((o) => o.op === "+").map((o) => c.new.ownLines[o.b]!);
		return { c, deleted: new Set(nonEmpty(deletedLines)), deletedWords: words(deletedLines), addedText: addedLines.join("\n"), oldLines: new Set(nonEmpty(c.old.ownLines)) };
	});
	const extractedInto = new Map<Sym, Side[]>();
	for (const a of addedPool) {
		if (used.has(a) || !a.file.callable || a.sym.kind === "module") continue;
		const body = nonEmpty(a.sym.ownLines.slice(1));
		if (body.length < 3) continue;
		const bodyWords = [...words(body)];
		let best: { d: (typeof deletedBy)[number]; share: number } | null = null;
		for (const d of deletedBy) {
			const lineShare = body.filter((l) => d.deleted.has(l)).length / body.length;
			const calls = new RegExp(`(^|[^\\w$])${a.sym.short.replace(/\$/g, "\\$")}\\s*\\(`).test(d.addedText);
			const wordShare = bodyWords.filter((w) => d.deletedWords.has(w)).length / Math.max(1, bodyWords.length);
			const share = Math.max(lineShare, calls ? wordShare : 0);
			if (share >= 0.5 && (!best || share > best.share)) best = { d, share };
		}
		if (!best) continue;
		used.add(a);
		extractedInto.set(best.d.c.new, [...(extractedInto.get(best.d.c.new) ?? []), a]);
	}

	// What is left of the pairs: behaviour changed, or a default parameter added.
	const edits: StructChange[] = [];
	for (const c of changed) {
		const into = extractedInto.get(c.new);
		const param = c.file.callable ? addedDefaultParam(c.old.params, c.new.params) : null;
		const bodyOnlySignature = param && c.ops.filter((o) => o.op !== "=").length <= 2 && c.old.ownLines.length === c.new.ownLines.length;
		if (bodyOnlySignature && !into) {
			const change = make(c.file, c.new, { kind: "Default parameter added", group: "folded", old: c.old, summary: `New last parameter ${param}, with a default.` });
			change.defaultParam = { name: c.new.short, oldArity: arity(c.old.params) };
			out.push(change);
			continue;
		}
		if (into) {
			const oldLines = new Set(nonEmpty(c.old.ownLines));
			const conditions = into.reduce((n, a) => n + nonEmpty(a.sym.ownLines.slice(1)).filter((l) => !oldLines.has(l) && CONDITION.test(l)).length, 0);
			const names = into.map((a) => a.sym.short);
			const change = make(c.file, c.new, {
				kind: conditions ? `Extracted, ${plural(conditions, "condition")} added` : "Extracted",
				group: "readFirst",
				old: c.old,
				paths: into.map((a) => a.file.path),
				summary: `Part of it moved into ${names.join(", ")}${conditions ? `, which adds ${plural(conditions, "condition")} it did not have` : ", with the same lines"}.`,
			});
			for (const a of into) {
				const extra = make(a.file, a.sym, { kind: "Added", group: "readFirst", old: null, summary: "" });
				change.hunks.push({ ...extra.hunks[0]!, header: `${a.sym.kind} ${a.sym.name} (new, extracted)` });
				change.additions += extra.additions;
				change.added.push(...extra.added);
				change.callNames.push(...extra.callNames);
			}
			change.contentHash = hash(`${change.contentHash}\n${into.map((a) => a.sym.textHash).join(",")}`);
			out.push(change);
			continue;
		}
		const importsOnly = c.new.kind === "module" && onlyImports(c);
		const kind = importsOnly ? "Imports changed" : changedKind(c.file.language, c.new);
		const { additions, deletions } = countOps(c.ops);
		edits.push(
			make(c.file, c.new, {
				kind,
				group: "readFirst",
				old: c.old,
				summary: importsOnly ? "Only imports changed." : `${plural(additions, "line")} added, ${plural(deletions, "line")} removed in ${symbolLabel(c.file.language, c.new)}.`,
			}),
		);
	}
	out.push(...sameEdits(edits));

	// New and removed symbols. A file that is new or gone as a whole is one change.
	const wholeAdded = new Map<StructFile, Sym[]>();
	for (const a of addedPool) {
		if (used.has(a)) continue;
		if (a.file.status === "A") {
			wholeAdded.set(a.file, [...(wholeAdded.get(a.file) ?? []), a.sym]);
			continue;
		}
		const surface = a.sym.kind === "route";
		out.push(
			make(a.file, a.sym, {
				kind: surface ? "New public surface" : a.sym.exported ? "New export" : "Added",
				group: "newCode",
				old: null,
				summary: surface ? `New route ${a.sym.name}.` : `New ${a.sym.kind} ${a.sym.name}.`,
			}),
		);
	}
	for (const file of files) {
		if (file.status !== "A" || !file.new) continue;
		const syms = wholeAdded.get(file) ?? [];
		const top = file.new[0]!;
		const all = flatten(file.new);
		const lines = all.reduce((n, s) => n + s.ownLines.length, 0);
		const routes = syms.filter((s) => s.kind === "route");
		const exported = syms.filter((s) => s.exported).map((s) => s.short);
		out.push({
			id: file.path,
			group: "newCode",
			kind: routes.length ? "New public surface" : "New file",
			paths: [file.path],
			symbol: null,
			callNames: exported,
			exported: exported.length > 0,
			additions: lines,
			deletions: 0,
			hunks: [buildHunk([], fileLines(file.new), { path: file.path, header: file.path })],
			proof: null,
			contentHash: hash(all.map((s) => s.textHash).join(",")),
			summary: routes.length ? `New file with ${plural(routes.length, "route")}: ${routes.map((r) => r.name).slice(0, 4).join(", ")}.` : exported.length ? `New file; exports ${exported.slice(0, 5).join(", ")}${exported.length > 5 ? "…" : ""}.` : `New file, ${plural(syms.length, "symbol")}.`,
			language: file.language,
			added: [],
		});
		void top;
	}
	for (const r of removedPool) {
		if (used.has(r) || r.file.status === "D") continue;
		out.push(
			make(r.file, r.sym, {
				kind: r.sym.exported ? "Breaking" : "Removed",
				group: "readFirst",
				old: r.sym,
				removed: true,
				summary: r.sym.exported ? `Removed ${r.sym.kind} ${r.sym.name}, which was exported.` : `Removed ${r.sym.kind} ${r.sym.name}.`,
			}),
		);
	}
	for (const file of files) {
		if (file.status !== "D" || !file.old) continue;
		const left = removedPool.filter((r) => r.file === file && !used.has(r));
		const exported = left.filter((s) => s.sym.exported).map((s) => s.sym.short);
		const lines = fileLines(file.old);
		out.push({
			id: file.path,
			group: "readFirst",
			kind: exported.length ? "Breaking" : "Removed file",
			paths: [file.path],
			symbol: null,
			callNames: exported,
			exported: exported.length > 0,
			additions: 0,
			deletions: lines.length,
			hunks: [buildHunk(lines, [], { path: file.path, header: file.path })],
			proof: null,
			contentHash: hash(`removed:${file.path}`),
			summary: exported.length ? `File removed; it exported ${exported.slice(0, 5).join(", ")}.` : left.length < flatten(file.old).length - 1 ? "File removed; what it held moved elsewhere." : "File removed.",
			language: file.language,
			added: [],
		});
	}
	return out;
}

/** Lines that belong to an import statement, including the inner lines of one split over several. */
function importLines(lines: string[]): Set<number> {
	const out = new Set<number>();
	let open = false;
	lines.forEach((line, i) => {
		const t = line.trim();
		if (open) {
			out.add(i);
			if (/\bfrom\s+["'`]|^[)}\]];?$|;\s*$/.test(t)) open = false;
			return;
		}
		if (/^(import\b|export\s+(\*|\{[^}]*\}?)\s*(from\b|$)|use\s|from\s+\S+\s+import|#include|const\s+\w+\s*=\s*require\()/.test(t)) {
			out.add(i);
			if (/[{(]\s*$/.test(t) || (/^import\s*\{/.test(t) && !/\bfrom\b/.test(t)) || (/^use\s.*\{\s*$/.test(t))) open = true;
		}
	});
	return out;
}

function onlyImports(c: { old: Sym; new: Sym; ops: ReturnType<typeof diffLines> }): boolean {
	const oldImports = importLines(c.old.ownLines);
	const newImports = importLines(c.new.ownLines);
	const changedOps = c.ops.filter((o) => o.op !== "=");
	return changedOps.length > 0 && changedOps.every((o) => (o.op === "+" ? newImports.has(o.b) || !c.new.ownLines[o.b]!.trim() : oldImports.has(o.a) || !c.old.ownLines[o.a]!.trim()));
}

function fileLines(syms: Sym[]): string[] {
	// The `(top level)` symbol holds the file with its symbols elided; put them back in line order.
	const all = flatten(syms).filter((s) => s.kind !== "module");
	const top = syms[0]!;
	const out: string[] = [];
	for (const line of top.ownLines) {
		const m = /^… (\S+) (.+)$/.exec(line);
		const sym = m ? all.find((s) => s.short === m[2] && s.kind === m[1]) : null;
		if (sym) out.push(...expand(sym, all));
		else out.push(line);
	}
	return out;
}

function expand(sym: Sym, all: Sym[]): string[] {
	const out: string[] = [];
	for (const line of sym.ownLines) {
		const m = /^… (\S+) (.+)$/.exec(line);
		const child = m ? sym.children.find((c) => c.short === m[2] && c.kind === m[1]) : null;
		if (child) out.push(...expand(child, all));
		else out.push(line);
	}
	return out;
}

interface MakeOptions {
	kind: string;
	group: ReviewGroup;
	old?: Sym | null;
	oldPath?: string;
	paths?: string[];
	proof?: ReviewProof | null;
	summary: string;
	renamed?: { from: string; to: string };
	unchanged?: string;
	removed?: boolean;
}

function make(file: StructFile, sym: Sym, o: MakeOptions): StructChange {
	const before = o.removed ? sym.ownLines : (o.old?.ownLines ?? []);
	const after = o.removed ? [] : sym.ownLines;
	const ops = diffLines(before, after);
	const { additions, deletions } = countOps(ops);
	const renamed = o.renamed;
	const header = `${sym.kind === "module" ? "top level" : `${sym.kind} ${sym.name}`}${o.oldPath && o.oldPath !== file.path ? ` (from ${o.oldPath})` : ""}`;
	const hunk = buildHunk(before, after, {
		path: file.path,
		header,
		oldStart: o.old?.startLine ?? sym.startLine,
		newStart: sym.startLine,
		unchanged: o.unchanged ?? (o.oldPath && o.oldPath !== file.path ? `moved from ${o.oldPath}, unchanged` : "unchanged"),
		renamed: renamed ? (a, b) => a !== b && a.split(renamed.from).join(renamed.to) === b : undefined,
	});
	const added = ops.filter((x) => x.op === "+").map((x) => after[x.b]!.trim());
	return {
		id: `${file.path}#${sym.kind}:${sym.name}`,
		group: o.group,
		kind: o.kind,
		paths: [file.path, ...(o.paths ?? []).filter((p) => p !== file.path)],
		symbol: sym.kind === "module" ? null : { name: sym.name, kind: sym.kind },
		callNames: sym.kind === "module" || !file.callable ? [] : [sym.short],
		exported: sym.exported,
		additions: o.removed ? 0 : additions,
		deletions,
		hunks: [hunk],
		proof: o.proof ?? null,
		contentHash: hash(`${o.kind}\n${o.removed ? `removed:${sym.textHash}` : sym.textHash}\n${o.old?.textHash ?? ""}`),
		summary: o.summary,
		language: file.language,
		added,
	};
}

/** Identical edits in several files become one change; near matches are marked and stay where they are. */
function sameEdits(edits: StructChange[]): StructChange[] {
	const fingerprint = (c: StructChange) => {
		const lines = c.hunks.flatMap((h) => h.lines.filter((l) => l.kind === "add" || l.kind === "del").map((l) => `${l.kind === "add" ? "+" : "-"}${l.text.trim()}`));
		return { key: hash(lines.join("\n")), set: new Set(lines) };
	};
	const prints = edits.map((c) => ({ c, ...fingerprint(c) }));
	const byKey = new Map<string, typeof prints>();
	for (const p of prints) byKey.set(p.key, [...(byKey.get(p.key) ?? []), p]);
	const out: StructChange[] = [];
	const grouped = new Set<StructChange>();
	const groups: { key: string; set: Set<string>; members: StructChange[] }[] = [];
	for (const [k, members] of byKey) {
		if (members.length < SAME_EDIT_MIN || !members[0]!.set.size) continue;
		for (const m of members) grouped.add(m.c);
		groups.push({ key: k, set: members[0]!.set, members: members.map((m) => m.c) });
		const first = members[0]!.c;
		const paths = [...new Set(members.map((m) => m.c.paths[0]!))];
		out.push({
			...first,
			id: `same-edit:${k}`,
			group: "sameEdit",
			kind: `Same edit ×${members.length}`,
			paths,
			symbol: first.symbol && members.every((m) => m.c.symbol?.name === first.symbol!.name) ? first.symbol : null,
			callNames: [],
			additions: members.reduce((n, m) => n + m.c.additions, 0),
			deletions: members.reduce((n, m) => n + m.c.deletions, 0),
			hunks: [{ ...first.hunks[0]!, header: `${first.hunks[0]!.header}, and the same in ${plural(members.length - 1, "more place")}` }],
			proof: { rule: "Identical in every file", holds: true, detail: `The same ${plural(first.additions, "added line")} and ${plural(first.deletions, "removed line")} in each of ${plural(members.length, "place")}${paths.length > 1 ? ` across ${plural(paths.length, "file")}` : ""}, character for character once indentation is left out. It opens again by itself when one of them differs.` },
			contentHash: hash(`${k}\n${members.map((m) => m.c.id).join("\n")}`),
			summary: `The same edit in ${plural(members.length, "place")}${paths.length > 1 ? `, ${plural(paths.length, "file")}` : ""}: ${members.slice(0, 4).map((m) => m.c.symbol?.name ?? m.c.paths[0]).join(", ")}${members.length > 4 ? ", …" : ""}.`,
		});
	}
	for (const p of prints) {
		if (grouped.has(p.c)) continue;
		const near = groups.find((g) => {
			if (!p.set.size) return false;
			let common = 0;
			for (const l of p.set) if (g.set.has(l)) common++;
			// Most of the repeated edit is in it, but it is not the same edit.
			return common / g.set.size >= 0.6 && common / p.set.size >= 0.3;
		});
		if (near) out.push({ ...p.c, kind: "Similar, not identical", summary: `Like the same edit in ${plural(near.members.length, "other file")}, but not identical: read it.` });
		else out.push(p.c);
	}
	return out;
}
