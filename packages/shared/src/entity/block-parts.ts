/**
 * What each kind is as files, and what it depends on: the `files`, `children` and `about` parts of the built-in
 * kinds (see the table in `docs/architecture.md` → Context). Pure: every part reads only its ref and the host, so
 * the API, the runner and a test resolve a thing the same way.
 *
 * Paths are from the workspace home. A block's own files (its metadata, a note's text) are in the directory of the
 * sheet it is on (`sheets/<id>/`); what a block points at (an upload, a prototype's folder) is from the home itself.
 */
import { noteFilePath, treeNodes, type Block, type BlockOf } from "../canvas/model.ts";
import { pendingComments, PROTOTYPE_MANIFEST, roundDir } from "../canvas/prototype.ts";
import type { KindParts } from "./kinds.ts";
import { sheetPrefix, type ContextFile, type KindHost } from "./plan.ts";
import type { EntityRef } from "./ref.ts";

type Parts = Partial<KindParts>;

const prefixOf = (ref: EntityRef) => sheetPrefix(ref.scope?.sheetId);
const home = (ref: EntityRef, path: string, extra: Partial<ContextFile> = {}): ContextFile => ({ path, root: "home", entity: ref, mode: "copy", ...extra });
/** A block's metadata file: what it is, its comments, its links. */
export const metaFile = (ref: EntityRef): ContextFile => home(ref, `${prefixOf(ref)}.yard/canvas/${ref.id}.json`);
/** A block of the same sheet as `ref`. */
const sibling = (ref: EntityRef, id: string, blockType?: string): EntityRef => ({ kind: "block", id, ...(blockType ? { blockType } : {}), ...(ref.scope ? { scope: { ...ref.scope } } : {}) });

async function blockOf<T extends Block["type"]>(ref: EntityRef, host: KindHost, type: T): Promise<BlockOf<T> | null> {
	const block = await host.block(ref);
	return block && block.type === type ? (block as BlockOf<T>) : null;
}

const note: Parts = {
	files: async (ref, host) => {
		const block = await host.block(ref);
		if (!block || (block.type !== "note" && block.type !== "spec")) return [metaFile(ref)];
		return [home(ref, `${prefixOf(ref)}${noteFilePath(block)}`), metaFile(ref)];
	},
	children: async (ref, host) => (await host.noteReferences?.(ref)) ?? [],
};

const spec: Parts = {
	files: async (ref, host) => {
		const files = await note.files!(ref, host);
		const block = await blockOf(ref, host, "spec");
		// Once it has a project, the spec lives there: spec.md of the project's directory.
		return block?.slug ? [home(ref, `${block.slug}/spec.md`), ...files] : files;
	},
	children: async (ref, host) => [...((await host.noteReferences?.(ref)) ?? []), ...((await host.specLinks?.(ref)) ?? [])],
	about: async (ref, host) => ((await blockOf(ref, host, "spec"))?.slug ? "the spec of a project: spec.md in its directory is the current one, the note the draft it started from" : "a spec draft (no project yet)"),
};

const upload: Parts = {
	files: async (ref, host) => {
		const block = await host.block(ref);
		const file = block && (block.type === "image" || block.type === "file") ? block.file : "";
		return file ? [home(ref, file), metaFile(ref)] : [metaFile(ref)];
	},
};

const link: Parts = {
	about: async (ref, host) => (await blockOf(ref, host, "link"))?.url ?? null,
};

/** A repository as a checkout: the whole directory, read only. */
const checkout = (ref: EntityRef, slug: string): ContextFile => ({ path: "", root: "repo", repo: slug, entity: ref, mode: "checkout" });

const repo: Parts = {
	files: async (ref, host) => {
		const block = await blockOf(ref, host, "repo");
		return block ? [checkout(ref, block.slug), metaFile(ref)] : [metaFile(ref)];
	},
	about: async (ref, host) => {
		const block = await blockOf(ref, host, "repo");
		if (!block?.highlights.length) return null;
		const where = block.highlights.slice(0, 20).map((h) => (h.kind === "lines" ? `${h.path}:${h.from}-${h.to}` : h.kind === "dir" ? `${h.path}/` : h.path));
		return `pay particular attention to ${where.join(", ")}${block.highlights.length > 20 ? ", …" : ""}`;
	},
};

/** The directory name of the repository an excerpt is from: its repo block's, or the one the excerpt names. */
async function excerptSlug(ref: EntityRef, block: BlockOf<"code">, host: KindHost): Promise<string | undefined> {
	if (block.repoBlockId) {
		const repoBlock = await host.block(sibling(ref, block.repoBlockId, "repo"));
		if (repoBlock?.type === "repo") return repoBlock.slug;
	}
	return block.repo ?? host.repoSlug?.(block.repoId);
}

const code: Parts = {
	files: async (ref, host) => {
		const block = await blockOf(ref, host, "code");
		const slug = block && (await excerptSlug(ref, block, host));
		if (!block || !slug) return [metaFile(ref)];
		const lines = block.from ? { from: block.from, ...(block.to ? { to: block.to } : {}) } : undefined;
		return [{ path: block.path, root: "repo", repo: slug, entity: ref, mode: "checkout", ...(lines ? { lines } : {}) }, metaFile(ref)];
	},
};

const group: Parts = {
	children: async (ref, host) => (await host.members?.(ref)) ?? [],
};

const tree: Parts = {
	children: async (ref, host) => {
		const block = await blockOf(ref, host, "tree");
		if (!block) return [];
		const out: EntityRef[] = [];
		for (const { node } of treeNodes(block.nodes)) {
			const to = node.link;
			if (!to) continue;
			if ("block" in to) out.push(sibling(ref, to.block));
			else if ("sheet" in to) out.push({ kind: "canvas", id: to.sheet });
			else out.push({ kind: "file", id: `${prefixOf(ref)}${to.path}`, label: node.title });
		}
		return out;
	},
	about: () => "the outline, and what each node links to, is in its metadata file",
};

/** The screens of a prototype that are meant: the ones asked for (`parts`), else the kept ones of the current round. */
const screensOf = (ref: EntityRef, block: BlockOf<"prototype">) => (ref.parts?.length ? block.screens.filter((s) => ref.parts!.includes(s.id)) : block.screens.filter((s) => s.kept !== false));

const prototype: Parts = {
	files: async (ref, host) => {
		const block = await blockOf(ref, host, "prototype");
		if (!block || !block.dir || block.round < 1) return [metaFile(ref)];
		const round = roundDir(block.dir, block.round);
		const files: ContextFile[] = [home(ref, `${block.dir}/${PROTOTYPE_MANIFEST}`)];
		for (const screen of screensOf(ref, block)) {
			if (screen.page) files.push(home(ref, screen.page));
			files.push(home(ref, screen.image));
			if (screen.phone) files.push(home(ref, screen.phone));
		}
		// The pages' own styles and pictures, which they link relatively.
		files.push(home(ref, `${round}/assets/`));
		files.push(metaFile(ref));
		return files;
	},
	// What the open comments of those screens attach: an upload, a doc, a block of any sheet.
	children: async (ref, host) => {
		const block = await blockOf(ref, host, "prototype");
		if (!block) return [];
		const screens = new Set(screensOf(ref, block).map((s) => s.id));
		const out: EntityRef[] = [];
		for (const comment of pendingComments(block.comments)) {
			if (!screens.has(comment.screen)) continue;
			for (const a of comment.attachments ?? []) {
				if (a.kind === "file") out.push({ kind: "file", id: a.path, ...(a.name ? { label: a.name } : {}) });
				else if (a.kind === "doc") out.push({ kind: "doc", id: a.id, ...(a.name ? { label: a.name } : {}), scope: { sheetId: ref.scope?.sheetId ?? null } });
				else out.push({ kind: "block", id: a.id, ...(a.blockType ? { blockType: a.blockType } : {}), ...(a.name ? { label: a.name } : {}), scope: { sheetId: a.sheetId } });
			}
		}
		return out;
	},
	about: async (ref, host) => {
		const block = await blockOf(ref, host, "prototype");
		if (!block) return null;
		if (!block.dir || block.round < 1) return `not made yet${block.request?.what ? `; asked for: ${block.request.what.replace(/\s+/g, " ").slice(0, 300)}` : ""}`;
		const shown = screensOf(ref, block);
		const open = pendingComments(block.comments).filter((c) => shown.some((s) => s.id === c.screen)).length;
		return `round ${block.round} in ${roundDir(block.dir, block.round)}/, ${shown.length} ${ref.parts?.length ? "selected" : "kept"} ${shown.length === 1 ? "screen" : "screens"} (static pages with the product's own styles; prototype.json is the manifest)${open ? `; ${open} open ${open === 1 ? "comment" : "comments"}` : ""}: the comments with their replies, pins and attachments, and the change log, are in its metadata file`;
	},
};

const mirror: Parts = {
	files: () => [],
	children: async (ref, host) => {
		const source = await host.mirrorSource?.(ref);
		return source ? [source] : [];
	},
};

/** How the agent reads a monitor of the workspace itself, beside the file Yard writes of it. */
export const monitorCommand = (id: string): string | null => (id.startsWith("flw_") ? `yard flow show ${id}` : id.startsWith("cmon_") ? `yard cron show ${id}` : id.startsWith("menv_") ? "yard env list" : id.startsWith("ibrd_") ? "yard insight list" : null);

const monitorBlock: Parts = {
	about: async (ref, host) => {
		const block = await host.block(ref);
		if (!block) return null;
		const id = block.type === "environment" ? block.environmentId : block.type === "flow" || block.type === "cron" || block.type === "insight" ? block.monitorId : "";
		return id ? monitorCommand(id) : null;
	},
};

/** The parts of each block type that differ from a plain block (its metadata file, no children). */
export const BLOCK_PARTS: Partial<Record<Block["type"], Parts>> = { note, spec, image: upload, file: upload, link, repo, code, context: group, tree, prototype, mirror, flow: monitorBlock, cron: monitorBlock, insight: monitorBlock, environment: monitorBlock };

/** The parts of the top-level kinds that are files. */
export const TOP_PARTS: Partial<Record<EntityRef["kind"], Parts>> = {
	doc: {
		files: async (ref, host) => {
			const doc = await host.doc?.(ref);
			return doc ? [home(ref, doc.path)] : [];
		},
		children: async (ref, host) => (await host.doc?.(ref))?.references ?? [],
		about: (ref) => (ref.parts?.length ? `only these parts: ${ref.parts.join(", ")}` : null),
	},
	canvas: { files: () => [], children: async (ref, host) => (await host.sheetBlocks?.(ref)) ?? [] },
	research: { files: () => [], children: async (ref, host) => (await host.sheetBlocks?.(ref)) ?? [] },
	file: {
		files: (ref, host) => {
			if (!ref.repo) return [home(ref, ref.id)];
			const slug = host.repoSlug?.(ref.repo.repoId);
			if (!slug || !ref.repo.path) return [];
			const lines = ref.repo.lines;
			return [{ path: ref.repo.path, root: "repo", repo: slug, entity: ref, mode: "checkout", ...(ref.repo.ref ? { ref: ref.repo.ref.name } : {}), ...(lines ? { lines } : {}) }];
		},
	},
	repo: {
		files: (ref, host) => {
			const slug = host.repoSlug?.(ref.repo?.repoId ?? ref.id);
			return slug ? [checkout(ref, slug)] : [];
		},
	},
	url: { files: () => [], about: (ref) => ref.id },
	monitor: { files: () => [], about: (ref) => monitorCommand(ref.id) },
	stat: { files: () => [] },
	action: { files: () => [], about: (ref) => `the workspace action "${ref.label ?? ref.id}", callable as a tool` },
	// A task is its text (the host writes it, `generate`) and what is attached to it: not what it mentions, links to
	// or is linked from, not a cycle or another task (even one attached to it).
	task: { files: () => [], children: async (ref, host) => ((await host.attached?.(ref)) ?? []).filter((thing) => thing.kind !== "task" && thing.kind !== "cycle") },
};
