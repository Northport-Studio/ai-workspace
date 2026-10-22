import { contextual } from "../entity/blocks.ts";
import { type Block, blockTitle, hasNoteText, noteFilePath } from "./model.ts";

/** Most blocks a spec card links as context (the contract's cap on `blocks`). */
export const SPEC_BLOCK_CAP = 30;

export interface ResolvedSpecFiles {
	/** Block ids to link: the card's own, then the canvas files the instructions mention. */
	blocks: string[];
	files: string[];
	/** What the card names (or could not link) that is not on the canvas, or past the cap. */
	unresolved: string[];
}

const FILE_TOKEN = /(?:canvas\/)?[\w.\-]+\.(?:md|markdown|txt)\b/gi;
const BLOCK_ID = /\b[a-z]{2,5}_[0-9a-z]{6,40}\b/g;
const QUOTED = /[`"“”'‘’]([^`"“”'‘’\n]{3,100})[`"“”'‘’]/g;

const base = (path: string) => path.split("/").pop() ?? path;

/**
 * The blocks a spec card should link: those it lists, plus the canvas notes and files its instructions mention by
 * `canvas/<file>` path, file name, block id, or exact title in quotes. Names that look like canvas files but match
 * nothing come back as `unresolved`, as does anything past the cap.
 */
export function resolveSpecFiles(blocks: readonly Block[], instructions: string, actionBlocks: readonly string[], actionFiles: readonly string[]): ResolvedSpecFiles {
	const linkable = blocks.filter((b) => contextual(b) && (hasNoteText(b) || b.type === "image" || ("file" in b && !!b.file)));
	const byId = new Map(blocks.map((b) => [b.id, b]));
	const byPath = new Map<string, Block>();
	const byName = new Map<string, Block[]>();
	const byTitle = new Map<string, Block[]>();
	for (const b of linkable) {
		const path = ("file" in b && b.file) || (hasNoteText(b) ? noteFilePath(b) : "");
		if (path) {
			byPath.set(path.toLowerCase(), b);
			const list = byName.get(base(path).toLowerCase()) ?? [];
			list.push(b);
			byName.set(base(path).toLowerCase(), list);
		}
		const title = blockTitle(b).trim().toLowerCase();
		if (title) byTitle.set(title, [...(byTitle.get(title) ?? []), b]);
	}

	const wanted: string[] = [];
	const unresolved: string[] = [];
	const add = (id: string) => {
		if (!wanted.includes(id)) wanted.push(id);
	};
	for (const id of actionBlocks) add(id);

	for (const raw of instructions.match(FILE_TOKEN) ?? []) {
		const token = raw.toLowerCase();
		const hit = byPath.get(token) ?? (token.startsWith("canvas/") ? undefined : byPath.get(`canvas/${token}`)) ?? (byName.get(base(token))?.length === 1 ? byName.get(base(token))![0] : undefined);
		if (hit) add(hit.id);
		else if (!unresolved.includes(raw) && !actionFiles.some((f) => f.toLowerCase().endsWith(token))) unresolved.push(raw);
	}
	for (const id of instructions.match(BLOCK_ID) ?? []) {
		const hit = byId.get(id);
		if (hit && contextual(hit)) add(hit.id);
	}
	for (const m of instructions.matchAll(QUOTED)) {
		const hits = byTitle.get(m[1]!.trim().toLowerCase());
		if (hits?.length === 1) add(hits[0]!.id);
	}

	const kept = wanted.slice(0, SPEC_BLOCK_CAP);
	for (const id of wanted.slice(SPEC_BLOCK_CAP)) unresolved.push(blockTitle(byId.get(id) as Block) || id);
	return { blocks: kept, files: [...actionFiles], unresolved };
}
