/** What a project is made from, linked into it: blocks of a canvas (notes, docs, prototypes, files), context files and attachments. */
import { createHash } from "node:crypto";
import { lchownSync } from "node:fs";
import { dirname, join } from "node:path";
import { Block, type BlockOf, linkable, blocksMap, emptySpot, hasNoteText, type MeasureBlock, NOTE_MAX_HEIGHT, nearestFreeSpot, noteFilePath, noteFragmentName, noteHeightFor, PROTOTYPE_MANIFEST, PrototypeDir, readBlocks, roundDir } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { ContextManifestEntry, type ConflictActor, type ConflictRecord, type ProjectPlan, type WorkspaceAccount } from "@yard/shared/protocol";
import { z } from "zod";
import { readBlockBase, writeBlockBase } from "../conflicts/bases.ts";
import { decide, kindOf } from "../conflicts/reconcile.ts";
import { safeCopy, safeList, safeRead, safeReadText, safeWrite } from "../fs/safe.ts";
import { containerDir } from "../fs/layout.ts";
import { ensureDir } from "../fs/ops.ts";
import { log } from "../log.ts";
import { assertSlug, type ContainerDeps } from "./project-types.ts";

/**
 * Where a linked card lands on a container canvas: its slot in two columns, as in the design, or the nearest free
 * place to it when the card (a wide note, a whole group) would cover one already there.
 */
const cardSpot = (placed: Block[], index: number, w: number, h: number, measure: MeasureBlock) =>
	nearestFreeSpot(placed, w, h, { x: 30 + (index % 2) * 250, y: 44 + Math.floor(index / 2) * 130 }, { measure });

/** About how tall a block is drawn when it sizes itself: a note from its text (`textOf`), anything else as assumed. */
const measureNotes =
	(textOf: (b: Block) => string | undefined): MeasureBlock =>
	(b) => {
		const text = hasNoteText(b) ? textOf(b) : undefined;
		return text === undefined ? undefined : Math.min(NOTE_MAX_HEIGHT, noteHeightFor(text, b.w));
	};

/** Big enough for the pictures and files blocks point at. */
export const MAX_FILE = 64 * 1024 * 1024;
/** An attachment copied into a new project: `safeCopy`'s own bound. */
export const MAX_ATTACHMENT = 512 * 1024 * 1024;

const sameBytes = (a: Buffer | null, b: Buffer | null) => !!a && !!b && a.equals(b);

/**
 * A prototype linked into a project brings its pages, not only its pictures: the current round's folder (pages,
 * `assets/`, `shots/`) and the manifest are copied to the same path in the project's directory. A file already there
 * is kept. Returns how many files were copied.
 */
export function copyPrototypeRound(fromDir: string, toDir: string, block: Pick<BlockOf<"prototype">, "dir" | "round">): number {
	if (!PrototypeDir.safeParse(block.dir).success || block.round < 1) return 0;
	let copied = 0;
	const copy = (rel: string) => {
		if (copied < 2000 && safeRead(toDir, rel, 1) === null && safeCopy(fromDir, rel, toDir, rel, MAX_FILE)) copied++;
	};
	const walk = (rel: string, depth: number) => {
		for (const name of safeList(fromDir, rel)) {
			if (name === "." || name === ".." || name.startsWith(".")) continue;
			const child = `${rel}/${name}`;
			// A directory lists its names; a file lists none and is copied.
			if (depth < 6 && safeRead(fromDir, child, 1) === null) walk(child, depth + 1);
			else copy(child);
		}
	};
	walk(roundDir(block.dir, block.round), 0);
	copy(`${block.dir}/${PROTOTYPE_MANIFEST}`);
	return copied;
}

/** The copy of a prototype block a project gets: the current round only (the earlier rounds' files stay in the workspace). */
const linkedPrototype = <B extends Block>(block: B): B => (block.type === "prototype" ? { ...block, rounds: [] } : block);

/**
 * Copies blocks between two canvas documents. Linking brings workspace
 * blocks into a container (remembering where each came from, and what each
 * looked like then: its base); syncing back brings a container's edits to
 * the workspace originals. When the workspace changed the same note or file
 * meanwhile, the two are merged against the base; what cannot be merged
 * becomes a conflict and the workspace's version stays until someone
 * decides. Without a base (linked before bases were kept) the container's
 * version is written over the workspace's, as it always was.
 */
export async function copyBlocks(
	deps: Pick<ContainerDeps, "docs" | "owner" | "chown" | "conflicts">,
	account: WorkspaceAccount,
	slug: string,
	direction: "link" | "syncBack",
	blockIds: string[],
	actor?: ConflictActor,
	/** Linking: the sheet the blocks are on (null: the workspace canvas). Taking back always goes to the workspace canvas. */
	sheet: string | null = null,
): Promise<{ copied: number; merged: number; conflicts: ConflictRecord[] }> {
	const workspaceRef = { workspaceId: account.workspaceId, container: null, sheet: direction === "link" ? sheet : null };
	const containerRef = { workspaceId: account.workspaceId, container: slug };
	const from = await deps.docs.open(direction === "link" ? workspaceRef : containerRef);
	const to = await deps.docs.open(direction === "link" ? containerRef : workspaceRef);
	const fromDir = direction === "link" ? account.home : containerDir(account, slug);
	const toDir = direction === "link" ? containerDir(account, slug) : account.home;
	const source = new Map(readBlocks(from.doc).map((b) => [b.id, b]));

	// A context travels with its children.
	const wanted = new Set(blockIds);
	for (const block of source.values()) if (block.parent && wanted.has(block.parent)) wanted.add(block.id);

	let copied = 0;
	let merged = 0;
	const conflicts: ConflictRecord[] = [];
	/** The text a workspace note gets on sync back: the project's, or the merge of both. */
	const noteText = new Map<string, string>();
	const projectDir = containerDir(account, slug);
	const chown = (abs: string) => deps.chown(abs, account);
	const project: ConflictActor = { ...actor, kind: "project", name: actor?.name ?? slug, container: slug };
	const workspaceSide: ConflictActor = { kind: "person", name: "The workspace" };
	const existing = readBlocks(to.doc);
	/** Blocks this call placed on the other canvas, so the next one is not put on top of them. */
	const arrived: Block[] = [];
	let slot = existing.filter((b) => !b.parent).length;
	const measure = measureNotes((b) => fragmentToMarkdown(to.doc.getXmlFragment(noteFragmentName(b.id))));
	for (const id of wanted) {
		const block = source.get(id);
		// A mirror is not linked: what it shows belongs to another sheet.
		if (!block || !linkable(block)) continue;
		// A prototype a project made stays in the project: it is never taken into the workspace.
		if (direction === "syncBack" && block.type === "prototype") continue;
		const markdown = hasNoteText(block) ? fragmentToMarkdown(from.doc.getXmlFragment(noteFragmentName(id))) : null;
		if (direction === "link" && block.type === "prototype") {
			try {
				if (copyPrototypeRound(fromDir, toDir, block) > 0) deps.chown(join(toDir, "prototypes"), account);
			} catch (err) {
				log.warn("prototype_copy_failed", { block: id, error: String(err) });
			}
		}

		// Files the block points at (an image, an attachment) are copied too, so each side is self-contained.
		if ((block.type === "image" || block.type === "file") && block.file) {
			try {
				if (direction === "syncBack") {
					const targetId = block.origin ?? id;
					const outcome = syncFileBack(account, slug, targetId, block.file, chown);
					if (outcome === "conflict") {
						const record = await outcomeConflict(deps, account, slug, targetId, block.file, project, workspaceSide);
						if (record) {
							conflicts.push(record);
							continue;
						}
					} else if (outcome === "merged") merged++;
				} else if (safeRead(toDir, block.file, 1) === null && safeCopy(fromDir, block.file, toDir, block.file)) {
					// Each side is self-contained; an existing file on the other side is kept.
					const owner = deps.owner(account);
					if (owner.chown) lchownSync(join(toDir, block.file), owner.uid, owner.gid);
				}
				// What the project starts from (linking), or what the two sides agree on now (taken back).
				const now = safeRead(direction === "link" ? fromDir : toDir, block.file, MAX_FILE);
				if (now && sameBytes(now, safeRead(projectDir, block.file, MAX_FILE))) writeBlockBase(projectDir, direction === "link" ? id : (block.origin ?? id), now, chown);
			} catch (err) {
				log.warn("block_file_copy_failed", { block: id, error: String(err) });
			}
		}

		if (direction === "syncBack" && hasNoteText(block) && markdown !== null) {
			const targetId = block.origin ?? id;
			const target = existing.find((b) => b.id === targetId);
			const base = target ? (readBlockBase(projectDir, targetId)?.toString("utf8") ?? null) : null;
			if (target && hasNoteText(target) && base !== null) {
				const current = fragmentToMarkdown(to.doc.getXmlFragment(noteFragmentName(targetId)));
				const outcome = decide(noteFilePath(target), Buffer.from(base), Buffer.from(current), Buffer.from(markdown));
				if (outcome.action === "conflict" && deps.conflicts) {
					conflicts.push(
						await deps.conflicts.create({
							account,
							container: null,
							path: noteFilePath(target),
							kind: "text",
							source: "sync-back",
							blockId: targetId,
							ours: workspaceSide,
							theirs: project,
							base,
							oursData: current,
							theirsData: markdown,
							key: `sync:${slug}:${targetId}`,
							followUp: { blockBase: { container: slug, blockId: targetId } },
						}),
					);
					// The workspace note stays as it is, and so does the project's: it is still a local edit there.
					continue;
				}
				if (outcome.action === "write") {
					noteText.set(targetId, outcome.data.toString("utf8"));
					if (outcome.merged) merged++;
				} else if (outcome.action === "keep") noteText.set(targetId, current);
			}
			// Both sides agree on this text now: the project's next changes are measured from it.
			writeBlockBase(projectDir, targetId, markdown, chown);
		}

		if (direction === "link") {
			const already = existing.find((b) => b.id === id);
			const h = block.h ?? (markdown !== null ? measureNotes(() => markdown)(block) : undefined) ?? 160;
			// A block inside a group keeps its place in the group's own space (`groupLayout`).
			const spot = already ?? (block.parent ? { x: block.x, y: block.y } : cardSpot([...existing, ...arrived], slot++, block.w, h, measure));
			const { localEdit: _l, ...rest } = block;
			const next = Block.parse({ ...linkedPrototype(rest as Block), x: spot.x, y: spot.y, origin: id });
			to.doc.transact(() => blocksMap(to.doc).set(id, next), "runner");
			if (!already) arrived.push(next);
		} else {
			const targetId = block.origin ?? id;
			const target = existing.find((b) => b.id === targetId);
			// The workspace keeps its own position and grouping; only content comes back.
			const { origin: _o, localEdit: _l, x: _x, y: _y, w, h, parent, ...content } = block;
			let next: Block;
			if (target) next = Block.parse({ ...target, ...content, id: targetId });
			else {
				// Made in the project and new to the workspace. It stays in its group when the group comes along (or is
				// already there); otherwise it gets a free spot, not the coordinates it had on the other canvas.
				const group = parent && (wanted.has(parent) || existing.some((b) => b.id === parent)) ? parent : undefined;
				const spot = group ? { x: _x, y: _y } : emptySpot([...existing, ...arrived], w, h ?? (markdown !== null ? measureNotes(() => markdown)(block) : undefined) ?? 160, measure);
				next = Block.parse({ ...content, id: targetId, x: spot.x, y: spot.y, w, h, ...(group ? { parent: group } : {}) });
				arrived.push(next);
			}
			to.doc.transact(() => blocksMap(to.doc).set(targetId, next), "runner");
			const { localEdit: _gone, ...clean } = block;
			from.doc.transact(() => blocksMap(from.doc).set(id, Block.parse(clean)), "runner");
			void parent;
		}
		if (markdown !== null) {
			if (direction === "link") {
				applyMarkdownToFragment(to.doc.getXmlFragment(noteFragmentName(id)), markdown, "runner");
				writeBlockBase(projectDir, id, markdown, chown);
			} else applyMarkdownToFragment(to.doc.getXmlFragment(noteFragmentName(block.origin ?? id)), noteText.get(block.origin ?? id) ?? markdown, "runner");
		}
		copied++;
	}
	return { copied, merged, conflicts };
}

/**
 * Taking a project's version of a file back over the workspace's: `write` when the workspace still has what the
 * project started from (or nothing), `same` when there is nothing to bring, `merged` for text both changed that
 * merged, `conflict` when both changed it otherwise. Without a known base the project's version is not written
 * over a different workspace file (as before: each side keeps its own).
 */
function syncFileBack(account: WorkspaceAccount, slug: string, blockId: string, path: string, chown: (abs: string) => void): "write" | "same" | "merged" | "conflict" {
	const projectDir = containerDir(account, slug);
	const theirs = safeRead(projectDir, path, MAX_FILE);
	if (theirs === null) return "same";
	const ours = safeRead(account.home, path, MAX_FILE);
	const outcome = decide(path, readBlockBase(projectDir, blockId), ours, theirs);
	if (outcome.action === "write") {
		chown(safeWrite(account.home, path, outcome.data));
		return outcome.merged ? "merged" : "write";
	}
	return outcome.action === "conflict" ? "conflict" : "same";
}

async function outcomeConflict(deps: Pick<ContainerDeps, "conflicts">, account: WorkspaceAccount, slug: string, blockId: string, path: string, project: ConflictActor, workspace: ConflictActor): Promise<ConflictRecord | null> {
	if (!deps.conflicts) return null;
	const projectDir = containerDir(account, slug);
	const base = readBlockBase(projectDir, blockId);
	const ours = safeRead(account.home, path, MAX_FILE);
	const theirs = safeRead(projectDir, path, MAX_FILE);
	if (!ours || !theirs) return null;
	return deps.conflicts.create({
		account,
		container: null,
		path,
		kind: kindOf(path, base, ours, theirs),
		source: "sync-back",
		blockId,
		ours: workspace,
		theirs: project,
		base,
		oursData: ours,
		theirsData: theirs,
		key: `sync:${slug}:${blockId}`,
		followUp: { blockBase: { container: slug, blockId } },
	});
}

/** Where a project keeps the manifest of what it was given (`ContextManifestEntry[]`), from its directory. */
export const CONTEXT_MANIFEST = ".yard/context.json";

/**
 * Writes a file of a project and gives it to the workspace user: the directories it needs are made for that user
 * (`ensureDir`), and only the file itself goes through `chown`. Never the project directory as a whole: that would
 * re-own its agents' temp folders under `.yard/scratch/` (`claude-<uid>/`), which their CLI then refuses to use.
 */
export function writeOwned(deps: Pick<ContainerDeps, "owner" | "chown">, account: WorkspaceAccount, dir: string, rel: string, data: string | Uint8Array): void {
	const parent = dirname(rel);
	if (parent !== ".") ensureDir(dir, parent, deps.owner(account));
	deps.chown(safeWrite(dir, rel, data), account);
}

/** A file or directory of the home, copied to the same path in the project; what is there already is kept. Bounded like a prototype's round. */
function copyContextPath(fromDir: string, toDir: string, path: string, write: (rel: string, data: Buffer) => void): number {
	let copied = 0;
	const copy = (rel: string) => {
		if (copied >= 2000 || safeRead(toDir, rel, 1) !== null) return;
		const data = safeRead(fromDir, rel, MAX_FILE);
		if (data === null) return;
		write(rel, data);
		copied++;
	};
	const walk = (rel: string, depth: number) => {
		for (const name of safeList(fromDir, rel)) {
			if (name === "." || name === ".." || name.startsWith(".")) continue;
			const child = `${rel}/${name}`;
			if (depth < 6 && safeRead(fromDir, child, 1) === null) walk(child, depth + 1);
			else copy(child);
		}
	};
	if (path.endsWith("/")) walk(path.slice(0, -1), 0);
	else copy(path);
	return copied;
}

/**
 * Brings a context plan into a project: the blocks onto its canvas (`copyBlocks`, from the sheet each is on, with
 * their own files and bases), the other files to the same paths in its directory, the files Yard wrote for things
 * that have none, and the manifest of what it now has (`.yard/context.json`, merged with what it had). The one way
 * anything is linked into a project, when it is made and every time after.
 */
/** Measures attachments against their origins, and copies what is asked. Every path goes through the jail: a box can plant symlinks in both. */
export function syncAttachments(deps: Pick<ContainerDeps, "chown">, account: WorkspaceAccount, input: { slug: string; items: { id: string; path: string; origin: string; version: string | null; apply: "none" | "clean" | "force" }[] }): { items: { id: string; originVersion: string | null; changed: boolean; localEdits: boolean; originMissing: boolean; copied: boolean }[] } {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	const digest = (data: Buffer | null) => (data ? createHash("sha256").update(data).digest("hex") : null);
	const items = input.items.map((item) => {
		let origin: Buffer | null = null;
		let copy: Buffer | null = null;
		try {
			origin = safeRead(account.home, item.origin);
		} catch (err) {
			log.warn("attachment_origin_unread", { id: item.id, error: String(err) });
		}
		try {
			copy = safeRead(dir, item.path);
		} catch (err) {
			log.warn("attachment_copy_unread", { id: item.id, error: String(err) });
		}
		const originVersion = digest(origin);
		const copyVersion = digest(copy);
		const known = item.version ?? copyVersion;
		const changed = !!originVersion && originVersion !== known;
		const localEdits = !!known && !!copyVersion && copyVersion !== known;
		let version = known;
		let copied = false;
		if (origin && (item.apply === "force" || (item.apply === "clean" && changed && !localEdits))) {
			safeWrite(dir, item.path, origin);
			deps.chown(join(dir, item.path), account);
			version = originVersion;
			copied = true;
		}
		return { id: item.id, originVersion: version, changed: copied ? false : changed, localEdits: copied ? false : localEdits, originMissing: !origin, copied };
	});
	return { items };
}

export async function applyPlan(deps: Pick<ContainerDeps, "docs" | "owner" | "chown" | "conflicts">, account: WorkspaceAccount, slug: string, plan: ProjectPlan): Promise<{ copied: number; files: number }> {
	assertSlug(slug);
	const dir = containerDir(account, slug);
	let copied = 0;
	for (const group of plan.blocks) if (group.ids.length) copied += (await copyBlocks(deps, account, slug, "link", group.ids, undefined, group.sheet)).copied;
	let files = 0;
	const write = (rel: string, data: string | Uint8Array) => writeOwned(deps, account, dir, rel, data);
	for (const path of plan.files) {
		try {
			files += copyContextPath(account.home, dir, path, write);
		} catch (err) {
			log.warn("context_file_copy_failed", { path, error: String(err) });
		}
	}
	// Written fresh: a stat's last result or a monitor's last failure is as of now (under `.yard/run/`, which no history keeps).
	for (const file of plan.generated) {
		write(file.path, file.text);
		files++;
	}
	const before = ContextManifest.safeParse(JSON.parse(safeReadText(dir, CONTEXT_MANIFEST) ?? "[]"));
	const entries = new Map((before.success ? before.data : []).map((entry) => [entry.key, entry]));
	for (const entry of plan.manifest) entries.set(entry.key, entry);
	write(CONTEXT_MANIFEST, `${JSON.stringify([...entries.values()], null, 2)}\n`);
	return { copied, files };
}

const ContextManifest = z.array(ContextManifestEntry);
