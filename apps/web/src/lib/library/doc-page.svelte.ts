/**
 * A doc on screen: what its placed blocks show, what its tick boxes pick, what "/" can pick from the library, and
 * where dropped files and side-nav rows go. The editor (`RichEditor` with `page`) draws; this answers it.
 */
import { goto } from "$app/navigation";
import { SvelteMap } from "svelte/reactivity";
import { type Block, type BlockOf, blockTitle, isKept, type PlaceAt, pageFragment, prototypeFacts, shownScreens } from "@yard/shared/canvas";
import { baseName, parseCodeTarget, type DocQuestion, type Reference } from "@yard/shared/doc";
import { containerStatusInfo, type DocEmbedData } from "@yard/shared/ui";
import { containerProgress } from "#lib/container/progress.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { EditorPage, PageNodeInfo } from "#lib/editor/page-views.svelte.ts";
import { plainReference, type EditorReferences, type ReferenceOption, type ReferenceScope, type ReferenceShown } from "#lib/editor/references.svelte.ts";
import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { CanvasPreviewState, CanvasSummaries } from "#lib/canvas/canvas-preview.svelte.ts";
import { tabHref } from "#lib/workspace/places.ts";
import { LinkedState } from "#lib/links/links.svelte.ts";
import { DocShareState } from "./doc-share.svelte.ts";
import { canvasEmbed } from "./canvas-embed.ts";
import { embedEntity } from "#lib/everything/embed.ts";
import { RepoCodePicker } from "./code-picker.svelte.ts";
import { viewRegistry } from "#lib/views/registry.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { blockIcon, formatBytes, type LibraryState } from "./library.svelte.ts";
import { INTRO } from "./picked.svelte.ts";
import * as Y from "yjs";

const KIND_LABEL: Partial<Record<Block["type"], string>> = { note: "Note", image: "Image", file: "File", link: "Link", code: "Code", repo: "Repository", container: "Project", prototype: "Prototype", spec: "Spec", tree: "Tree", stat: "Stat", report: "Report", goal: "Goal" };

/** Which blocks a kind of "/" item picks from. */
const SCOPE_TYPES: Record<string, Block["type"][]> = {
	image: ["image"],
	file: ["file"],
	code: ["code"],
	link: ["link"],
	project: ["container"],
	any: ["note", "image", "file", "link", "code", "repo", "prototype", "spec", "tree", "stat", "container"],
};

/** Filed under `Research/`: shown as research, whatever kind of block it is. */
const isResearch = (block: Block): boolean => block.folder === "Research" || !!block.folder?.startsWith("Research/");

/** The "/" menu's "New canvas": not a canvas yet, made when it is picked. */
const NEW_CANVAS = "new-canvas";
/** A repository of the workspace that has no block on the library yet: picking it adds one. */
const MOUNTED = "mounted:";

/** A pick in a doc that its chat has not heard yet: sent with the others of that doc by "Send answers". */
interface UnsentAnswer {
	docId: string;
	question: DocQuestion;
	answer: string;
}

/** What the chat that asked hears: one pick as it always read, several as one message, each under its question. */
export function answersMessage(answers: { question: DocQuestion; answer: string }[]): string {
	if (answers.length === 1) return `You answered in the doc: “${answers[0]!.answer}”`;
	return ["You answered in the doc:", ...answers.map((a) => `- ${a.question.question} “${a.answer}”`)].join("\n");
}

/** The ids of the questions still open in a page: question nodes anywhere in it. */
function openQuestionIds(page: Y.XmlFragment): Set<string> {
	const ids = new Set<string>();
	const walk = (node: Y.XmlFragment | Y.XmlElement) => {
		for (const child of node.toArray()) {
			if (!(child instanceof Y.XmlElement)) continue;
			if (child.nodeName === "question") ids.add(String(child.getAttribute("id") ?? ""));
			else walk(child);
		}
	};
	walk(page);
	return ids;
}

const extOf = (name: string): string => (name.includes(".") ? (name.split(".").pop() ?? "").toUpperCase().slice(0, 6) : "");

export class DocPageState {
	/** The lines of code excerpts, fetched once each. */
	readonly #code = new SvelteMap<string, string[] | "loading" | "failed">();
	/** What the rows of the canvases placed in this doc say: their blocks and when they changed, read once each. */
	readonly #canvases: CanvasSummaries;
	/** "/" → Code from a repository: the workspace's repositories, their files and lines. */
	readonly #repoCode: RepoCodePicker;
	/** What "/" can pick: the library's blocks of a kind, newest first, and for code any file of a repository. */
	readonly references: EditorReferences;
	/** Picks not sent to their chat yet, by doc, chat and question: a question picked again replaces its pick. */
	readonly #unsent = new SvelteMap<string, UnsentAnswer>();
	/** Messages of picks on their way. */
	#sending = $state(0);

	constructor(
		readonly library: LibraryState,
		readonly session: WorkspaceSession,
	) {
		this.#canvases = new CanvasSummaries(session);
		const repoCode = (this.#repoCode = new RepoCodePicker(session.workspace!.id));
		this.references = {
			show: (ref) => this.#show(ref),
			open: (ref) => this.#openRef(ref),
			options: (scope: ReferenceScope) => this.options(scope),
			search: (scope, query) => repoCode.search(scope, query),
			prompt: (scope) => repoCode.prompt(scope),
			get loading() {
				return repoCode.loading;
			},
			picking: (open) => repoCode.picking(open),
			pick: async (option: ReferenceOption) => (option.id === NEW_CANVAS ? this.newCanvas() : option.id.startsWith(MOUNTED) ? this.#addRepo(option) : (this.#pickCode(option) ?? option.ref)),
			failed: (err) => this.session.toast((err as Error)?.message || "That could not be put in.", "error"),
		};
	}

	/** The open doc's Linked panel: what it mentions, what mentions it, what is attached to it (`followLinked`). */
	linked = $state.raw<LinkedState | null>(null);
	/** Share…: the open doc's view-only link, while its dialog is open. */
	sharing = $state.raw<DocShareState | null>(null);

	/** Reads and follows the open doc's links until the returned function is called. */
	followLinked(): (() => void) | undefined {
		const id = this.library.docId;
		const wsId = this.session.workspace?.id;
		if (!id || !wsId) return;
		// Docs and blocks by what the page already holds; anything else by the titles the links come with.
		const docTitle = (key: string) =>
			key.startsWith("doc:") ? this.library.docs.find((d) => d.id === key.slice(4))?.title : key.startsWith("block:") ? this.session.blockIndex.titleOf(key.slice(6)) : undefined;
		const state = new LinkedState(wsId, `doc:${id}`, docTitle);
		this.linked = state;
		const stop = state.start();
		return () => {
			stop();
			if (this.linked === state) this.linked = null;
		};
	}

	openShare(): void {
		const id = this.library.docId;
		if (!id) return;
		this.sharing = new DocShareState(this.session.workspace!.id, id);
		void this.sharing.load();
	}

	closeShare(): void {
		this.sharing = null;
	}

	dispose(): void {
		// Leaving the library: what was picked and not sent yet goes to the chats now, rather than nowhere.
		void this.sendAnswers();
		this.#canvases.dispose();
		this.#repoCode.dispose();
	}

	get canvas() {
		return this.library.canvas;
	}

	/** Who made something, as the cards say it: "you", a first name, "Agent". */
	byOf(block: Block): string | undefined {
		if (block.byId && block.byId === this.session.user.id) return "you";
		return block.by || undefined;
	}

	embed(blockId: string): DocEmbedData {
		const block = this.canvas.byId.get(blockId);
		if (!block) return { id: blockId, kind: "missing", icon: "file", label: "Block", title: "Not on this library any more" };
		// Something the agent filed in the last day is new to the people reading the doc.
		const fresh = block.by === "Agent" && !!block.createdAt && Date.now() - Date.parse(block.createdAt) < 24 * 3600_000;
		const base = { id: block.id, icon: blockIcon(block), label: KIND_LABEL[block.type] ?? "Block", title: this.library.titleOf(block), by: this.byOf(block), age: relativeTime(block.createdAt) || undefined, fresh };
		const from = block.folder ? `in ${block.folder}` : undefined;
		if (isResearch(block) && block.type !== "container" && block.type !== "prototype" && block.type !== "report") {
			return { ...base, kind: block.type === "note" || block.type === "file" || block.type === "link" || block.type === "spec" ? block.type : "other", icon: "search", tag: "Research", meta: ["Research", base.age].filter(Boolean).join(" · ") };
		}
		switch (block.type) {
			case "note": {
				const preview = this.canvas.notePreview(block.id);
				return { ...base, kind: "note", title: preview.title || base.title, text: preview.lines.slice(1).join(" ").slice(0, 280) || undefined };
			}
			case "image":
				return { ...base, kind: "image", src: block.file ? this.session.fileUrl(block.file) : undefined, from };
			case "file": {
				const ext = extOf(block.title || block.file);
				return { ...base, kind: "file", label: ext || "File", meta: [ext, formatBytes(block.size)].filter(Boolean).join(" · ") || undefined, from: from ?? "from Files" };
			}
			case "link":
				return { ...base, kind: "link", meta: block.site ?? block.url.replace(/^https?:\/\//, "").replace(/\/$/, ""), text: block.description, src: block.image };
			case "code":
				return { ...base, kind: "code", meta: this.#codeMeta(block), lines: this.#lines(block) };
			case "repo":
				return { ...base, kind: "repo", tag: "Repo", meta: `Repository · read-only clone at ${block.branch}` };
			case "container": {
				const project = this.session.containers.find((c) => c.id === block.containerId);
				const progress = project ? containerProgress(project) : null;
				const state = project ? containerStatusInfo(project.status, { agentState: project.agentState }).label.toLowerCase() : null;
				return { ...base, kind: "project", tag: "Project", title: project?.title ?? block.title, meta: ["Project", state, progress ? `${progress.done} of ${progress.total} steps` : null].filter(Boolean).join(" · ") };
			}
			case "prototype":
				return this.#prototype(block, base);
			case "report": {
				const view = this.session.reports.view(block.containerId, block.title);
				const text = view.state === "error" ? "The report cannot be read right now." : view.state === "none" ? "This project has no report yet." : view.html ? undefined : "Reading the report.";
				return { ...base, kind: "report", title: view.title, meta: block.title, age: view.at ? relativeTime(view.at) : base.age, html: view.html ?? undefined, text };
			}
			case "goal":
				return { ...base, kind: "other", tag: "Goal (removed)", meta: "Goals were removed" };
			case "spec":
				return { ...base, kind: "spec", text: this.canvas.notePreview(block.id).lines.slice(1).join(" ").slice(0, 280) || undefined };
			default:
				return { ...base, kind: "other" };
		}
	}

	#prototype(block: BlockOf<"prototype">, base: Omit<DocEmbedData, "kind">): DocEmbedData {
		const kept = shownScreens(block);
		const left = block.screens.filter((screen) => !isKept(screen)).length;
		const open = (screen: string) => block.comments.filter((c) => c.screen === screen && !c.usedInRound && !c.replyTo);
		const comments = kept.reduce((sum, screen) => sum + open(screen.id).length, 0);
		const first = kept[0];
		return {
			...base,
			kind: "prototype",
			tag: "Prototype",
			thumb: first ? this.session.fileUrl(first.image) : "",
			meta: `Prototype · ${prototypeFacts(block)}`,
			screens: kept.map((screen) => ({ id: screen.id, name: screen.name, src: this.session.fileUrl(screen.image), comments: open(screen.id).length })),
			note: `Used whole: ${kept.length} kept screen${kept.length === 1 ? "" : "s"} and their ${comments} comment${comments === 1 ? "" : "s"}.${left ? ` ${left} screen${left === 1 ? "" : "s"} not kept ${left === 1 ? "is" : "are"} left out.` : ""}`,
		};
	}

	#codeMeta(block: BlockOf<"code">): string {
		const repo = block.repo ?? (this.canvas.byId.get(block.repoBlockId) as BlockOf<"repo"> | undefined)?.slug;
		const branch = (this.canvas.byId.get(block.repoBlockId) as BlockOf<"repo"> | undefined)?.branch;
		const lines = block.from ? `L${block.from}${block.to && block.to !== block.from ? `–${block.to}` : ""}` : "";
		return [block.path, lines, repo, branch].filter(Boolean).join(" · ");
	}

	#lines(block: BlockOf<"code">): DocEmbedData["lines"] {
		const repo = block.repo ?? (this.canvas.byId.get(block.repoBlockId) as BlockOf<"repo"> | undefined)?.slug;
		if (!repo || !block.path) return undefined;
		const key = `${repo}/${block.path}`;
		const cached = this.#code.get(key);
		if (cached === undefined) {
			this.#code.set(key, "loading");
			fetch(this.session.fileUrl(`repos/${repo}/${block.path}`), { credentials: "include" })
				.then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
				.then((text) => this.#code.set(key, text.split("\n")))
				.catch(() => this.#code.set(key, "failed"));
			return undefined;
		}
		if (!Array.isArray(cached)) return undefined;
		const from = block.from ?? 1;
		const to = Math.min(block.to ?? from + 29, from + 59, cached.length);
		return { from, text: cached.slice(from - 1, to) };
	}

	open(blockId: string): void {
		const block = this.canvas.byId.get(blockId);
		if (!block) return;
		if (block.type === "container") {
			const project = this.session.containers.find((c) => c.id === block.containerId);
			if (project) void goto(`/${this.session.orgSlug}/w/${this.session.workspace!.slug}/c/${project.slug}`);
			return;
		}
		if (block.type === "report") {
			void goto(this.session.reports.view(block.containerId, block.title).href);
			return;
		}
		// A goal block left on an old doc opens nothing: goals were removed.
		if (block.type === "goal") return;
		// A prototype is a page of its own: its screens, comments and rounds.
		if (block.type === "prototype") {
			const query = new URLSearchParams();
			const home = this.library.host.homeId();
			if (home) query.set("sheet", home);
			const search = query.toString();
			void goto(`/${this.session.orgSlug}/w/${this.session.workspace!.slug}/prototypes/${encodeURIComponent(blockId)}${search ? `?${search}` : ""}`);
			return;
		}
		if (block.type === "link" && block.view !== "web") {
			window.open(block.url, "_blank", "noopener,noreferrer");
			return;
		}
		this.library.openFile(blockId);
	}

	// ── Tick boxes in the margin ─────────────────────────────────────────

	ticked(info: PageNodeInfo, section: string): boolean {
		const docId = this.library.docId;
		if (!docId) return false;
		const picked = this.library.picked;
		if (picked.isDoc(docId)) return true;
		if (info.blockIds?.length) return info.blockIds.every((id) => picked.isBlock(id)) || picked.isSection(docId, section);
		return picked.isSection(docId, info.heading ?? section ?? INTRO);
	}

	tick(info: PageNodeInfo, section: string): void {
		const docId = this.library.docId;
		if (!docId) return;
		const picked = this.library.picked;
		if (picked.isDoc(docId)) {
			this.library.canvas.host.toast?.("The whole doc is picked. Untick it in the side to pick single sections.");
			return;
		}
		if (info.blockIds?.length) {
			const on = !info.blockIds.every((id) => picked.isBlock(id));
			for (const id of info.blockIds) picked.toggleBlock(id, on);
			return;
		}
		picked.toggleSection(docId, info.heading ?? section);
	}

	// ── What the editor needs ────────────────────────────────────────────

	readonly page: EditorPage = {
		embed: (id) => this.embed(id),
		open: (id) => this.open(id),
		dropScreen: (blockId, screenId) => this.canvas.prototypes.setKept(blockId, screenId, false),
		ticked: (info, section) => this.ticked(info, section),
		tick: (info, section) => this.tick(info, section),
		files: (files, index) => this.library.addFiles(files, "side", index),
		place: (ids, index) => void this.library.place(ids, index),
		placeInCards: (ids, cardsIndex, at) => this.placeInCards(ids, cardsIndex, at),
		filesIntoCards: (files, cardsIndex, at) => this.filesIntoCards(files, cardsIndex, at),
		card: (ref) => this.card(ref),
		entityPlaced: (key, label) => {
			const docId = this.library.docId;
			const ws = this.session.workspace?.id;
			if (docId && ws) void embedEntity(ws, key, { key: `doc:${docId}`, label }, "live");
		},
		refuse: (item) => (item.type === "doc" && item.id === this.library.docId ? "A doc cannot reference itself." : null),
		repoSlug: (repoId) => this.repoSlug(repoId),
		sheetId: () => this.library.host.homeId(),
		notice: (message) => this.canvas.host.toast?.(message),
		chatName: (chatId) => this.session.chatTabs.chats.find((chat) => chat.id === chatId)?.title || "this doc's chat",
		answered: (question, answer) => this.answered(question, answer),
		blockViews: () => viewRegistry.forSlot("doc.block"),
		canvasPreview: (sheetId) => new CanvasPreviewState(this.session, sheetId),
		canvasSeen: (sheetId, blocks) => this.#canvases.seen(sheetId, blocks),
	};

	/**
	 * The directory name a dropped repository is referenced by: a repo block of this canvas, else a repository
	 * mounted in the workspace (a row of the sidebar's Repositories has no block here).
	 */
	repoSlug(repoId: string): string | undefined {
		const block = this.canvas.blocks.find((block): block is BlockOf<"repo"> => block.type === "repo" && (block.id === repoId || block.slug === repoId) && !block.archived);
		return block?.slug ?? sourcesOf(this.session.workspace!.id).repos.find((mounted) => mounted.repo.id === repoId || mounted.repo.slug === repoId)?.repo.slug;
	}

	/**
	 * A canvas (or an investigation's tab) placed in the doc: its name, how many blocks it holds and when it last
	 * changed. One that was deleted, or that this person may not open, is "not available".
	 */
	#canvasCard(ref: Reference): DocEmbedData {
		const sheet = this.session.sheets?.byId(ref.target);
		return canvasEmbed(ref, sheet, sheet?.id ? this.#canvases.of(sheet.id) : undefined, relativeTime);
	}

	/** A canvas's tab: the library's page with that tab open. */
	canvasHref(sheetId: string): string {
		return tabHref(`/${this.session.orgSlug}/w/${this.session.workspace!.slug}`, sheetId);
	}

	/** A reference that is not a placed block, as a typed card: a repository file ("Linked file"), a repository, another doc. */
	card(ref: Reference): DocEmbedData {
		const repoOf = (slug: string) => this.canvas.blocks.find((block): block is BlockOf<"repo"> => block.type === "repo" && block.slug === slug && !block.archived);
		switch (ref.kind) {
			case "code": {
				const code = parseCodeTarget(ref.target)!;
				const lines = code.from ? `lines ${code.from}${code.to && code.to !== code.from ? `–${code.to}` : ""}` : "";
				const label = ref.title && ref.title !== baseName(code.path) ? ref.title : "";
				return { id: ref.target, kind: "code", icon: "file", label: "Linked file", tag: "Linked file", title: code.path, meta: [code.repo, repoOf(code.repo)?.branch, [label, lines].filter(Boolean).join(", ")].filter(Boolean).join(" · ") };
			}
			case "repo": {
				const repo = repoOf(ref.target);
				return { id: ref.target, kind: "repo", icon: "repo", label: "Repository", tag: "Repo", title: repo?.title || ref.title || ref.target, meta: repo ? `Repository · read-only clone at ${repo.branch}` : "Repository" };
			}
			case "doc": {
				const doc = this.library.docs.find((meta) => meta.id === ref.target);
				if (!doc) return { id: ref.target, kind: "missing", icon: "file-text", label: "Doc", tag: "Doc", title: ref.title || "Doc", meta: "Not on this library any more" };
				return { id: ref.target, kind: "doc", icon: "file-text", label: "Doc", tag: "Doc", title: doc.title || "Untitled", meta: doc.archived ? "Archived doc on this library" : "Doc on this library" };
			}
			case "canvas":
			case "research":
				return this.#canvasCard(ref);
			default:
				return { id: ref.target, kind: "other", icon: "file", label: "Reference", title: ref.title || ref.target };
		}
	}

	/**
	 * A question the agent asked in this doc was answered here. The pick is in the doc already; the chat that asked
	 * hears it with the doc's other picks, when "Send answers" is pressed (or the doc is left).
	 */
	answered(question: DocQuestion, answer: string): void {
		const docId = this.library.docId;
		if (docId) this.#unsent.set(`${docId}\n${question.chat}\n${question.id}`, { docId, question, answer });
	}

	/** A doc's picks not sent yet, without those whose question was put back since (Change, undo): those are open again. */
	unsentAnswers(docId: string): UnsentAnswer[] {
		void this.library.revision;
		const open = openQuestionIds(pageFragment(this.canvas.doc, docId));
		return [...this.#unsent.values()].filter((a) => a.docId === docId && !open.has(a.question.id));
	}

	/** "Send answers" is on its way. */
	get sending(): boolean {
		return this.#sending > 0;
	}

	/** How many questions of the agent's are still open in a doc. */
	openQuestions(docId: string): number {
		void this.library.revision;
		return openQuestionIds(pageFragment(this.canvas.doc, docId)).size;
	}

	/** Sends the picks of a doc (of every doc when none is named) to the chats that asked: one message per chat. */
	async sendAnswers(docId?: string): Promise<void> {
		const batches = new Map<string, [string, UnsentAnswer][]>();
		for (const [key, answer] of [...this.#unsent]) {
			if (docId && answer.docId !== docId) continue;
			// Put back since (Change, undo): nothing to send, the question asks again.
			if (!this.unsentAnswers(answer.docId).includes(answer)) {
				this.#unsent.delete(key);
				continue;
			}
			const chat = `${answer.docId}\n${answer.question.chat}`;
			batches.set(chat, [...(batches.get(chat) ?? []), [key, answer]]);
		}
		if (!batches.size) return;
		this.#sending++;
		try {
			await Promise.all([...batches.values()].map((batch) => this.#sendBatch(batch)));
		} finally {
			this.#sending--;
		}
	}

	/** One chat's picks of one doc, as one message. Out of the queue while sent (so nothing goes twice), back in when it fails. */
	async #sendBatch(batch: [string, UnsentAnswer][]): Promise<void> {
		const { docId, question } = batch[0]![1];
		for (const [key] of batch) this.#unsent.delete(key);
		const chat = this.session.chats.controller(question.chat, null);
		const ok = await chat.send(answersMessage(batch.map(([, answer]) => answer)), { docId });
		if (ok) return;
		this.session.toast(chat.problem?.message ?? "Your answers are in the doc, but they could not be sent to the chat.", "error");
		// A question picked again meanwhile keeps its newer pick.
		for (const [key, answer] of batch) if (!this.#unsent.has(key)) this.#unsent.set(key, answer);
	}

	/** Files dropped on a Cards block or pasted into a selected one: into Uploads like any other, and placed among its cards (as soon as their blocks exist, before the bytes arrive). */
	filesIntoCards(files: File[], cardsIndex: number, at: number): void {
		this.library.addFiles(files, "side", undefined, (ids) => this.placeInCards(ids, cardsIndex, at));
	}

	/** Blocks dropped into a Cards block: moved there when they were in this doc already (reordering), else added. */
	placeInCards(ids: string[], cardsIndex: number, at: number): void {
		const docId = this.library.docId;
		if (!docId) return;
		this.canvas.editLibrary((doc, origin) => {
			doc.transact(() => {
				const page = pageFragment(doc, docId);
				const cards = page.get(cardsIndex);
				if (!(cards instanceof Y.XmlElement) || cards.nodeName !== "cards") return;
				let index = at;
				for (const id of ids) {
					const block = this.canvas.byId.get(id);
					if (!block) continue;
					// Already in these cards: taken out first, so the drop reorders it.
					const children = cards.toArray();
					const was = children.findIndex((child) => child instanceof Y.XmlElement && child.getAttribute("target") === id);
					if (was >= 0) {
						cards.delete(was, 1);
						if (was < index) index--;
					}
					const el = new Y.XmlElement("reference");
					el.setAttribute("kind", "block");
					el.setAttribute("target", id);
					el.setAttribute("title", blockTitle(block));
					cards.insert(Math.min(index, cards.length), [el]);
					index++;
				}
			}, origin);
		}, "place in cards");
	}

	#show(ref: Reference): ReferenceShown {
		if (ref.kind === "doc") {
			const doc = this.library.docs.find((meta) => meta.id === ref.target);
			return doc ? { kind: "doc", title: doc.title || "Untitled", label: "Doc" } : { kind: "doc", title: ref.title || "Doc", label: "Doc", meta: "not on this library any more", missing: true };
		}
		if (ref.kind === "canvas" || ref.kind === "research") {
			const card = this.#canvasCard(ref);
			return { kind: ref.kind, title: card.title, label: card.label, meta: card.meta, missing: card.kind === "missing" };
		}
		if (ref.kind !== "block") return plainReference(ref, this.files);
		const block = this.canvas.byId.get(ref.target);
		return block ? { kind: "block", title: this.library.titleOf(block), label: KIND_LABEL[block.type] ?? "Block" } : { kind: "block", title: ref.title || "Block", label: "Block", missing: true };
	}

	#openRef(ref: Reference): void {
		if (ref.kind === "block") this.open(ref.target);
		else if (ref.kind === "doc") this.library.open(ref.target);
		else if (ref.kind === "canvas" || ref.kind === "research") {
			if (this.session.sheets?.byId(ref.target)) void goto(this.canvasHref(ref.target));
		}
		else if (ref.kind === "link") window.open(ref.target, "_blank", "noopener,noreferrer");
		else if (ref.kind === "image" || ref.kind === "file") window.open(this.session.fileUrl(ref.target), "_blank", "noopener,noreferrer");
	}

	/** A file or some lines of it, picked in a repository: a code block in the library, which the doc then places. Null for any other option. */
	#pickCode(option: ReferenceOption): Reference | null {
		if (option.ref.kind !== "code") return null;
		const excerpt = this.#repoCode.excerpt(option);
		if (!excerpt) throw new Error("That repository is not in this workspace any more.");
		const block = this.canvas.addCode(excerpt.repo, excerpt);
		if (!block) throw new Error("The library is read-only: nothing can be added to it.");
		return { kind: "block", target: block.id, title: this.library.titleOf(block) };
	}

	/** "New canvas" in the "/" menu: a canvas of the workspace, named for the doc, placed where "/" was typed. */
	async newCanvas(): Promise<Reference> {
		const sheets = this.session.sheets;
		if (!sheets) throw new Error("The workspace's sheets are not loaded yet.");
		const doc = this.library.docs.find((meta) => meta.id === this.library.docId);
		const taken = new Set(sheets.items.map((sheet) => sheet.name));
		const stem = doc?.title ? `${doc.title} canvas` : "Canvas";
		let name = stem;
		for (let n = 2; taken.has(name); n++) name = `${stem} ${n}`;
		const sheet = await sheets.create(name);
		return { kind: "canvas", target: sheet.id!, title: sheet.name };
	}

	options(scope: ReferenceScope): ReferenceOption[] {
		const kind = scope.startsWith("kind:") ? scope.slice(5) : scope === "block" ? "any" : null;
		if (kind === "canvas") {
			// The workspace's canvases, and making a new one.
			const canvases = (this.session.sheets?.items ?? []).filter((sheet) => sheet.kind === "canvas" && sheet.id);
			return [
				...canvases.map((sheet) => ({ id: sheet.id!, title: sheet.name, meta: "Canvas", kind: "canvas" as const, ref: { kind: "canvas", target: sheet.id!, title: sheet.name } satisfies Reference })),
				{ id: NEW_CANVAS, title: "New canvas", meta: "Make one in the workspace", kind: "canvas" as const, ref: { kind: "canvas", target: NEW_CANVAS, title: "New canvas" } satisfies Reference },
			];
		}
		if (kind === "code") {
			// The library's code blocks, then every repository of the workspace to pick a file from.
			const blocks = this.canvas.blocks
				.filter((block) => block.type === "code" && !block.archived)
				.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
				.map((block) => ({ id: block.id, title: this.library.titleOf(block), meta: block.type === "code" ? this.#codeMeta(block) : undefined, kind: "code" as const, group: "In the library", ref: { kind: "block", target: block.id, title: this.library.titleOf(block) } satisfies Reference }));
			return [...blocks, ...this.#repoCode.repos()];
		}
		if (scope === "repo") {
			// The library's repositories, then every other one mounted in the workspace.
			const onLibrary = this.canvas.blocks.filter((block): block is BlockOf<"repo"> => block.type === "repo" && !block.archived);
			const mounted = sourcesOf(this.session.workspace!.id).repos.filter((entry) => !onLibrary.some((block) => block.repoId === entry.repo.id));
			return [
				...onLibrary.map((block) => ({ id: block.id, title: block.title, meta: block.branch, kind: "repo" as const, ref: { kind: "repo" as const, target: block.slug, title: block.title } })),
				...mounted.map((entry) => ({ id: `${MOUNTED}${entry.repo.id}`, title: entry.repo.fullName, meta: entry.branch || entry.repo.defaultBranch, kind: "repo" as const, ref: { kind: "repo" as const, target: entry.repo.slug, title: entry.repo.fullName } })),
			];
		}
		const types = SCOPE_TYPES[kind ?? "any"] ?? SCOPE_TYPES.any!;
		// The library's other docs, by name, after its blocks.
		const docs = (kind ?? "any") === "any" ? this.library.docs.filter((meta) => meta.id !== this.library.docId && !meta.archived).map((meta) => ({ id: meta.id, title: meta.title || "Untitled", meta: "Doc", kind: "doc" as const, ref: { kind: "doc", target: meta.id, title: meta.title || "Untitled" } satisfies Reference })) : [];
		const blocks = this.canvas.blocks
			.filter((block) => types.includes(block.type) && !block.archived)
			.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
			.map((block) => ({ id: block.id, title: this.library.titleOf(block), meta: block.filed === false ? "In Uploads" : (block.folder ?? KIND_LABEL[block.type]), kind: "block" as const, ref: { kind: "block", target: block.id, title: this.library.titleOf(block) } satisfies Reference }));
		return [...blocks, ...docs];
	}

	/** A workspace repository picked in the doc: its block goes on the library, so the mention names it. */
	async #addRepo(option: ReferenceOption): Promise<Reference> {
		const entry = sourcesOf(this.session.workspace!.id).repos.find((mount) => mount.repo.id === option.id.slice(MOUNTED.length));
		if (!entry) throw new Error(`${option.title} is no longer in the workspace.`);
		if (!this.canvas.addRepo({ repoId: entry.repo.id, slug: entry.repo.slug, title: entry.repo.fullName, branch: entry.branch || entry.repo.defaultBranch })) throw new Error(`${option.title} could not be added to this library.`);
		return option.ref;
	}

	/** Pictures and files in text (a reference to a path) load from the workspace. */
	get files(): EditorFiles {
		return {
			url: (path) => this.session.fileUrl(path),
			upload: async (file) => {
				throw new Error(`${file.name} goes in through the page`);
			},
		};
	}

	/** Places a block in the open doc (a preview's "Insert into <doc>"). */
	insert(blockId: string, at: PlaceAt = "end"): void {
		if (this.library.place([blockId], at)) this.library.canvas.host.toast?.(`Placed ${baseName(this.library.titleOf(this.canvas.byId.get(blockId)!))} in ${this.library.current?.title || "the doc"}.`);
	}
}
