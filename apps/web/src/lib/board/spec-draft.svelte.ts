/**
 * "Write a spec from what is picked": Spec mode's Send (or a prototype's Write spec) opens it with what the composer
 * reads. The spec is saved at once, under Specs, as a skeleton made from the picked docs and the kept screens of the
 * picked prototypes; then the board's agent writes it out in that same file, which is shown as it comes in. Single
 * screens can be left out (a prototype is read whole otherwise); what is picked here changes nothing else.
 */
import { untrack } from "svelte";
import { addBlock, type Block, type BlockOf, noteFragmentName, specDraftMarkdown, specDraftMessage, specFileName, specScreens, draftTitle } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { SpecSource } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { newId } from "@yard/shared";
import { blockIcon, type BoardState } from "./board.svelte.ts";

export interface SpecDraftFrom {
	/** What the spec should cover (the composer's text). */
	ask: string;
	docs: { docId: string; whole: boolean; sections?: string[] }[];
	blockIds: string[];
}

export class SpecDraftState {
	/** Sources by id (`doc:<id>`, `block:<id>`) that are read. */
	off = $state.raw<ReadonlySet<string>>(new Set());
	/** Screens left out, as `<blockId>:<screenId>`. */
	leftOut = $state.raw<ReadonlySet<string>>(new Set());
	expanded = $state.raw<ReadonlySet<string>>(new Set());
	specId = $state<string | null>(null);
	chatId = $state<string | null>(null);
	error = $state<string | null>(null);
	/** The skeleton last written into the spec: while the spec still says exactly this, the agent has not started. */
	#skeleton = "";
	#asked = false;
	#stop: () => void;

	constructor(
		readonly session: WorkspaceSession,
		readonly board: BoardState,
		readonly from: SpecDraftFrom,
	) {
		// Prototypes come in unfolded: their screens are what can be left out.
		this.expanded = new Set(from.blockIds.filter((id) => this.board.canvas.byId.get(id)?.type === "prototype").map((id) => `block:${id}`));
		this.#stop = $effect.root(() => {
			$effect(() => {
				void this.off;
				void this.leftOut;
				untrack(() => this.#refresh());
			});
		});
	}

	dispose(): void {
		this.#stop();
	}

	get canvas() {
		return this.board.canvas;
	}

	#prototype(id: string): BlockOf<"prototype"> | null {
		const block = this.canvas.byId.get(id);
		return block?.type === "prototype" ? block : null;
	}

	/** The screens of a prototype the spec reads. */
	screensOf(block: BlockOf<"prototype">) {
		return specScreens(block.screens).filter((screen) => !this.leftOut.has(`${block.id}:${screen.id}`));
	}

	get sources(): SpecSource[] {
		const out: SpecSource[] = [];
		for (const doc of this.from.docs) {
			const meta = this.board.docs.find((d) => d.id === doc.docId);
			if (!meta) continue;
			const sections = this.board.placed(doc.docId).length;
			out.push({ id: `doc:${doc.docId}`, icon: "file-text", title: meta.title || "Untitled", note: doc.whole ? `whole doc${sections ? ` · ${sections} placed` : ""}` : `${doc.sections?.length ?? 0} section${doc.sections?.length === 1 ? "" : "s"}`, on: !this.off.has(`doc:${doc.docId}`) });
		}
		for (const id of this.from.blockIds) {
			const block = this.canvas.byId.get(id);
			if (!block) continue;
			if (block.type === "prototype") {
				const kept = specScreens(block.screens);
				const read = this.screensOf(block);
				const open = (screen: string) => block.comments.filter((c) => c.screen === screen && !c.usedInRound && !c.replyTo && !c.agent).length;
				out.push({
					id: `block:${id}`,
					icon: "grid",
					title: `${this.board.titleOf(block)} · round ${block.round}`,
					note: read.length === kept.length ? `all ${kept.length} kept screen${kept.length === 1 ? "" : "s"}` : `${read.length} of ${kept.length} screens`,
					on: !this.off.has(`block:${id}`),
					expanded: this.expanded.has(`block:${id}`),
					screens: kept.map((screen) => ({ id: screen.id, name: screen.name, thumb: this.session.fileUrl(screen.image), note: open(screen.id) ? `${open(screen.id)} comment${open(screen.id) === 1 ? "" : "s"}` : "kept", on: !this.leftOut.has(`${id}:${screen.id}`) })),
				});
			} else out.push({ id: `block:${id}`, icon: blockIcon(block), title: this.board.titleOf(block), note: "picked", on: !this.off.has(`block:${id}`) });
		}
		const prototypes = this.from.blockIds.filter((id) => this.#prototype(id)).length;
		if (this.from.ask.trim()) out.push({ id: "overall", icon: "comment", title: "Overall comments", note: prototypes ? `${prototypes} prototype${prototypes === 1 ? "" : "s"}` : "your message", on: !this.off.has("overall") });
		return out;
	}

	toggle(id: string): void {
		const next = new Set(this.off);
		if (!next.delete(id)) next.add(id);
		this.off = next;
	}

	toggleScreen(sourceId: string, screenId: string): void {
		const key = `${sourceId.replace(/^block:/, "")}:${screenId}`;
		const next = new Set(this.leftOut);
		if (!next.delete(key)) next.add(key);
		this.leftOut = next;
	}

	expand(id: string): void {
		const next = new Set(this.expanded);
		if (!next.delete(id)) next.add(id);
		this.expanded = next;
	}

	get #input() {
		const docs = this.from.docs
			.filter((d) => !this.off.has(`doc:${d.docId}`))
			.flatMap((d) => {
				const meta = this.board.docs.find((m) => m.id === d.docId);
				return meta ? [{ title: meta.title || "Untitled", ...(d.whole ? {} : { sections: d.sections ?? [] }) }] : [];
			});
		const prototypes = this.from.blockIds
			.filter((id) => !this.off.has(`block:${id}`))
			.flatMap((id) => {
				const block = this.#prototype(id);
				return block ? [{ title: this.board.titleOf(block), dir: block.dir, round: block.round, screens: this.screensOf(block), comments: block.comments }] : [];
			});
		const files = this.from.blockIds.filter((id) => !this.off.has(`block:${id}`) && !this.#prototype(id)).flatMap((id) => (this.canvas.byId.get(id) ? [this.board.titleOf(this.canvas.byId.get(id)!)] : []));
		return { ask: this.off.has("overall") ? "" : this.from.ask, docs, prototypes, files };
	}

	get line(): string {
		const input = this.#input;
		const sources = input.docs.length + input.prototypes.length + input.files.length;
		const screens = input.prototypes.reduce((sum, p) => sum + p.screens.length, 0);
		return `Draft · written from ${sources} source${sources === 1 ? "" : "s"}, ${screens} screen${screens === 1 ? "" : "s"}`;
	}

	get spec(): BlockOf<"spec"> | null {
		const block = this.specId ? this.canvas.byId.get(this.specId) : null;
		return block?.type === "spec" ? block : null;
	}

	get file(): string {
		return this.spec?.file?.replace(/^canvas\//, "") ?? specFileName(draftTitle(this.#input));
	}

	/** The agent is writing: its chat runs. */
	get writing(): boolean {
		const chat = this.chatId ? this.session.chats.peek(this.chatId) : undefined;
		return !!chat?.running || (this.#asked && !chat?.loaded);
	}

	/** Saves the spec under Specs with its skeleton, then asks the agent to write it. */
	async start(): Promise<boolean> {
		if (this.specId || this.canvas.readOnly) return !!this.specId;
		const input = this.#input;
		const title = draftTitle(input);
		// One file per spec: a name another spec has gets `-2`.
		const taken = new Set(this.canvas.blocks.flatMap((b) => (b.type === "spec" || b.type === "note") && b.file ? [b.file] : []));
		let name = specFileName(title).replace(/\.md$/, "");
		for (let n = 2; taken.has(`canvas/${name}.md`); n++) name = `${specFileName(title).replace(/\.md$/, "")}-${n}`;
		const id = newId("blk");
		const markdown = specDraftMarkdown(input);
		this.#skeleton = markdown;
		const made = this.canvas.editNotes(({ doc, origin, by, byId, fragment }) => {
			addBlock(doc, { type: "spec", id, x: 0, y: 0, title, file: `canvas/${name}.md`, folder: "Specs", by, byId }, origin);
			applyMarkdownToFragment(fragment(id), markdown, origin);
		}, "write spec");
		if (!made) return false;
		this.specId = id;
		return this.#ask(specDraftMessage({ ...input, file: `canvas/${name}.md` }));
	}

	async #ask(text: string): Promise<boolean> {
		const spec = this.spec;
		if (!spec) return false;
		try {
			const chat = this.chatId ? { id: this.chatId } : await unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws: this.session.workspace!.id } }, body: { blockId: spec.id, sheetId: this.session.sheetId, title: (spec.title || "Spec").slice(0, 200) } }));
			this.chatId = chat.id;
			this.#asked = true;
			const docs = this.from.docs.filter((d) => !this.off.has(`doc:${d.docId}`));
			const blocks = this.from.blockIds.filter((id) => !this.off.has(`block:${id}`));
			await this.session.chats.controller(chat.id, null).send(text, { contextBlockIds: blocks, contextDocs: docs, boardId: this.board.host.boardId(), ...(this.board.docId ? { docId: this.board.docId } : {}) });
			return true;
		} catch (err) {
			this.error = errorText(err);
			this.session.toast(this.error, "error");
			return false;
		}
	}

	/** What is read changed: the skeleton follows while the agent has not written yet; after, the agent is told. */
	#refresh(): void {
		const spec = this.spec;
		if (!spec) return;
		const fragment = this.canvas.noteFragment(spec.id);
		const now = fragmentToMarkdown(fragment);
		const next = specDraftMarkdown(this.#input);
		if (next === this.#skeleton) return;
		if (now.trim() === this.#skeleton.trim()) {
			this.#skeleton = next;
			this.canvas.editNotes(({ origin, fragment: of }) => applyMarkdownToFragment(of(spec.id), next, origin), "spec sources");
			return;
		}
		this.#skeleton = next;
		const leftOut = this.sources.flatMap((s) => [...(s.on ? [] : [s.title]), ...(s.screens ?? []).filter((sc) => !sc.on).map((sc) => `${s.title} › ${sc.name}`)]);
		void this.#ask(`What the spec reads changed. ${leftOut.length ? `Leave out: ${leftOut.join(", ")}.` : "Everything picked is read again."} Update the spec in its file.`);
	}

	/** The blocks the project made from the spec is about. */
	get links(): Block[] {
		return this.from.blockIds.filter((id) => !this.off.has(`block:${id}`)).flatMap((id) => this.canvas.byId.get(id) ?? []);
	}

	/** The spec's text right now, for the dialog's draft. */
	get fragment() {
		return this.specId ? this.canvas.doc.getXmlFragment(noteFragmentName(this.specId)) : null;
	}
}
