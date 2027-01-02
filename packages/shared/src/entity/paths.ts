/**
 * A file of the workspace home as the thing it is, and a thing as its main file. Giving files ("these three files")
 * and giving things ("this doc") is then the same request: a path is turned into its entity, and the resolver does
 * the rest. Paths are from the workspace home; a sheet's files are under `sheets/<id>/`, a repository's under
 * `repos/<directory>/`.
 */
import type { EntityRef } from "./ref.ts";

/** What a path cannot say by itself: which doc a docs file is, which prototype a folder is, which repository a directory is. */
export interface PathLookup {
	/** The doc kept in `sheetId`'s document (null: the workspace's own) whose file is `file`, from where that document's files are. */
	docOfFile?(sheetId: string | null, file: string): string | undefined;
	/** A doc's file, from where its document's files are: `docs/<slug>.md`, or `.yard/docs/<slug>.ydoc/index.md` on layout v2. */
	fileOfDoc?(sheetId: string | null, docId: string): string | undefined;
	/** The prototype block whose folder is `dir` (`prototypes/<slug>`), and the sheet it is on. */
	prototypeOfDir?(dir: string): { id: string; sheetId: string | null } | undefined;
	/** A prototype block's folder. */
	dirOfPrototype?(id: string, sheetId: string | null): string | undefined;
	repoIdOfSlug?(slug: string): string | undefined;
	repoSlug?(repoId: string): string | undefined;
}

const SHEET = /^sheets\/(sht_[0-9a-z]+)\/(.*)$/;
const BLOCK_FILE = /^(?:canvas\/([A-Za-z0-9_-]{1,64})\.md|\.yard\/canvas\/([A-Za-z0-9_-]{1,64})\.json)$/;
const DOC_FILE = /^(?:docs\/[^/]+\.md|\.yard\/docs\/[^/]+\.ydoc\/index\.md)$/;
const PROTOTYPE = /^(prototypes\/[^/]+)(?:\/.*)?$/;
const REPO = /^repos\/([^/]+)\/(.+)$/;

/** The thing a file of the home is: a block, a doc, a prototype, a repository file, or else the file itself. */
export function entityOfPath(path: string, lookup: PathLookup = {}): EntityRef {
	const clean = path.replace(/^\.\//, "").replace(/^~\//, "");
	const sheet = SHEET.exec(clean);
	const sheetId = sheet ? sheet[1]! : null;
	const rest = sheet ? sheet[2]! : clean;
	const scope = { sheetId };
	const block = BLOCK_FILE.exec(rest);
	if (block) return block[1] ? { kind: "block", blockType: "note", id: block[1], scope } : { kind: "block", id: block[2]!, scope };
	const docId = DOC_FILE.test(rest) && lookup.docOfFile?.(sheetId, rest);
	if (docId) return { kind: "doc", id: docId, scope };
	const prototype = !sheet && PROTOTYPE.exec(rest);
	const found = prototype && lookup.prototypeOfDir?.(prototype[1]!);
	if (found) return { kind: "block", blockType: "prototype", id: found.id, scope: { sheetId: found.sheetId } };
	const repo = !sheet && REPO.exec(rest);
	if (repo) {
		const repoId = lookup.repoIdOfSlug?.(repo[1]!) ?? repo[1]!;
		return { kind: "file", id: `${repoId}:${repo[2]}`, repo: { repoId, path: repo[2]! } };
	}
	return { kind: "file", id: clean };
}

/** A thing's main file, from the home: the one `entityOfPath` turns back into it. Null for what has none. */
export function pathOfEntity(ref: EntityRef, lookup: PathLookup = {}): string | null {
	const sheetId = ref.scope?.sheetId ?? null;
	const prefix = sheetId ? `sheets/${sheetId}/` : "";
	switch (ref.kind) {
		case "block": {
			if (ref.blockType === "prototype") {
				const dir = lookup.dirOfPrototype?.(ref.id, sheetId);
				if (dir) return `${dir}/prototype.json`;
			}
			return ref.blockType === "note" ? `${prefix}canvas/${ref.id}.md` : `${prefix}.yard/canvas/${ref.id}.json`;
		}
		case "doc": {
			const file = lookup.fileOfDoc?.(sheetId, ref.id);
			return file ? `${prefix}${file}` : null;
		}
		case "file": {
			if (!ref.repo) return ref.id;
			const slug = lookup.repoSlug?.(ref.repo.repoId) ?? ref.repo.repoId;
			return ref.repo.path ? `repos/${slug}/${ref.repo.path}` : null;
		}
		case "repo": {
			const slug = lookup.repoSlug?.(ref.repo?.repoId ?? ref.id) ?? ref.id;
			return `repos/${slug}/`;
		}
		default:
			return null;
	}
}

/** The files that are a thing as a path names it (its main file): what a person or an agent gives as "this file". */
export const filesOf = (ref: EntityRef, lookup: PathLookup = {}): string[] => {
	const path = pathOfEntity(ref, lookup);
	return path ? [path] : [];
};
