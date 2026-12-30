import { createHash } from "node:crypto";
import { existsSync, lchownSync, lstatSync, mkdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { isValidContainerSlug, mainWorktreeSlug, PROGRESS_FILE, parseProgressFile, readReport, REPORT_FILE, SCRATCH_DIR } from "@yard/shared";
import { Block, type BlockOf, linkable, BlockPath, blocksMap, emptySpot, hasNoteText, type MeasureBlock, NOTE_MAX_HEIGHT, nearestFreeSpot, noteFilePath, noteFragmentName, noteHeightFor, parseDocId, PROTOTYPE_MANIFEST, PrototypeDir, readBlocks, roundDir, specImages } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { ContextManifestEntry, type ConflictActor, type ConflictRecord, type ProjectPlan, type WorkspaceAccount } from "@yard/shared/protocol";
import { z } from "zod";
import type { BoxSpec } from "../box/driver.ts";
import type { BoxManager } from "../box/manager.ts";
import { readBlockBase, writeBlockBase } from "../conflicts/bases.ts";
import { decide, kindOf } from "../conflicts/reconcile.ts";
import type { ConflictStore } from "../conflicts/store.ts";
import type { DocStore } from "../doc/store.ts";
import { safeCopy, safeList, safeRead, safeReadText, safeWrite } from "../fs/safe.ts";
import { archivedDir, checkoutDir, containerDir, isValidRepoSlug, repoDir, worktreeDir, worktreeRepoAt } from "../fs/layout.ts";
import { ensureDir, type Owner } from "../fs/ops.ts";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { ownTree } from "../posix/accounts.ts";
import { assertBranch, EMPTY_TREE, type GitOps } from "../git/ops.ts";
import type { Git, GitOptions } from "../git/run.ts";
import { log } from "../log.ts";
import { parkNodeModules, restoreNodeModules, shareNodeModules } from "./deps-cache.ts";
import { RpcError } from "../rpc.ts";

/** What a container's own history repo tracks: its spec and canvas, never its worktrees. */
export const CONTAINER_EXCLUDE = ["/*", "!/spec.md", "!/canvas", "!/uploads", "!/prototypes", "!/.yard", "/.yard/docs/", "/.yard/run/", "/.yard/snapshot.json", "/.yard/bases/", "/.yard/conflicts/", `/${SCRATCH_DIR}/`, "node_modules/"].join("\n");

/**
 * A project's scratch folder (`.yard/scratch/`), where its agent keeps throwaway files and its CLI's scratchpad: made
 * for the workspace user (group-writable like the rest of the directory, so every member's agent can write there),
 * and left out of history. A project made before the folder existed gets it, and its exclude list, on its next turn.
 */
export function ensureScratch(account: WorkspaceAccount, slug: string, owner: Owner): void {
	assertSlug(slug);
	const dir = containerDir(account, slug);
	// `<slug>/` on v1, its item bundle on v2.
	ensureDir(account.home, join(relative(account.home, dir), SCRATCH_DIR), owner);
	const exclude = safeReadText(dir, ".git/info/exclude");
	if (exclude !== null && !exclude.split("\n").includes(`/${SCRATCH_DIR}/`)) safeWrite(dir, ".git/info/exclude", `${CONTAINER_EXCLUDE}\n`);
}

/**
 * Before a person's turn: their agent CLI's temp folder in the project (`.yard/scratch/claude-<uid>/`, see the Claude
 * adapter) must be owned by the uid the CLI runs as, or the CLI refuses to start. One left owned by another uid (by a
 * runner from before `ownTree` kept out of the scratch folder) is given back with what is in it, never following a
 * link. Anything else at that name (a symlink, a file) is moved to the trash, its target untouched. Runs on the host.
 */
export function ensureAgentTmp(account: WorkspaceAccount, slug: string, member: Owner, trashDir: string, chown: (path: string, uid: number, gid: number) => void = lchownSync): void {
	assertSlug(slug);
	if (!member.chown) return;
	const name = `claude-${member.uid}`;
	let abs: string;
	let stat: ReturnType<typeof lstatSync>;
	try {
		// The scratch folder itself is proven inside the project: a box could have swapped it for a link.
		abs = assertEntryUnderRoot(containerDir(account, slug), `${SCRATCH_DIR}/${name}`);
		stat = lstatSync(abs);
	} catch {
		return;
	}
	if (stat.isDirectory() && stat.uid === member.uid) return;
	if (stat.isDirectory()) ownTree(abs, member.uid, member.gid, chown);
	else {
		try {
			mkdirSync(trashDir, { recursive: true });
			renameSync(abs, join(trashDir, `${account.user}-${slug}-${name}-${Date.now()}`));
		} catch (err) {
			log.warn("agent_tmp_repair_failed", { workspaceId: account.workspaceId, container: slug, uid: member.uid, error: String(err) });
			return;
		}
	}
	log.info("agent_tmp_repaired", { workspaceId: account.workspaceId, container: slug, uid: member.uid, was: stat.isDirectory() ? `owned by ${stat.uid}` : "not a directory" });
}

/**
 * Before a person's turn or terminal: the dependency directories of the project's worktrees must be open to the
 * workspace group, or `bun install` as another member fails with EACCES (`shareNodeModules` in `deps-cache.ts`). A few
 * `lstat`s per worktree when they are; otherwise the directories are repaired, nothing deleted. Runs on the host.
 */
export async function ensureSharedDependencies(account: WorkspaceAccount, slug: string, owner: Owner): Promise<void> {
	assertSlug(slug);
	if (!owner.chown || process.platform === "win32") return;
	const dir = containerDir(account, slug);
	for (const repo of safeList(dir, "")) {
		if (!isValidRepoSlug(repo)) continue;
		let target: string;
		try {
			target = assertEntryUnderRoot(dir, repo);
			if (!lstatSync(target).isDirectory() || !existsSync(join(target, ".git"))) continue;
		} catch {
			continue;
		}
		await shareNodeModules(repo, target, owner);
	}
}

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
	/** `direct`: the primary clone itself, on `branch` (no worktree); `<slug>/<repo>` is a link to `repos/<repo>`. */
	mode: "worktree" | "readonly" | "direct";
	branch: string;
	base: string;
	/** The repository's GitHub credentials, for its Git LFS files (`checkoutLfs`). Since 0.55.0. */
	auth?: GitOptions["auth"];
}

/** A repository set up without all of its Git LFS files: the worktree has pointer files for those. */
export interface SetupWarning {
	repo: string;
	text: string;
}

/** The clone a checkout comes from: a follow-up's directory (`<repo>--f<part>`) is the repository's second checkout. */
const cloneOf = mainWorktreeSlug;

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
/** An attachment copied into a new project: `safeCopy`'s own bound. */
const MAX_ATTACHMENT = 512 * 1024 * 1024;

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
function writeOwned(deps: Pick<ContainerDeps, "owner" | "chown">, account: WorkspaceAccount, dir: string, rel: string, data: string | Uint8Array): void {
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

/** Creates a container: directory, history repo, linked blocks, worktrees and box. Safe to call again after a partial failure. */
export async function createContainer(
	deps: ContainerDeps,
	account: WorkspaceAccount,
	input: { slug: string; repos: ContainerRepo[]; blockIds: string[]; attachments: string[]; gpu?: boolean; kvm?: boolean; sheet?: string | null; sources?: string[]; spec?: string; plan?: ProjectPlan },
): Promise<{ path: string; spec: BoxSpec; warnings: SetupWarning[] }> {
	assertSlug(input.slug);
	const owner = deps.owner(account);
	const dir = containerDir(account, input.slug);
	for (const sub of ["", "canvas", ".yard", ".yard/canvas", ".yard/docs", ".yard/attachments", SCRATCH_DIR]) ensureDir(account.home, join(relative(account.home, dir), sub), owner);

	for (const path of input.attachments) {
		try {
			const name = path.split("/").pop() ?? "";
			const data = name && name !== "." && name !== ".." ? safeRead(account.home, path, MAX_ATTACHMENT) : null;
			if (data !== null) writeOwned(deps, account, dir, `.yard/attachments/${name}`, data);
		} catch (err) {
			log.warn("attachment_copy_failed", { path, error: String(err) });
		}
	}
	// A project made from a spec block starts with that spec. Only on the first call: a retry never overwrites what was written since.
	if (safeRead(dir, "spec.md", 1) === null) {
		writeOwned(deps, account, dir, "spec.md", input.spec ?? "");
		// The pictures it shows are files of the workspace (or of the sheet it was on): the project gets its own copies at the same paths.
		const prefix = input.sheet ? `sheets/${input.sheet}/` : "";
		for (const image of specImages(input.spec ?? "").slice(0, 100)) {
			if (!BlockPath.safeParse(image.path).success || image.path.startsWith(".yard/")) continue;
			try {
				const data = safeRead(account.home, `${prefix}${image.path}`, MAX_FILE) ?? (prefix ? safeRead(account.home, image.path, MAX_FILE) : null);
				if (data !== null) writeOwned(deps, account, dir, image.path, data);
			} catch (err) {
				log.warn("spec_image_copy_failed", { path: image.path, error: String(err) });
			}
		}
	}
	// Only what this call wrote is chowned (`writeOwned`), never the directory as a whole: on a retry, its agents'
	// temp folders under `.yard/scratch/` are there already and keep their owners.

	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug, { gpu: input.gpu, kvm: input.kvm }));
	await setupStep(input.slug, null, "history repo", () => deps.gitOps.initHistoryRepo(spec, dir, CONTAINER_EXCLUDE));

	const warnings: SetupWarning[] = [];
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, cloneOf(repo.slug));
		if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${repo.slug} is not cloned in this workspace yet.`);
		const target = worktreeDir(account, input.slug, repo.slug);
		const options = { auth: repo.auth };
		const warning = await setupStep(input.slug, repo.slug, "worktree", () => checkout(deps, spec, account, input.slug, primary, target, repo, options));
		if (warning) {
			log.warn("container_setup_lfs", { slug: input.slug, repo: repo.slug, warning });
			warnings.push({ repo: repo.slug, text: warning });
		}
		await setupStep(input.slug, repo.slug, "dependencies", () => withDependencies(deps, spec, account, primary, repo.slug, target));
	}
	deps.chown(join(dir, ".git", "info"), account);
	// What it was made from, linked the way anything is linked later. An API from before plans names the blocks of one sheet.
	await applyPlan(deps, account, input.slug, input.plan ?? { blocks: [{ sheet: input.sheet ?? null, ids: input.blockIds }], files: [], generated: [], manifest: [] });
	return { path: dir, spec, warnings };
}

/** A checkout that has just been made gets the dependencies installed for its lockfile before (`deps-cache.ts`). */
/**
 * One step of setting a project up. A failure is logged as `container_setup_failed` with everything it left behind (a
 * git failure's detail: the command, its output, the PATH it had) where the runner's log is read, the terminal of
 * `yard runner start` included, and the error's detail names the step and repository for the API.
 */
async function setupStep<T>(slug: string, repo: string | null, step: string, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (err) {
		const detail = err instanceof RpcError ? err.detail : undefined;
		log.error("container_setup_failed", { slug, repo, step, code: err instanceof RpcError ? err.code : "internal", error: err instanceof Error ? err.message : String(err), ...detail });
		if (err instanceof RpcError) err.detail = { ...detail, step, ...(repo ? { repo } : {}) };
		throw err;
	}
}

/**
 * Checks one repository out for a project: a worktree on its branch, a detached read-only one, or (direct mode) the
 * primary clone itself, held for the project (`GitOps.holdPrimary`) and linked at `<slug>/<repo>` so every path
 * that names the project's checkout reaches `repos/<repo>`. No files are copied for a direct checkout.
 */
async function checkout(deps: Pick<ContainerDeps, "gitOps" | "owner">, spec: BoxSpec, account: WorkspaceAccount, slug: string, primary: string, target: string, repo: ContainerRepo, options: Pick<GitOptions, "auth"> = {}): Promise<string | null> {
	if (repo.mode === "worktree") return deps.gitOps.addWorktree(spec, primary, target, assertBranch(repo.branch), repo.base, options);
	if (repo.mode === "readonly") return deps.gitOps.addDetachedWorktree(spec, primary, target, repo.base, options);
	await deps.gitOps.holdPrimary(spec, primary, slug, assertBranch(repo.branch));
	if (!isLink(target)) {
		if (existsSync(target)) throw new RpcError("checkout_in_the_way", `${repo.slug} in this project is a folder already: it cannot be the repository's own checkout.`);
		// On layout v2 the place is under `.yard/worktrees/`, which may not be there yet.
		ensureDir(account.home, relative(account.home, dirname(target)), deps.owner(account));
		symlinkSync(relative(dirname(target), primary), target,process.platform === "win32" ? "junction" : undefined);
		const owner = deps.owner(account);
		if (owner.chown) lchownSync(target, owner.uid, owner.gid);
	}
	return null;
}

const isLink = (path: string): boolean => {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
};

async function withDependencies(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner">, spec: BoxSpec, account: WorkspaceAccount, primary: string, repo: string, target: string): Promise<void> {
	// The repository's own checkout (direct mode) has what it has: nothing is restored into it.
	if (isLink(target)) return;
	const siblings = (await deps.gitOps.listWorktrees(spec, primary).catch(() => [])).map((w) => w.path);
	const how = await restoreNodeModules({ driver: deps.boxes.driver }, spec, account, repo, target, siblings);
	// Moved in, they are still the installing member's; hard-linked, the workspace user's. Either way bun made them 0755.
	if (how) await shareNodeModules(repo, target, deps.owner(account), true);
}

/** Drops a checkout, its dependencies moved aside first so the next checkout of the same lockfile has them. */
async function dropCheckout(deps: Pick<ContainerDeps, "boxes" | "gitOps">, workspaceSpec: BoxSpec, account: WorkspaceAccount, slug: string, repo: { slug: string; branch: string; deleteBranch: boolean }): Promise<void> {
	const target = worktreeDir(account, slug, repo.slug);
	// The repository's own checkout (direct mode): the link goes and the clone is let go and locked again. Its files,
	// commits and branch stay where they are.
	if (isLink(target)) {
		rmSync(target, { force: true });
		await deps.gitOps.releasePrimary(workspaceSpec, repoDir(account, cloneOf(repo.slug)), slug).catch((err) => log.warn("direct_release_failed", { repo: repo.slug, error: String(err) }));
		return;
	}
	if (existsSync(join(target, "node_modules"))) await parkNodeModules({ driver: deps.boxes.driver }, workspaceSpec, account, repo.slug, target);
	await deps.gitOps
		.removeWorktree(workspaceSpec, repoDir(account, cloneOf(repo.slug)), target, { deleteBranch: repo.deleteBranch ? repo.branch : undefined })
		.catch((err) => log.warn("worktree_remove_failed", { repo: repo.slug, error: String(err) }));
}

/** Per-worktree branch state, measured against the branch's base. */
export async function containerStatus(deps: Pick<ContainerDeps, "boxes" | "git" | "gitOps">, account: WorkspaceAccount, slug: string, repos: { slug: string; base: string }[]) {
	assertSlug(slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, slug));
	const out = [];
	for (const repo of repos) {
		if (!isValidRepoSlug(repo.slug)) continue;
		const dir = checkoutDir(account, slug, repo.slug);
		if (!existsSync(join(dir, ".git"))) continue;
		const status = await deps.gitOps.status(spec, dir, repo.base);
		// A base that does not resolve is a repository that had no commit when the branch started: all of it is new.
		const hasBase = (await deps.git.run(spec, dir, ["rev-parse", "--verify", "-q", `${repo.base}^{commit}`], { allowFail: true })).code === 0;
		const mergeBase = hasBase ? (await deps.git.run(spec, dir, ["merge-base", repo.base, "HEAD"], { allowFail: true })).stdout.trim() || repo.base : EMPTY_TREE;
		const stat = (await deps.git.run(spec, dir, ["diff", "--shortstat", mergeBase], { allowFail: true })).stdout;
		const commits = Number((await deps.git.run(spec, dir, ["rev-list", "--count", hasBase ? `${mergeBase}..HEAD` : "HEAD"], { allowFail: true })).stdout.trim() || 0);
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
			head: status.head,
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
export async function restoreWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<void> {
	assertSlug(input.slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, cloneOf(repo.slug));
		if (!existsSync(join(primary, ".git"))) continue;
		const target = worktreeDir(account, input.slug, repo.slug);
		await checkout(deps, spec, account, input.slug, primary, target, repo);
		await withDependencies(deps, spec, account, primary, repo.slug, target);
	}
}

/**
 * Checks repositories out in a container that exists. A read-only checkout asked for as a worktree is put on its
 * branch in place, keeping whatever is in it. Answers the branch each checkout is on (null when detached).
 */
export async function attachRepos(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "chown" | "owner">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }): Promise<{ slug: string; branch: string | null }[]> {
	assertSlug(input.slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	const out = [];
	for (const repo of input.repos) {
		if (!isValidRepoSlug(repo.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const primary = repoDir(account, cloneOf(repo.slug));
		if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${repo.slug} is not cloned in this workspace yet.`);
		const target = worktreeDir(account, input.slug, repo.slug);
		if (existsSync(join(target, ".git")) && !isLink(target)) {
			if (repo.mode === "worktree") await deps.gitOps.promoteWorktree(spec, primary, target, assertBranch(repo.branch));
		} else await checkout(deps, spec, account, input.slug, primary, target, repo);
		await withDependencies(deps, spec, account, primary, repo.slug, target);
		out.push({ slug: repo.slug, branch: (await deps.gitOps.status(spec, target)).branch });
	}
	deps.chown(join(containerDir(account, input.slug), ".git", "info"), account);
	return out;
}

/**
 * A project's direct checkout becomes a worktree: its commits go on `branch` (`ctr/<slug>`), the clone goes back to
 * the workspace branch (`base`, `origin/<branch>`) and is let go (`GitOps.releaseToBranch`), and the link at
 * `<slug>/<repo>` is replaced by a worktree on `branch`, as any worktree project gets. Safe to call again after a
 * partial failure: a checkout that is a worktree already is only completed. Answers the LFS warning, if any.
 */
export async function switchToWorktree(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner">, account: WorkspaceAccount, input: { slug: string; repo: string; branch: string; base: string }): Promise<{ branch: string | null; warning: string | null }> {
	assertSlug(input.slug);
	if (!isValidRepoSlug(input.repo)) throw new RpcError("invalid_repo", "invalid repo");
	const branch = assertBranch(input.branch);
	const workspaceBranch = input.base.replace(/^origin\//, "");
	const primary = repoDir(account, cloneOf(input.repo));
	if (!existsSync(join(primary, ".git"))) throw new RpcError("repo_not_cloned", `${input.repo} is not cloned in this workspace yet.`);
	const target = worktreeDir(account, input.slug, input.repo);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	if (isLink(target)) {
		await deps.gitOps.releaseToBranch(spec, primary, input.slug, branch, workspaceBranch);
		rmSync(target, { force: true });
	} else if (existsSync(target) && !existsSync(join(target, ".git"))) {
		throw new RpcError("checkout_in_the_way", `${input.repo} in this project is a folder already: it cannot become a worktree.`);
	}
	const warning = await deps.gitOps.addWorktree(spec, primary, target, branch, input.base);
	await withDependencies(deps, spec, account, primary, input.repo, target);
	return { branch: (await deps.gitOps.status(spec, target)).branch, warning };
}

/** Renames a worktree's branch for the name an AI suggested, while it is not pushed (`GitOps.renameBranch`). */
export async function renameWorktreeBranch(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, input: { slug: string; repo: string; from: string; to: string }): Promise<{ renamed: boolean; reason?: string }> {
	assertSlug(input.slug);
	if (!isValidRepoSlug(input.repo)) throw new RpcError("invalid_repo", "invalid repo");
	const primary = repoDir(account, cloneOf(input.repo));
	const target = worktreeDir(account, input.slug, input.repo);
	if (!existsSync(join(primary, ".git")) || !existsSync(join(target, ".git"))) return { renamed: false, reason: "no_worktree" };
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, input.slug));
	return deps.gitOps.renameBranch(spec, primary, target, input.from, input.to);
}

/**
 * Every checkout of a workspace repository inside a container's directory, whoever made it. git records the path it
 * was made with: the host's, or the box's `~/workspace/…` for one an agent made in its box. One in a directory of
 * another name (`<slug>/atlas-wt`) is moved to `<slug>/<repo>`, where Yard keeps it, when that is free. One that
 * cannot be (that place is taken, or it is deeper: `<slug>/atlas/wt-fix`) is answered with `dir` its path inside the
 * container's directory: the API lists it as unmanaged, so work in it is not missed.
 */
export async function scanWorktrees(deps: Pick<ContainerDeps, "boxes" | "gitOps">, account: WorkspaceAccount, slug: string): Promise<{ repo: string; dir: string; branch: string | null }[]> {
	assertSlug(slug);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	const nameOf = nameInContainer(deps, account, spec, slug);
	const out = [];
	for (const repo of safeList(account.home, "repos")) {
		if (!isValidRepoSlug(repo)) continue;
		const primary = repoDir(account, repo);
		if (!existsSync(join(primary, ".git"))) continue;
		for (const entry of await deps.gitOps.listWorktrees(spec, primary)) {
			// Layout v2 (DM22): the item's checkouts are at `.yard/worktrees/KEY-n--<repo>`, Yard's own place for them.
			const moved = worktreeRepoAt(account, slug, entry.path, deps.boxes.driver.boxPath(spec, account.home));
			if (moved) {
				out.push({ repo, dir: moved, branch: entry.branch });
				continue;
			}
			const name = nameOf(entry.path);
			if (!name) continue;
			if (name.includes("/") || !isValidRepoSlug(name)) {
				out.push({ repo, dir: name, branch: entry.branch });
				continue;
			}
			let at = name;
			// A follow-up's checkout has its own place beside the repository's.
			if (name !== repo && cloneOf(name) !== repo && !existsSync(worktreeDir(account, slug, repo))) {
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
 * A checkout's path inside a container's directory, as git recorded it (the host's path, or the box's `~/workspace/…`
 * for one an agent made in its box), or "" when it is not inside it.
 */
function nameInContainer(deps: Pick<ContainerDeps, "boxes">, account: WorkspaceAccount, spec: BoxSpec, slug: string): (path: string) => string {
	const dir = containerDir(account, slug);
	// git prints `C:/…` on Windows where the runner has `C:\…`, in any letter case: compared with `/` and case-folded there.
	const norm = (p: string) => (process.platform === "win32" ? p.replace(/\\/g, "/").toLowerCase() : p);
	const prefixes = [...new Set([dir, deps.boxes.driver.boxPath(spec, dir)])].map((p) => `${norm(p).replace(/\/+$/, "")}/`);
	return (path) => {
		const prefix = prefixes.find((p) => norm(path).startsWith(p));
		return prefix ? path.slice(prefix.length).replace(/\/+$/, "") : "";
	};
}

/**
 * Removes a checkout made in a project without Yard (`git worktree add`), named by its path inside the project's
 * directory: only one git lists for that repository there, and never the project's own `<slug>/<repo>`. Its branch is
 * kept, so its commits stay in the repository. With `dryRun` nothing changes: the answer says what removing it would
 * leave behind, commits on its branch that `base` (the project's branch) has not and uncommitted files.
 */
export async function removeStrayWorktree(
	deps: Pick<ContainerDeps, "boxes" | "gitOps">,
	account: WorkspaceAccount,
	input: { slug: string; repo: string; path: string; base: string | null; dryRun: boolean },
): Promise<{ removed: boolean; branch: string | null; ahead: number | null; dirty: boolean }> {
	assertSlug(input.slug);
	if (!isValidRepoSlug(input.repo)) throw new RpcError("invalid_repo", "invalid repo");
	const name = input.path.replace(/\\/g, "/").replace(/\/+$/, "");
	if (!name || name === input.repo) throw new RpcError("invalid_path", "That is the project's own checkout: it is not removed here.");
	// The jail: the path stays inside the project's directory, symlinks included.
	const target = assertEntryUnderRoot(containerDir(account, input.slug), name);
	const primary = repoDir(account, input.repo);
	if (!existsSync(join(primary, ".git"))) throw new RpcError("worktree_not_found", "That repository is not in the workspace.");
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	const nameOf = nameInContainer(deps, account, spec, input.slug);
	const entry = (await deps.gitOps.listWorktrees(spec, primary)).find((e) => nameOf(e.path) === name);
	if (!entry) throw new RpcError("worktree_not_found", `git knows no checkout of ${input.repo} at ${name} in this project.`);
	const loss = await deps.gitOps.worktreeLoss(spec, primary, target, entry.branch, input.base);
	if (input.dryRun) return { removed: false, branch: entry.branch, ...loss };
	await deps.gitOps.removeWorktree(spec, primary, entry.path);
	log.info("worktree_removed", { container: input.slug, repo: input.repo, path: name, branch: entry.branch, ahead: loss.ahead, dirty: loss.dirty });
	return { removed: !existsSync(target), branch: entry.branch, ...loss };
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
	// `.archived/` on v1; `.yard/archive/items/` for an item bundle of a v2 home.
	ensureDir(account.home, relative(account.home, dirname(target)), deps.owner(account));
	// A leftover from an earlier close under the same name goes to trash rather than being merged into.
	if (existsSync(target)) {
		mkdirSync(deps.trashDir, { recursive: true });
		renameSync(target, join(deps.trashDir, `${account.user}-${input.slug}-${Date.now()}`));
	}
	renameSync(dir, target);
}

/**
 * Brings a closed container back to where it was, with its worktrees checked out again.
 *
 * While it was closed, its directory may have been made again by the host: a write for it (`safeWrite` makes missing
 * parents, as root) or a box's mount. That folder is not the project: the archived one is moved back in its place, and
 * the stray one goes to trash. Either way the directory ends up the workspace user's, or git, which runs in the box
 * as that user, cannot make the checkouts in it ("could not create leading directories … Permission denied").
 */
export async function reopenContainer(deps: Pick<ContainerDeps, "boxes" | "gitOps" | "owner" | "trashDir">, account: WorkspaceAccount, input: { slug: string; repos: ContainerRepo[] }, chown: (path: string, uid: number, gid: number) => void = lchownSync): Promise<void> {
	assertSlug(input.slug);
	const dir = containerDir(account, input.slug);
	const from = archivedDir(account, input.slug);
	if (existsSync(dir) && existsSync(from)) {
		mkdirSync(deps.trashDir, { recursive: true });
		const stray = join(deps.trashDir, `${account.user}-${input.slug}-reopened-${Date.now()}`);
		renameSync(dir, stray);
		log.warn("container_reopen_stray_dir", { workspaceId: account.workspaceId, container: input.slug, movedTo: stray });
	}
	if (!existsSync(dir)) {
		if (!existsSync(from)) throw new RpcError("not_found", "This container's files are no longer in the archive.");
		renameSync(from, dir);
	}
	const owner = deps.owner(account);
	giveBack(dir, owner, chown);
	ensureScratch(account, input.slug, owner);
	await restoreWorktrees(deps, account, input);
}

/** A project's directory (only the directory itself, never a link) given to the workspace user when someone else owns it. */
function giveBack(dir: string, owner: Owner, chown: (path: string, uid: number, gid: number) => void): void {
	if (!owner.chown) return;
	const stat = lstatSync(dir);
	if (!stat.isDirectory() || (stat.uid === owner.uid && stat.gid === owner.gid)) return;
	chown(dir, owner.uid, owner.gid);
	log.info("container_dir_repaired", { dir, was: `${stat.uid}:${stat.gid}` });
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
