/**
 * The Markdown reader both directions share, and references: `[[kind:target]](title)` links to a path, a code range
 * or an object, read and written. Internal to `markdown.ts`, which re-exports the public helpers.
 */
import { isReferenceKind, isReferenceTarget, type Reference } from "./schema.ts";
import { createMarkdown } from "../markdown.ts";
import { mathPlugin } from "./math.ts";

// CommonMark plus what GFM adds that the schema can hold: strikethrough, pipe tables and bare web addresses as links.
// Images inside a sentence or from the web have no node in the schema: they stay as literal text instead of failing the parse.
export const md = createMarkdown({ preset: "commonmark", linkify: true, images: false }).enable(["strikethrough", "table", "linkify"]);
// Only what is written as an address (`https://…`) becomes a link; `example.com` and `a@b.co` stay the text they are.
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
// Links are found in text that is already read (the core rule). The inline rule reads the raw source and would take a backslash that escapes the next character into the address.
md.inline.ruler.disable("linkify");
// `$…$` and `$$…$$`: math (`math.ts`).
mathPlugin(md);
/** Reads the one image an own-line `![title](path)` is; the main parser leaves images alone. */
export const imageMd = createMarkdown({ preset: "commonmark" });

export const BYTES = /^(\d{1,15}) bytes$/;
/** The title that marks an own-line web link as a link card. */
export const CARD = "card";

/** Markdown-it percent-encodes link addresses; a workspace path is the decoded text. */
function decodePath(address: string | null): string | null {
	if (!address) return null;
	try {
		return address.split("/").map(decodeURIComponent).join("/");
	} catch {
		return null;
	}
}

/** Notes live in `canvas/`, so `../uploads/a.png` written from a note means `uploads/a.png`. Any other `..` stays refused. */
export function notePath(address: string | null): string | null {
	const path = decodePath(address);
	return path?.startsWith("../uploads/") ? path.slice(3) : path;
}

/** Everything that could end the address early, or read as markup, is percent-encoded. Other scripts stay readable. */
export const encodePath = (path: string): string => path.replace(/[\u0000-\u007f]/g, (c) => (/[A-Za-z0-9._~/@+,=-]/.test(c) ? c : `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`));
/** A `code` target: the repository and path encoded as a path is, the lines (`#L10-40`) as written. */
const CODE_LINES = /#L\d+(?:-\d+)?$/;
function encodeCode(target: string): string {
	const lines = CODE_LINES.exec(target)?.[0] ?? "";
	return encodePath(target.slice(0, target.length - lines.length)) + lines;
}
function decodeCode(written: string): string | null {
	const lines = CODE_LINES.exec(written)?.[0] ?? "";
	const path = decodePath(written.slice(0, written.length - lines.length));
	return path === null ? null : path + lines;
}
export const encodeUrl = (url: string): string => url.replace(/[\s()<>"\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

const percent = (c: string): string => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;

// ── References: `[[kind:target]](label)`, see `schema.ts` ───────────────────

// The target ends at the `]](` that closes it, not at the first `]`: a path written as it is may hold brackets (`routes/(app)/[org]/+page.svelte`).
const REFERENCE_OPEN = /^\[\[([a-z]+(?:-[a-z]+)*):(\S+?)\]\]\(/;
/** The kinds whose target is a path: only those may hold a `]`. */
const PATH_KINDS: readonly string[] = ["image", "file", "code"];
/** What looks like the start of a reference, whatever is in it. */
const REFERENCE_SHAPE = /^\[\[[A-Za-z]+(?:-[A-Za-z]+)*:(?:[^\]\n]*\]\]|\S*?\]\](?=\())/;

/** The reference `source` starts with, and how many characters it takes; null when what is there is not one (it then stays text). */
export function readReference(source: string): { ref: Reference; length: number } | null {
	const open = REFERENCE_OPEN.exec(source);
	if (!open || !isReferenceKind(open[1])) return null;
	const kind = open[1];
	if (open[2]!.includes("]") && !PATH_KINDS.includes(kind)) return null;
	let label = "";
	let depth = 0;
	let at = open[0].length;
	for (; ; at++) {
		const c = source[at];
		if (c === undefined || c === "\n") return null;
		const next = source[at + 1];
		if (c === "\\" && (next === "\\" || next === "(" || next === ")")) {
			label += next;
			at++;
		} else if (c === "(") {
			depth++;
			label += c;
		} else if (c === ")") {
			if (depth === 0) break;
			depth--;
			label += c;
		} else label += c;
	}
	// A path is the decoded text, as for attachments; a web address is kept as written.
	const target = kind === "image" || kind === "file" ? decodePath(open[2]!) : kind === "code" ? decodeCode(open[2]!) : open[2]!;
	if (!isReferenceTarget(kind, target)) return null;
	return { ref: { kind, target, title: label.replace(/\s+/g, " ").trim() }, length: at + 1 };
}

/** Brackets that pair up are written as they are; any that would not are escaped, so the label always ends where it should. */
function escapeLabel(label: string): string {
	const text = label.replace(/\s+/g, " ").trim().replace(/\\/g, "\\\\");
	let depth = 0;
	let paired = true;
	for (const c of text) {
		if (c === "(") depth++;
		else if (c === ")" && --depth < 0) paired = false;
	}
	return paired && depth === 0 ? text : text.replace(/[()]/g, "\\$&");
}

/** The markdown form of a reference; null for one whose target is not allowed (it is then written as plain text). */
export function writeReference(ref: { kind?: unknown; target?: unknown; title?: unknown }): string | null {
	if (!isReferenceKind(ref.kind) || !isReferenceTarget(ref.kind, ref.target)) return null;
	const target = ref.kind === "image" || ref.kind === "file" ? encodePath(ref.target) : ref.kind === "code" ? encodeCode(ref.target) : ref.kind === "link" ? encodeUrl(ref.target).replace(/[[\]]/g, percent) : ref.target;
	return `[[${ref.kind}:${target}]](${escapeLabel(typeof ref.title === "string" ? ref.title : "")})`;
}

md.inline.ruler.before("link", "reference", (state, silent) => {
	if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
	const rest = state.src.slice(state.pos, state.posMax);
	const found = readReference(rest);
	if (found) {
		if (!silent) state.push("mention", "", 0).meta = found.ref;
		state.pos += found.length;
		return true;
	}
	// Something that has the shape but is not allowed stays the text it is: without this, markdown would read it as a link to its label.
	const shape = REFERENCE_SHAPE.exec(rest);
	if (!shape) return false;
	// `text_special` and not `text`: an address inside it is not picked up as a bare link either.
	if (!silent) state.push("text_special", "", 0).content = shape[0];
	state.pos += shape[0].length;
	return true;
});

/** Every reference in a line of markdown replaced by its label: for titles and previews, which are plain text. */
export function referencesAsText(line: string): string {
	let out = "";
	let from = 0;
	for (let at = line.indexOf("[["); at >= 0; at = line.indexOf("[[", at)) {
		const found = readReference(line.slice(at));
		if (!found) {
			at += 2;
			continue;
		}
		out += line.slice(from, at) + (found.ref.title || found.ref.target);
		at += found.length;
		from = at;
	}
	return out + line.slice(from);
}
