/**
 * Layout v2, step 2: each doc becomes a bundle. `docs/<id8>-<slug>.md` moves to `.yard/docs/<slug>.ydoc/index.md`
 * (the slug of its title, `-2`, `-3` on a clash), the files of `docs/` its page links to move into the bundle's
 * `assets/`, its other relative links are pointed at where they lead from the new place, and `.meta/meta.json` says
 * which doc it is (`yard/doc@1`). `.yard/docs.json` stays the index, its `file`s now the bundles' pages.
 *
 * `docs/` and the index are backed up whole before anything moves; a file of `docs/` no doc links to stays where it is.
 * Runs after the runtime step, which takes the old `.yard/docs` (the canvas state) out of the way.
 */
import { posix } from "node:path";
import { safeReadText } from "../../fs/safe.ts";
import { DOC_PAGE, DOCS_DIR, DOCS_INDEX, docBundleNames, docMetaFile, docMetaText, parseDocIndex } from "../../doc/docs-files.ts";
import { entryKind } from "../backup.ts";
import type { MigrationOp } from "../index.ts";
import type { StepPlan } from "./runtime.ts";

/** `](target)` of a Markdown link or image, with an optional `"title"` after the target. */
const LINK = /(\]\()(<[^>\n]+>|[^)\s]+)((?:\s+"[^"\n]*")?\))/g;

const isRelative = (target: string) => !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("/") && !target.startsWith("#");

export function planDocs(home: string): StepPlan {
	const indexText = safeReadText(home, DOCS_INDEX);
	const index = parseDocIndex(indexText);
	if (!index?.length) return { ops: [], backup: [] };
	const v1 = index.filter((e) => e.file.startsWith(`${DOCS_DIR}/`));
	if (!v1.length) return { ops: [], backup: [] };
	// Bundles the index has already (none on a v1 home) keep theirs; the others get names from their titles.
	const bundles = docBundleNames(index, index);
	const ops: MigrationOp[] = [];
	/** `docs/…` → where it ends up, for the links of every page. */
	const moved = new Map<string, string>();
	for (const entry of v1) moved.set(entry.file, `${bundles.get(entry.id)!}/${DOC_PAGE}`);
	const assetNames = new Map<string, Set<string>>();
	const pages = new Map<string, string>();
	for (const entry of v1) {
		const text = safeReadText(home, entry.file);
		if (text === null) continue;
		pages.set(entry.id, text);
		const bundle = bundles.get(entry.id)!;
		for (const target of linkTargets(text)) {
			const rel = resolveFrom(DOCS_DIR, target);
			if (!rel?.startsWith(`${DOCS_DIR}/`) || moved.has(rel) || entryKind(home, rel) !== "file") continue;
			const used = assetNames.get(bundle) ?? new Set<string>();
			assetNames.set(bundle, used);
			const name = freeName(posix.basename(rel), used);
			used.add(name);
			moved.set(rel, `${bundle}/assets/${name}`);
			ops.push({ op: "move", from: rel, to: `${bundle}/assets/${name}` });
		}
	}
	for (const entry of v1) {
		const page = moved.get(entry.file)!;
		const text = pages.get(entry.id);
		if (text !== undefined) {
			ops.push({ op: "move", from: entry.file, to: page });
			const rewritten = rewriteLinks(text, moved, posix.dirname(page));
			if (rewritten !== text) ops.push({ op: "write", path: page, data: rewritten });
		}
		ops.push({ op: "write", path: docMetaFile(page)!, data: docMetaText(entry) });
	}
	const next = index.map(({ formerFiles: _former, ...e }) => ({ ...e, file: moved.get(e.file) ?? e.file }));
	ops.push({ op: "write", path: DOCS_INDEX, data: `${JSON.stringify(next, null, 2)}\n` });
	return { ops, backup: [DOCS_DIR, DOCS_INDEX].filter((rel) => entryKind(home, rel) !== null) };
}

function linkTargets(text: string): string[] {
	return [...text.matchAll(LINK)].map((m) => unwrap(m[2]!)).filter(isRelative);
}

const unwrap = (target: string) => (target.startsWith("<") ? target.slice(1, -1) : target);

/** `target` (a link in a file of `dir`, `?query`/`#part` dropped, `%20` decoded) as a path under the home, or null when it leaves it. */
function resolveFrom(dir: string, target: string): string | null {
	const path = target.replace(/[?#].*$/, "");
	if (!path) return null;
	let decoded: string;
	try {
		decoded = decodeURIComponent(path);
	} catch {
		decoded = path;
	}
	const rel = posix.normalize(posix.join(dir, decoded));
	return rel.startsWith("../") || rel === ".." || rel.includes("\0") ? null : rel;
}

/** A page's relative links, pointed from `docs/` to the same places as seen from `newDir`, moved files to where they went. */
export function rewriteLinks(text: string, moved: ReadonlyMap<string, string>, newDir: string): string {
	return text.replace(LINK, (whole, open: string, raw: string, close: string) => {
		const target = unwrap(raw);
		if (!isRelative(target)) return whole;
		const rel = resolveFrom(DOCS_DIR, target);
		if (!rel) return whole;
		const suffix = /[?#].*$/.exec(target)?.[0] ?? "";
		const dest = moved.get(rel) ?? rel;
		let out = posix.relative(newDir, dest) || ".";
		if (/[\s()<>]/.test(out)) out = `<${out}>`;
		else out = out.replace(/ /g, "%20");
		return `${open}${out}${suffix}${close}`;
	});
}

function freeName(name: string, used: ReadonlySet<string>): string {
	if (!used.has(name)) return name;
	const ext = posix.extname(name);
	const stem = name.slice(0, name.length - ext.length);
	for (let n = 2; ; n++) if (!used.has(`${stem}-${n}${ext}`)) return `${stem}-${n}${ext}`;
}
