/**
 * What the references in a container's spec point at, looked up live in the
 * container's canvas document, and what can be picked to reference: the
 * blocks on that canvas, the container's repositories, and blocks of the
 * workspace canvas (which are linked into the container when picked).
 */
import { goto } from "$app/navigation";
import { SvelteMap } from "svelte/reactivity";
import * as Y from "yjs";
import { docIds, contextual, noteFragmentName, prototypeFacts, readBlocks, shownScreens, type Block, type BlockOf } from "@yard/shared/canvas";
import { fragmentToMarkdown, parseCodeTarget, referenceLabel, titleFromMarkdown, type Reference } from "@yard/shared/doc";
import { DocProvider } from "@yard/shared/realtime";
import type { ReferenceKind } from "@yard/shared/ui";
import { formatBytes } from "@yard/shared";
import { displayUrl, fileKind, type CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { referenceTo } from "#lib/canvas/note-dnd.ts";
import { rangeText } from "#lib/code/roots.ts";
import { plainReference, type EditorReferences, type ReferenceOption, type ReferenceScope, type ReferenceShown } from "#lib/editor/references.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";

export interface SpecReferenceHost {
	canvas: CanvasState;
	/** The container as it is now. */
	container(): ContainerDto;
	/** Has workspace blocks copied into the container. Rejects with a readable message. */
	link(blockIds: string[]): Promise<void>;
	/** The canvas (where a block opens) is brought into view: on a narrow screen it is behind the spec. */
	showCanvas(): void;
	/** Opens a file in the Files view: of the container, or of one of its worktrees. */
	openFile(path: string | null, repo?: string): void;
	/** Opens the project's Screens tab on one of its prototype blocks, at a screen when one is named. */
	openScreens?(blockId: string, screenId?: string): void;
	/** Opens a prototype of the workspace (by its block id) at its own page. */
	openPrototype?(id: string): void;
}

const KIND: Partial<Record<Block["type"], ReferenceKind>> = { note: "note", image: "image", file: "file", link: "link", repo: "repo", code: "code", context: "context", prototype: "prototype" };
const LABEL: Partial<Record<Block["type"], string>> = { note: "Note", image: "Image", file: "File", link: "Link", repo: "Repository", code: "Code", context: "Group", prototype: "Prototype" };

const ON_CANVAS = "On this project's canvas";
const IN_WORKSPACE = "Workspace canvas, linked when added";
const REPOS = "Repositories";

/** A block of the workspace canvas that is not in the container. */
interface Outside {
	block: Block;
	title: string;
}

export class SpecReferences implements EditorReferences {
	/** The workspace canvas is being read. */
	loading = $state(false);
	/** Blocks of the workspace canvas, read when the picker opens. */
	#workspace = $state.raw<Outside[]>([]);
	/** Sizes of files uploaded here: they have no block on the canvas to ask. */
	readonly #sizes = new SvelteMap<string, number>();
	#reading: { doc: Y.Doc; provider: DocProvider } | null = null;

	constructor(private readonly host: SpecReferenceHost) {}

	// ── What a reference shows ──────────────────────────────────────────

	#fileBlock(path: string): Block | undefined {
		return this.host.canvas.blocks.find((block) => (block.type === "image" || block.type === "file") && block.file === path);
	}

	#repoBlock(slug: string): Extract<Block, { type: "repo" }> | undefined {
		return this.host.canvas.blocks.find((block): block is Extract<Block, { type: "repo" }> => block.type === "repo" && block.slug === slug);
	}

	/** A block of this canvas by its own id, or by the workspace id it was linked from. */
	#block(id: string): Block | undefined {
		const canvas = this.host.canvas;
		return canvas.byId.get(id) ?? canvas.blocks.find((candidate) => candidate.origin === id);
	}

	/** A prototype block of this canvas, by its own id or the workspace id it was linked from. */
	#prototype(id: string): BlockOf<"prototype"> | undefined {
		const block = this.#block(id);
		return block?.type === "prototype" ? block : undefined;
	}

	/** A prototype as the spec shows it: its kept screens, the first as its picture. */
	#showPrototype(block: BlockOf<"prototype">, title: string): ReferenceShown {
		const canvas = this.host.canvas;
		const screens = shownScreens(block).map((screen) => ({ id: screen.id, name: screen.name, src: canvas.host.fileUrl(screen.image) }));
		return { kind: "prototype", title: canvas.titleOf(block) || block.title || title, label: "Prototype", meta: prototypeFacts(block), src: screens[0]?.src, screens };
	}

	#blockFacts(block: Block): string | undefined {
		const canvas = this.host.canvas;
		switch (block.type) {
			case "context": {
				const count = canvas.childrenOf(block.id).length;
				return `${count} block${count === 1 ? "" : "s"}`;
			}
			case "code": {
				const repo = canvas.byId.get(block.repoBlockId);
				return `${repo?.type === "repo" ? `${repo.slug}/` : block.repo ? `${block.repo}/` : ""}${block.path}${block.from === undefined ? "" : `:${rangeText(block.from, block.to)}`}`;
			}
			case "image":
				return block.file || undefined;
			case "file":
				return block.size === undefined ? fileKind(block.title, block.mime) : `${fileKind(block.title, block.mime)}, ${formatBytes(block.size)}`;
			case "link":
				return displayUrl(block.url);
			case "repo":
				return block.branch;
			default:
				return undefined;
		}
	}

	show(ref: Reference): ReferenceShown {
		const canvas = this.host.canvas;
		const title = referenceLabel(ref);
		switch (ref.kind) {
			case "block": {
				// A block cited by its workspace id is here as the copy linked from it.
				const block = this.#block(ref.target);
				// The label it was given is kept: it is all that is left to say what was meant.
				if (!block || !KIND[block.type]) return { kind: "block", title, label: "Block", meta: "no longer on this canvas", missing: true };
				if (block.type === "prototype") return this.#showPrototype(block, title);
				return { kind: KIND[block.type]!, title: canvas.titleOf(block) || title, label: LABEL[block.type], meta: this.#blockFacts(block), src: block.type === "image" && block.file && !block.uploading ? canvas.host.fileUrl(block.file) : undefined };
			}
			case "image":
				// The address a canvas image block shows its picture from.
				return { kind: "image", title, label: "Image", meta: ref.target, src: canvas.host.fileUrl(ref.target) };
			case "file": {
				const block = this.#fileBlock(ref.target);
				const size = block?.type === "file" ? block.size : this.#sizes.get(ref.target);
				return { kind: "file", title, label: fileKind(ref.target.split("/").pop() ?? title), meta: size === undefined ? ref.target : formatBytes(size) };
			}
			case "link":
				return { kind: "link", title, label: "Link", meta: displayUrl(ref.target) };
			case "repo": {
				const attached = this.host.container().repos.find((repo) => repo.slug === ref.target);
				const block = this.#repoBlock(ref.target);
				if (attached) return { kind: "repo", title: attached.fullName, label: "Repository", meta: `${attached.branch}${attached.mode === "readonly" ? ", read-only" : ""}` };
				if (block) return { kind: "repo", title: block.title, label: "Repository", meta: block.branch };
				return { kind: "repo", title, label: "Repository", meta: "not attached to this project", missing: true };
			}
			case "code": {
				const code = parseCodeTarget(ref.target)!;
				const where = `${code.repo}/${code.path}${code.from === undefined ? "" : `:${rangeText(code.from, code.to)}`}`;
				const known = this.host.container().repos.some((repo) => repo.slug === code.repo) || !!this.#repoBlock(code.repo);
				return known ? { kind: "code", title, label: "Code", meta: where } : { kind: "code", title, label: "Code", meta: `${where}, not attached to this project`, missing: true };
			}
			case "doc":
				// A doc lives on its board, not on a task's canvas: it reads as its title.
				return { kind: "doc", title, label: "Doc", meta: "a doc of the workspace" };
			case "prototype": {
				// On this canvas (linked into the project): its screens. Elsewhere in the workspace: its title.
				const block = this.#prototype(ref.target);
				if (block) return this.#showPrototype(block, title);
				return { kind: "prototype", title, label: "Prototype", meta: "a prototype of the workspace" };
			}
			case "project":
			case "canvas":
			case "research":
				return { kind: ref.kind, title, label: ref.kind === "research" ? "Research project" : ref.kind[0]!.toUpperCase() + ref.kind.slice(1), meta: ref.target };
			case "branch":
			case "issue":
			case "pr": {
				const at = ref.target.indexOf("::");
				const slug = ref.target.slice(0, at);
				const name = ref.target.slice(at + 2);
				const known = this.host.container().repos.some((repo) => repo.slug === slug) || !!this.#repoBlock(slug);
				const meta = ref.kind === "branch" ? `${slug}@${name}` : `${slug}#${name}`;
				const label = ref.kind === "pr" ? "Pull request" : ref.kind === "issue" ? "Issue" : "Branch";
				return known ? { kind: ref.kind, title, label, meta } : { kind: ref.kind, title, label, meta: `${meta}, not attached to this project`, missing: true };
			}
			default:
				return plainReference(ref, null);
		}
	}

	// ── Opening one ─────────────────────────────────────────────────────

	open(ref: Reference): void {
		const { canvas } = this.host;
		switch (ref.kind) {
			case "block": {
				const block = this.#block(ref.target);
				if (!block) return canvas.host.toast("That block is no longer on this project's canvas.");
				// A prototype opens where it is reviewed.
				if (block.type === "prototype" && this.host.openScreens) return this.host.openScreens(block.id);
				this.host.showCanvas();
				// A code excerpt and a repository open in the explorer; a link in its own tab; everything else in the overlay.
				if (block.type === "link") return canvas.openLink(block.url);
				if (block.type === "file") return this.host.openFile(block.file);
				return canvas.expand(block.id);
			}
			case "image": {
				const block = this.#fileBlock(ref.target);
				if (!block) return this.host.openFile(ref.target);
				this.host.showCanvas();
				return canvas.expand(block.id);
			}
			case "file":
				return this.host.openFile(ref.target);
			case "link":
				return canvas.openLink(ref.target);
			case "repo": {
				const block = this.#repoBlock(ref.target);
				if (block) {
					this.host.showCanvas();
					return canvas.openRepo(block.id);
				}
				const attached = this.host.container().repos.find((repo) => repo.slug === ref.target);
				if (attached?.mode === "worktree" && !attached.worktreeRemoved) return this.host.openFile(null, attached.slug);
				return canvas.host.toast(attached ? `${attached.fullName} is checked out at ${attached.slug}/ in this project.` : "That repository is not attached to this project.");
			}
			case "code": {
				// The task's worktree of the repository, else the workspace's read-only clone.
				const code = parseCodeTarget(ref.target);
				const target = code ? canvas.host.repoFile?.(code.repo, code.path, code.from) : null;
				if (target) return void goto(target.href);
				return canvas.host.toast("That file cannot be opened here.");
			}
			case "doc":
				return canvas.host.toast("That doc is in the workspace's docs, not on this project's canvas.");
			case "prototype": {
				const block = this.#prototype(ref.target);
				if (block && this.host.openScreens) return this.host.openScreens(block.id);
				if (this.host.openPrototype) return this.host.openPrototype(ref.target);
				return canvas.host.toast("Open it from the sidebar: it is not on this project's canvas.");
			}
			case "project":
			case "canvas":
			case "research":
				return canvas.host.toast("Open it from the sidebar: it is not on this project's canvas.");
			case "branch":
			case "issue":
			case "pr": {
				const slug = ref.target.slice(0, ref.target.indexOf("::"));
				const attached = this.host.container().repos.find((repo) => repo.slug === slug);
				if (attached?.mode === "worktree" && !attached.worktreeRemoved) return this.host.openFile(null, attached.slug);
				return canvas.host.toast(attached ? `${attached.fullName} is checked out at ${attached.slug}/ in this project.` : "That repository is not attached to this project.");
			}
		}
	}

	openScreen(ref: Reference, screenId: string): void {
		const block = ref.kind === "block" || ref.kind === "prototype" ? this.#prototype(ref.target) : undefined;
		if (block && this.host.openScreens) return this.host.openScreens(block.id, screenId);
		this.open(ref);
	}

	// ── Picking one ─────────────────────────────────────────────────────

	options(scope: ReferenceScope): ReferenceOption[] {
		const canvas = this.host.canvas;
		const out: ReferenceOption[] = [];
		if (scope !== "repo") {
			for (const block of canvas.blocks) {
				if (block.type === "repo" || !contextual(block)) continue;
				const ref = referenceTo(block, canvas.titleOf(block));
				if (ref) out.push({ id: `c:${block.id}`, kind: KIND[block.type] ?? "block", title: ref.title || "Untitled", meta: LABEL[block.type], group: ON_CANVAS, ref });
			}
			for (const { block, title } of this.#workspace) {
				if (canvas.byId.has(block.id) || block.type === "repo") continue;
				const ref = referenceTo(block, title);
				if (ref) out.push({ id: `w:${block.id}`, kind: KIND[block.type] ?? "block", title: ref.title || "Untitled", meta: LABEL[block.type], group: IN_WORKSPACE, ref });
			}
		}
		if (scope !== "block") {
			const seen = new Set<string>();
			for (const repo of this.host.container().repos) {
				seen.add(repo.slug);
				out.push({ id: `r:${repo.slug}`, kind: "repo", title: repo.fullName, meta: `${repo.branch}${repo.mode === "readonly" ? ", read-only" : ""}`, group: REPOS, ref: { kind: "repo", target: repo.slug, title: repo.fullName } });
			}
			for (const block of canvas.blocks) {
				if (block.type !== "repo" || seen.has(block.slug)) continue;
				const ref = referenceTo(block, block.title);
				if (ref) out.push({ id: `r:${block.slug}`, kind: "repo", title: block.title, meta: block.branch, group: REPOS, ref });
				seen.add(block.slug);
			}
		}
		return out;
	}

	async pick(option: ReferenceOption): Promise<Reference> {
		// A workspace block is copied into the container first (with the file it points at), so the agent finds it there.
		if (option.id.startsWith("w:")) await this.host.link([option.id.slice(2)]);
		return option.ref;
	}

	failed(error: unknown): void {
		this.host.canvas.host.toast(error instanceof Error && error.message ? error.message : "That could not be referenced.", "error");
	}

	uploaded(path: string, size: number): void {
		this.#sizes.set(path, size);
	}

	/** While the picker is open the workspace canvas is read, to offer what is not in the container yet. */
	picking(open: boolean): void {
		if (!open) return this.#stopReading();
		const host = this.host.canvas.host;
		if (this.#reading || host.readOnly || host.snapshot) return;
		const doc = new Y.Doc();
		const provider = new DocProvider(host.socket, docIds.workspace(host.workspaceId), doc);
		const reading = { doc, provider };
		this.#reading = reading;
		this.loading = true;
		const read = () => {
			if (this.#reading !== reading) return;
			this.#workspace = readBlocks(doc)
				.filter((block) => contextual(block) && !block.parent)
				.map((block) => {
					let title = block.type === "note" ? block.title : "";
					if (block.type === "note") {
						try {
							title = titleFromMarkdown(fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(block.id))), "") || block.title || "Note";
						} catch {
							// A half-synced note has no text yet.
						}
					} else if (block.type === "code") title = block.path.split("/").pop() ?? block.path;
					else if ("title" in block) title = block.title;
					return { block, title };
				});
		};
		provider.whenSynced().then(
			() => {
				if (this.#reading !== reading) return;
				this.loading = false;
				read();
				doc.on("update", read);
			},
			() => {
				// The workspace canvas cannot be read right now: only this canvas is offered.
				if (this.#reading === reading) this.loading = false;
			},
		);
	}

	#stopReading(): void {
		const reading = this.#reading;
		this.#reading = null;
		this.loading = false;
		if (!reading) return;
		reading.provider.destroy();
		reading.doc.destroy();
	}

	destroy(): void {
		this.#stopReading();
	}
}
