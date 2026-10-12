import { existsSync, lchownSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { isValidContainerSlug, PROGRESS_FILE, parseProgressFile, readReport, REPORT_FILE } from "@yard/shared";
import { Block, type BlockOf, BlockPath, blocksMap, emptySpot, hasNoteText, type MeasureBlock, NOTE_MAX_HEIGHT, nearestFreeSpot, noteFilePath, noteFragmentName, noteHeightFor, parseDocId, PROTOTYPE_MANIFEST, PrototypeDir, readBlocks, roundDir, specImages } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { ConflictActor, ConflictRecord, WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import type { BoxManager } from "../box/manager.ts";
import { readBlockBase, writeBlockBase } from "../conflicts/bases.ts";
import { decide, kindOf } from "../conflicts/reconcile.ts";
import type { ConflictStore } from "../conflicts/store.ts";
import type { DocStore } from "../doc/store.ts";
import { safeCopy, safeList, safeRead, safeReadText, safeWrite } from "../fs/safe.ts";
import { ARCHIVED_DIR, archivedDir, containerDir, isValidRepoSlug, repoDir, worktreeDir } from "../fs/layout.ts";
import { ensureDir, type Owner } from "../fs/ops.ts";
import { assertBranch, type GitOps } from "../git/ops.ts";
import type { Git } from "../git/run.ts";
import { log } from "../log.ts";
import { parkNodeModules, restoreNodeModules } from "./deps-cache.ts";
import { RpcError } from "../rpc.ts";

/** What a container's own history repo tracks: its spec and canvas, never its worktrees. */
export const CONTAINER_EXCLUDE = ["/*", "!/spec.md", "!/canvas", "!/uploads", "!/prototypes", "!/.yard", "/.yard/docs/", "/.yard/run/", "/.yard/snapshot.json", "/.yard/bases/", "/.yard/conflicts/"].join("\n");

export interface ContainerDeps {
	boxes: BoxManager;
	git: Git;
	gitOps: GitOps;
	docs: DocStore;
	owner(account: WorkspaceAccount): Owner;
	chown(path: string, account: WorkspaceAccount): void;
	trashDir: string;
	/** Where what cannot be merged on "Take into workspace" is kept. Without it, the project's version is written over the workspace's. */
	conflicts?: ConflictStore;
}

export interface ContainerRepo {
	slug: string;
	mode: "worktree" | "readonly";
	branch: string;
	base: string;
}

function assertSlug(slug: string): void {
	if (!isValidContainerSlug(slug)) throw new RpcError("invalid_container", "invalid container");
}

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
const MAX_FILE = 64 * 1024 * 1024;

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
		if (!block || block.type === "container" || block.type === "setup" || block.type === "chatlog" || block.type === "mirror") continue;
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

/**
 * The blocks a new project may be seeded from: those of the sheet it was made from (the workspace canvas when
 * `sheet` is null), with each mirror there replaced by its source block (and, for a group, the source's members),
 * read from the source's own sheet. Only sources in `sources` (the documents the creator may open, decided by the
 * API) are read; any other mirror is left out. `alias` maps a mirror's id to its source block's id.
 */
async function seedSource(deps: Pick<ContainerDeps, "docs">, account: WorkspaceAccount, sheet: string | null, ids: string[], sources: string[]) {
	const home = await deps.docs.open({ workspaceId: account.workspaceId, container: null, sheet });
	const source = new Map<string, Block>();
	const docOf = Object.assign(new Map<string, CanvasDocLike>(), { alias: new Map<string, string>() });
	for (const block of readBlocks(home.doc)) {
		source.set(block.id, block);
		docOf.set(block.id, home);
	}
	const mirrors = [...source.values()].filter((b): b is Extract<Block, { type: "mirror" }> => b.type === "mirror" && !b.hidden);
	for (const mirror of mirrors) {
		const ref = parseDocId(mirror.source.doc);
		if (!ref || ref.container || ref.workspaceId !== account.workspaceId || !sources.includes(mirror.source.doc)) continue;
		// Only mirrors that are asked for, or sit in a group that is, are read.
		if (!ids.includes(mirror.id) && !(mirror.parent && ids.includes(mirror.parent))) continue;
		const other = await deps.docs.open({ workspaceId: account.workspaceId, container: null, sheet: ref.sheet });
		const blocks = readBlocks(other.doc);
		const original = blocks.find((b) => b.id === mirror.source.block);
		if (!original || source.has(original.id)) continue;
		// The source as this sheet shows it: in the mirror's place, in the mirror's group.
		const { parent: _parent, ...rest } = original;
		source.set(original.id, Block.parse({ ...rest, x: mirror.x, y: mirror.y, ...(mirror.parent ? { parent: mirror.parent } : {}) }));
		docOf.set(original.id, other);
		docOf.alias.set(mirror.id, original.id);
		if (mirror.parent && ids.includes(mirror.parent)) ids.push(original.id);
		// A mirrored group brings its own members along.
		const inside = new Set([original.id]);
		for (let grew = true; grew; ) {
			grew = false;
			for (const b of blocks) {
				if (b.parent && inside.has(b.parent) && !inside.has(b.id) && !source.has(b.id)) {
					inside.add(b.id);
					source.set(b.id, b);
					docOf.set(b.id, other);
					grew = true;
				}
			}
		}
	}
	return { source, docOf };
}

type CanvasDocLike = Awaited<ReturnType<DocStore["open"]>>;

/** Creates a container: directory, history repo, linked blocks, worktrees and box. Safe to call again after a partial failure. */
export async function createContainer(
	deps: ContainerDeps,
	account: WorkspaceAccount,
	input: { slug: string; repos: ContainerRepo[]; blockIds: string[]; attachments: string[]; gpu?: boolean; sheet?: string | null; sources?: string[]; spec?: string },
): Promise<{ path: string; spec: BoxSpec }> {
	assertSlug(input.slug);
	const owner = deps.owner(account);
	const dir = containerDir(account, input.slug);
	for (const sub of ["", "canvas", ".yard", ".yard/canvas", ".yard/docs", ".yard/attachments"]) ensureDir(account.home, join(input.slug, sub), owner);

	// Seed the container's canvas files from the blocks of the sheet it was made from before the document is first opened.
	const { source, docOf } = await seedSource(deps, account, input.sheet ?? null, input.blockIds, input.sources ?? []);
	// A mirror asked for stands for its source.
	const wanted = new Set(input.blockIds.map((id) => docOf.alias.get(id) ?? id));
	for (let grew = true; grew; ) {
		grew = false;
		for (const block of source.values()) if (block.parent && wanted.has(block.parent) && !wanted.has(block.id)) grew = !!wanted.add(block.id);
	}
	let slot = 0;
	/** Cards this call placed, so the next one is not put on top of them. */
	const placed: Block[] = [];
	const measure = measureNotes((b) => {
		const workspace = docOf.get(b.id);
		return workspace ? fragmentToMarkdown(workspace.doc.getXmlFragment(noteFragmentName(b.id))) : undefined;
	});
	for (const id of wanted) {
		const block = source.get(id);
		if (!block || block.type === "container" || block.type === "setup" || block.type === "chatlog" || block.type === "mirror") continue;
		const workspace = docOf.get(id)!;
		const metaFile = `.yard/canvas/${id}.json`;
		if (safeRead(dir, metaFile, 1) !== null) continue;
		// A block inside a group keeps its place in the group's own space (`groupLayout`).
		const spot = block.parent ? { x: block.x, y: block.y } : cardSpot(placed, slot++, block.w, block.h ?? measure(block) ?? 160, measure);
		const { file: noteFile, ...rest } = block as Block & { file?: string };
		const copy = Block.parse({ ...(hasNoteText(block) ? rest : linkedPrototype(block)), x: spot.x, y: spot.y, origin: id });
		placed.push(copy);
		safeWrite(dir, metaFile, `${JSON.stringify(copy, null, 2)}\n`);
		// What the project starts from is kept as its base, so "Take into workspace" can merge instead of overwrite.
		const chown = (abs: string) => deps.chown(abs, account);
		if (hasNoteText(block)) {
			const markdown = fragmentToMarkdown(workspace.doc.getXmlFragment(noteFragmentName(id)));
			safeWrite(dir, noteFilePath(copy), markdown);
			writeBlockBase(dir, id, markdown, chown);
		} else if ((block.type === "image" || block.type === "file") && block.file) {
			try {
				if (safeCopy(account.home, block.file, dir, block.file)) {
					const data = safeRead(dir, block.file, MAX_FILE);
					if (data) writeBlockBase(dir, id, data, chown);
				}
			} catch (err) {
				log.warn("block_file_copy_failed", { block: id, error: String(err) });
			}
		} else if (block.type === "prototype") {
			// The pages travel with it: the project's agent builds from them, not only from the pictures.
			try {
				copyPrototypeRound(account.home, dir, block);
			} catch (err) {
				log.warn("prototype_copy_failed", { block: id, error: String(err) });
			}
		}
		void noteFile;
	}
	for (const path of input.attachments) {
		try {
			const name = path.split("/").pop() ?? "";
			if (name && name !== "." && name !== "..") safeCopy(account.home, path, dir, `.yard/attachments/${name}`);
		} catch (err) {
			log.warn("attachment_copy_failed", { path, error: String(err) });
		}
	}
	// A project made from a spec block starts with that spec. Only on the first call: a retry never overwrites what was written since.
	if (safeRead(dir, "spec.md", 1) === null) {
		safeWrite(dir, "spec.md", input.spec ?? "");
		// The pictures it shows are files of the workspace (or of the sheet it was on): the project gets its own copies at the same paths.
		const prefix = input.sheet ? `sheets/${input.sheet}/` : "";
		for (const image of specImages(input.spec ?? "").slice(0, 100)) {
			if (!BlockPath.safeParse(image.path).success || image.path.startsWith(".yard/")) continue;
			try {
				if (!safeCopy(account.home, `${prefix}${image.path}`, dir, image.path) && prefix) safeCopy(account.home, image.path, dir, image.path);
			} catch (err) {
				log.warn("spec_image_copy_failed", { path: image.path, error: String(err) });
			}
		}
	}
	deps.chown(dir, account);

	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug, { gpu: input.gpu }));
	await deps.gitOps.initHistoryRepo(spec, dir, CONTAINER_EXCLUDE);

	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, repo.slug);
		if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${repo.slug} is not cloned in this workspace yet.`);
		const target = worktreeDir(account, input.slug, repo.slug);
		if (repo.mode === "worktree") await deps.gitOps.addWorktree(spec, primary, target, assertBranch(repo.branch), repo.base);
		else await deps.gitOps.addDetachedWorktree(spec, primary, target, repo.base);
		await withDependencies(deps, spec, account, primary, repo.slug, target);
	}
	deps.chown(join(dir, ".git", "info"), account);
	return { path: dir, spec };
}

/** A checkout that has just been made gets the dependencies installed for its lockfile before (`deps-cache.ts`). */
async function withDependencies(deps: Pick<ContainerDeps, "boxes" | "gitOps">, spec: BoxSpec, account: WorkspaceAccount, primary: string, repo: string, target: string): Promise<void> {
	const siblings = (await deps.gitOps.listWorktrees(spec, primary).catch(() => [])).map((w) => w.path);
	await restoreNodeModules({ driver: deps.boxes.driver }, spec, account, repo, target, siblings);
}

/** Drops a checkout, its dependencies moved aside first so the next checkout of the same lockfile has them. */
async function dropCheckout(deps: Pick<ContainerDeps, "boxes" | "gitOps">, workspaceSpec: BoxSpec, account: WorkspaceAccount, slug: string, repo: { slug: string; branch: string; deleteBranch: boolean }): Promise<void> {
	const target = worktreeDir(account, slug, repo.slug);
	if (existsSync(join(target, "node_modules"))) await parkNodeModules({ driver: deps.boxes.driver }, workspaceSpec, account, repo.slug, target);
	await deps.gitOps
		.removeWorktree(workspaceSpec, repoDir(account, repo.slug), target, { deleteBranch: repo.deleteBranch ? repo.branch : undefined })
		.catch((err) => log.warn("worktree_remove_failed", { repo: repo.slug, error: String(err) }));
}

/** Per-worktree branch state, measured against the branch's base. */
export async function containerStatus(deps: Pick<ContainerDeps, "boxes" | "git" | "gitOps">, account: WorkspaceAccount, slug: string, repos: { slug: string; base: string }[]) {
	assertSlug(slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, slug));
	const out = [];
	for (const repo of repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		const dir = worktreeDir(account, slug, repo.slug);
		if (!existsSync(join(dir, ".git"))) continue;
		const status = await deps.gitOps.status(spec, dir, repo.base);
		const mergeBase = (await deps.git.run(spec, dir, ["merge-base", repo.base, "HEAD"], { allowFail: true })).stdout.trim() || repo.base;
		const stat = (await deps.git.run(spec, dir, ["diff", "--shortstat", mergeBase], { allowFail: true })).stdout;
		const commits = Number((await deps.git.run(spec, dir, ["rev-list", "--count", `${mergeBase}..HEAD`], { allowFail: true })).stdout.trim() || 0);
		const pushed = !!status.branch && status.upstream === `origin/${status.branch}`;
		out.push({
			slug: repo.slug,
			branch: status.branch,
			additions: Number(stat.match(/(\d+) insertion/)?.[1] ?? 0),
			deletions: Number(stat.match(/(\d+) deletion/)?.[1] ?? 0),
			dirty: status.dirty,
			commits,
			pushed,
			unpushed: pushed ? status.ahead : commits,
			aheadBase: status.aheadBase,
			behindBase: status.behindBase,
			upstreamBehind: pushed ? status.behind : 0,
			operation: status.operation,
			conflicted: status.conflicted,
		});
	}
	const dir = containerDir(account, slug);
	return { repos: out, progress: parseProgressFile(safeReadText(dir, PROGRESS_FILE)), report: readReport(safeReadText(dir, REPORT_FILE)) };
}

/** Removes worktree checkouts of a container that is done. The directory, spec and canvas stay. */
export async function dropWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repos: { slug: string; branch: string; deleteBranch: boolean }[] }): Promise<void> {
	assertSlug(input.slug);
	const workspaceSpec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		await dropCheckout(deps, workspaceSpec, account, input.slug, repo);
	}
}

/** Checks worktrees out again (the container is being worked on once more). Ones that are still there are left alone. */
export async function restoreWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<void> {
	assertSlug(input.slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, repo.slug);
		if (!existsSync(join(primary, ".git"))) continue;
		const target = worktreeDir(account, input.slug, repo.slug);
		if (repo.mode === "worktree") await deps.gitOps.addWorktree(spec, primary, target, assertBranch(repo.branch), repo.base);
		else await deps.gitOps.addDetachedWorktree(spec, primary, target, repo.base);
		await withDependencies(deps, spec, account, primary, repo.slug, target);
	}
}

/**
 * Checks repositories out in a container that exists. A read-only checkout asked for as a worktree is put on its
 * branch in place, keeping whatever is in it. Answers the branch each checkout is on (null when detached).
 */
export async function attachRepos(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "chown">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<{ slug: string; branch: string | null }[]> {
	assertSlug(input.slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	const out = [];
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, repo.slug);
		if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${repo.slug} is not cloned in this workspace yet.`);
		const target = worktreeDir(account, input.slug, repo.slug);
		if (existsSync(join(target, ".git"))) {
			if (repo.mode === "worktree") await deps.gitOps.promoteWorktree(spec, primary, target, assertBranch(repo.branch));
		} else if (repo.mode === "worktree") await deps.gitOps.addWorktree(spec, primary, target, assertBranch(repo.branch), repo.base);
		else await deps.gitOps.addDetachedWorktree(spec, primary, target, repo.base);
		await withDependencies(deps, spec, account, primary, repo.slug, target);
		out.push({ slug: repo.slug, branch: (await deps.gitOps.status(spec, target)).branch });
	}
	deps.chown(join(containerDir(account, input.slug), ".git", "info"), account);
	return out;
}

/** Renames a worktree's branch for the name an AI suggested, while it is not pushed (`GitOps.renameBranch`). */
export async function renameWorktreeBranch(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repo: string; from: string; to: string }): Promise<{ renamed: boolean; reason?: string }> {
	assertSlug(input.slug);
	if (!isValidRepoSlug(input.repo)) throw new RpcError("invalid_repo", "invalid repo");
	const primary = repoDir(account, input.repo);
	const target = worktreeDir(account, input.slug, input.repo);
	if (!existsSync(join(primary, ".git")) || !existsSync(join(target, ".git"))) return { renamed: false, reason: "no_worktree" };
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	return deps.gitOps.renameBranch(spec, primary, target, input.from, input.to);
}

/**
 * Every checkout of a workspace repository directly inside a container's directory, whoever made it. git records
 * the path it was made with: the host's, or the box's `~/workspace/…` for one an agent made in its box. One in a
 * directory of another name (`<slug>/atlas-wt`) is moved to `<slug>/<repo>`, where Yard keeps it, when that is free.
 */
export async function scanWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, slug: string): Promise<{ repo: string; dir: string; branch: string | null }[]> {
	assertSlug(slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	const dir = containerDir(account, slug);
	const prefixes = [...new Set([dir, deps.boxes.driver.boxPath(spec, dir)])].map((p) => `${p.replace(/\/+$/, "")}/`);
	const out = [];
	for (const repo of safeList(account.home, "repos")) {
		if (!isValidRepoSlug(repo)) continue;
		const primary = repoDir(account, repo);
		if (!existsSync(join(primary, ".git"))) continue;
		for (const entry of await deps.gitOps.listWorktrees(spec, primary)) {
			const prefix = prefixes.find((p) => entry.path.startsWith(p));
			const name = prefix ? entry.path.slice(prefix.length) : "";
			if (!name || name.includes("/") || !isValidRepoSlug(name)) continue;
			let at = name;
			if (name !== repo && !existsSync(worktreeDir(account, slug, repo))) {
				try {
					await deps.gitOps.moveWorktree(spec, primary, entry.path, worktreeDir(account, slug, repo));
					log.info("worktree_moved", { container: slug, repo, from: name });
					at = repo;
				} catch (err) {
					log.warn("worktree_move_failed", { container: slug, repo, from: name, error: String(err) });
				}
			}
			out.push({ repo, dir: at, branch: entry.branch });
		}
	}
	return out;
}

/**
 * Closes a container: its worktrees and box go, and its directory — spec,
 * canvas, history and whatever was made in it — moves to `~/.archived/<slug>`.
 */
export async function closeContainer(deps: ContainerDeps, account: WorkspaceAccount, input: { slug: string; repos: { slug: string; branch: string; deleteBranch: boolean }[] }): Promise<void> {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	await deps.docs.closeDoc({ workspaceId: account.workspaceId, container: input.slug });
	await dropWorktrees(deps, account, input);
	await deps.boxes.remove(deps.boxes.spec(account, input.slug).id).catch(() => {});
	if (!existsSync(dir)) return;
	const target = archivedDir(account, input.slug);
	ensureDir(account.home, ARCHIVED_DIR, deps.owner(account));
	// A leftover from an earlier close under the same name goes to trash rather than being merged into.
	if (existsSync(target)) {
		mkdirSync(deps.trashDir, { recursive: true });
		renameSync(target, join(deps.trashDir, `${account.user}-${input.slug}-${Date.now()}`));
	}
	renameSync(dir, target);
}

/** Brings a closed container back to where it was, with its worktrees checked out again. */
export async function reopenContainer(deps: ContainerDeps, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<void> {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	const from = archivedDir(account, input.slug);
	if (!existsSync(dir)) {
		if (!existsSync(from)) throw new RpcError("not_found", "This container's files are no longer in the archive.");
		renameSync(from, dir);
	}
	await restoreWorktrees(deps, account, input);
}

/** Removes a container's runtime: box, worktrees, live document. Its directory goes to trash for a grace period. */
export async function removeContainer(
	deps: ContainerDeps,
	account: WorkspaceAccount,
	input: { slug: string; repos: { slug: string; branch: string; deleteBranch: boolean }[] },
): Promise<void> {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	await deps.docs.closeDoc({ workspaceId: account.workspaceId, container: input.slug });
	const workspaceSpec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		await dropCheckout(deps, workspaceSpec, account, input.slug, repo);
	}
	await deps.boxes.remove(deps.boxes.spec(account, input.slug).id).catch(() => {});
	// A closed container's directory is in the archive instead.
	for (const [at, tag] of [[dir, ""], [archivedDir(account, input.slug), "-archived"]] as const) {
		if (!existsSync(at)) continue;
		mkdirSync(deps.trashDir, { recursive: true });
		renameSync(at, join(deps.trashDir, `${account.user}-${input.slug}${tag}-${Date.now()}`));
	}
}

/** The spec as it is on disk right now. */
export function readSpec(account: WorkspaceAccount, slug: string): string {
	assertSlug(slug);
	return safeReadText(containerDir(account, slug), "spec.md") ?? "";
}
