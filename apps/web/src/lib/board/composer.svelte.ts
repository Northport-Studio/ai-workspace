/**
 * The composer of a board's doc, or of the board's overview (all docs and projects) when no doc is open: one message, the mode it is sent in (Ask, Work, Spec, Prototype, and Refine on a
 * prototype's page), what it reads and the files that go with it.
 *
 * - **What it reads** is the page on screen (the open doc, or the prototype whose page this is), without a tick, and
 *   what is ticked (`Picked`) besides. Opening another page swaps it; ticks stay. With nothing ticked, the blocks
 *   placed or mentioned in the open doc are read too (a repository named in its text by its repo block); with sections of it ticked in its margin, only those sections are. With no doc
 *   open (the overview) it reads only what is ticked. What the chip lists is exactly what is sent: the docs as `contextDocs`, the blocks as `contextBlockIds`.
 * - **Files** attached, pasted or dropped are uploaded into the board's Uploads as they are added (they stay for the
 *   doc and later questions), with where they came from.
 * - **Modes** map onto the request kinds: Ask answers in the chat on the doc, Work starts a project, Prototype makes a
 *   prototype, Spec starts a project that writes its spec first (the spec lives in that project, not on the board), Refine makes a prototype's next round. Each but Ask opens a tab
 *   of its own in the right column.
 * - Offline, the message is kept as a draft (per doc, in this browser) and sent when the connection is back.
 * - **Ask** goes with the agent, model and effort picked (`agent`, remembered per workspace as in the main chat). While
 *   the chat it goes to (`target`) works, what is written is queued or steered into the turn, and that chat's queue
 *   shows over the composer, each message editable in the box.
 */
import { untrack } from "svelte";
import { type Block, isKept, type PrototypePrefs, updateBlock } from "@yard/shared/canvas";
import type { DocComposerAttachKind, DocComposerAttachment, DocComposerContextItem, DocComposerMode, DocComposerPrefs, DocComposerSearchItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { AgentChoiceState } from "#lib/chat/agent-choice.svelte.ts";
import type { ChatController } from "#lib/chat/chat.svelte.ts";
import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { CreateContainerInput } from "#lib/state/containers.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { blockIcon, formatBytes, pageText, type BoardState } from "./board.svelte.ts";
import type { DocChatsState } from "./doc-chats.svelte.ts";

export const MAX_ATTACHMENT = 50 * 1024 * 1024;

/** A file of the message: uploaded into Uploads as a block, or refused. */
interface Attachment {
	id: string;
	file: File;
	blockId: string | null;
	state: DocComposerAttachment["state"];
}

const storage = {
	get(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	set(key: string, value: string | null): void {
		try {
			if (value === null) localStorage.removeItem(key);
			else localStorage.setItem(key, value);
		} catch {
			// Only the draft is lost.
		}
	},
};

const extOf = (name: string): string => (name.includes(".") ? (name.split(".").pop() ?? "").toUpperCase().slice(0, 5) : "FILE");
const isAudio = (file: File) => file.type.startsWith("audio/") || /\.(m4a|mp3|wav|ogg|webm|aac|flac)$/i.test(file.name);

/** What a run of Prototype mode would make, said before Send ("Left as it is, it would make …"). */
export function prefsSummary(prefs: DocComposerPrefs, from: string): string {
	const KIND: Record<string, string> = { web: "a web app", mobile: "a mobile app", tablet: "a tablet app", dashboard: "a dashboard", desktop: "a desktop app", landing: "a landing page", email: "an email", slides: "slides" };
	const LOOK: Record<string, string> = { wireframe: "as wireframes", product: "in the product's styles", polished: "polished" };
	const parts = [prefs.kind ? KIND[prefs.kind] : "whatever fits the request", prefs.look ? LOOK[prefs.look] : "in the product's styles", prefs.directions ? `${["one direction", "two directions", "three directions"][prefs.directions - 1]}` : "as many directions as it takes"];
	const also = prefs.also.length ? `, with ${prefs.also.map((a) => ({ empty: "empty states", errors: "errors", loading: "loading", dialogs: "dialogs" })[a] ?? a).join(", ")}` : "";
	return `Left as it is, it would make ${parts.join(", ")}${also}, from ${from}.`;
}

export class DocComposerState {
	text = $state("");
	mode = $state<DocComposerMode>("ask");
	/** Context items left out with ×, by id. Reset when what is picked changes. */
	excluded = $state.raw<ReadonlySet<string>>(new Set());
	contextOpen = $state(false);
	attachOpen = $state(false);
	search = $state<{ open: boolean; query: string; active: number; only: "repos" | null }>({ open: false, query: "", active: 0, only: null });
	expanded = $state(false);
	specifyOpen = $state(false);
	prefs = $state<DocComposerPrefs>({ also: [] });
	attachments = $state.raw<Attachment[]>([]);
	/** The chat a question went to, while its answer is on the way. */
	sendingTo = $state<string | null>(null);
	busy = $state(false);
	online = $state(typeof navigator === "undefined" ? true : navigator.onLine);
	/** A draft kept while offline, waiting to go. */
	queued = $state(false);
	readonly dictation: Dictation;
	/** The agent, model and effort Ask sends with: the workspace's defaults until one is picked. */
	readonly agent: AgentChoiceState;
	#seq = 0;
	#stop: () => void;
	/** The turn of the message sent was seen running or queued. */
	#started = false;

	constructor(
		readonly session: WorkspaceSession,
		readonly board: BoardState,
		readonly chats: DocChatsState,
		/** On a prototype's page: Refine is a mode, and what it refines. */
		readonly refine: { blockId: () => string | null; send: (overall: string, attachments: string[]) => Promise<boolean> } | null = null,
	) {
		this.dictation = new Dictation(() => session.workspace?.orgId ?? null);
		this.agent = new AgentChoiceState(session.workspace!.id, () => ({ provider: session.workspace?.defaultAgent ?? null, model: session.workspace?.defaultModel ?? null, effort: session.workspace?.defaultEffort ?? null }));
		void this.agent.load();
		if (refine) this.mode = "refine";
		this.#stop = $effect.root(() => {
			// The draft of each doc is kept in this browser, so a reload or going offline loses nothing.
			$effect(() => {
				const key = this.#draftKey;
				untrack(() => {
					const saved = storage.get(key);
					if (!saved) return;
					try {
						const draft = JSON.parse(saved) as { text: string; mode: DocComposerMode; queued?: boolean };
						this.text = draft.text;
						if (draft.mode !== "refine" || refine) this.mode = draft.mode;
						this.queued = !!draft.queued;
					} catch {
						// A broken draft is dropped.
					}
				});
			});
			$effect(() => {
				const draft = { text: this.text, mode: this.mode, queued: this.queued };
				const key = this.#draftKey;
				untrack(() => storage.set(key, draft.text.trim() ? JSON.stringify(draft) : null));
			});
			// What is picked changed: whatever was left out of the old context comes back.
			$effect(() => {
				void this.board.picked.count;
				void this.board.docId;
				void this.refine?.blockId();
				untrack(() => (this.excluded = new Set()));
			});
			// Back online: a kept draft goes.
			$effect(() => {
				const on = () => {
					this.online = true;
					if (this.queued) void this.send();
				};
				const off = () => (this.online = false);
				window.addEventListener("online", on);
				window.addEventListener("offline", off);
				return () => {
					window.removeEventListener("online", on);
					window.removeEventListener("offline", off);
				};
			});
			// The answer is in: Stop turns back into Send. Only once the turn was seen to start (or wait in the queue): right
			// after Send, the chat may not know of it yet.
			$effect(() => {
				const id = this.sendingTo;
				if (!id) return;
				const chat = this.session.chats.peek(id);
				const busy = (chat?.running ?? false) || (chat?.queue.length ?? 0) > 0 || !!chat?.live;
				if (busy) {
					this.#started = true;
					return;
				}
				if (!this.#started) return;
				// Between leaving the queue and the turn saying it runs, the chat is idle for a moment: only a second of it counts.
				const timer = setTimeout(() => untrack(() => this.#settle(id)), 1000);
				return () => clearTimeout(timer);
			});
			// A turn that never shows up does not leave Stop on screen for good.
			$effect(() => {
				const id = this.sendingTo;
				if (!id) return;
				const timer = setTimeout(() => untrack(() => !this.#started && this.#settle(id)), 30_000);
				return () => clearTimeout(timer);
			});
		});
	}

	dispose(): void {
		this.#stop();
		this.dictation.stop();
	}

	get #draftKey(): string {
		return `yard:composer:${this.session.user.id}:${this.board.host.boardId()}:${this.board.docId ?? "none"}${this.refine ? `:${this.refine.blockId() ?? ""}` : ""}`;
	}

	get modes(): DocComposerMode[] {
		return this.refine ? ["ask", "work", "spec", "prototype", "refine"] : ["ask", "work", "spec", "prototype"];
	}

	// ── What it reads ────────────────────────────────────────────────────

	/** The page on screen: the open doc, or the prototype whose page this is. It is read without being ticked. */
	get #page(): { kind: "doc" | "block"; id: string } | null {
		const proto = this.refine?.blockId();
		if (proto) return { kind: "block", id: proto };
		return this.board.docId ? { kind: "doc", id: this.board.docId } : null;
	}

	/** Nothing is ticked: the page on screen and what is placed or mentioned in it are read. */
	get #byDefault(): boolean {
		return this.board.picked.empty;
	}

	get context(): DocComposerContextItem[] {
		const board = this.board;
		const picked = board.picked;
		const items: DocComposerContextItem[] = [];
		const seen = new Set<string>();
		const push = (item: DocComposerContextItem) => {
			if (seen.has(item.id)) return;
			seen.add(item.id);
			items.push(item);
		};
		const doc = (id: string, note: string) => {
			const meta = board.docs.find((d) => d.id === id);
			if (meta) push({ id: `doc:${id}`, icon: "file-text", title: meta.title || "Untitled", note });
		};
		const block = (id: string, note: string) => {
			const b = board.canvas.byId.get(id);
			if (!b) return;
			if (b.type === "prototype") {
				const kept = b.screens.filter((s) => isKept(s) && !s.capture).length;
				push({ id: `block:${id}`, icon: "grid", title: `${board.titleOf(b)} · ${kept} kept screen${kept === 1 ? "" : "s"}`, note });
			} else push({ id: `block:${id}`, icon: blockIcon(b), thumb: b.type === "image" && b.file ? this.session.fileUrl(b.file) : undefined, title: board.titleOf(b), note });
		};
		// The page on screen comes first, unticked. A doc narrowed to sections in its margin is read by those instead.
		const page = this.#page;
		if (page?.kind === "doc" && !picked.sections.has(page.id)) {
			const text = pageText(board.canvas.doc, page.id, 100_000);
			const sections = Math.max(1, (text.match(/^#{1,6} /gm) ?? []).length + (text && !/^#{1,6} /.test(text) ? 1 : 0));
			doc(page.id, `this doc · ${sections} section${sections === 1 ? "" : "s"}`);
			if (this.#byDefault) {
				const placed = board.placed(page.id);
				for (const id of board.referenced(page.id)) block(id, placed.includes(id) ? "placed in it" : "mentioned in it");
			}
		} else if (page?.kind === "block") block(page.id, "this page");
		for (const id of picked.docs) doc(id, "whole doc");
		for (const [docId, sections] of picked.sections) {
			if (picked.docs.has(docId)) continue;
			const meta = board.docs.find((d) => d.id === docId);
			for (const heading of sections) push({ id: `section:${docId}:${heading}`, icon: "file-text", title: heading || meta?.title || "Untitled", note: `section of ${meta?.title || "Untitled"}` });
		}
		for (const id of picked.blocks) {
			if (board.canvas.byId.has(id)) block(id, board.groups.find((g) => g.blocks.some((x) => x.id === id))?.label ?? "");
		}
		return items.filter((item) => !this.excluded.has(item.id));
	}

	get chip(): string {
		const items = this.context;
		if (!items.length) return "Nothing picked: only your message";
		if (this.#byDefault && this.#page?.kind === "doc" && items[0]?.id.startsWith("doc:")) {
			const refs = items.length - 1;
			return refs ? `${items[0].title} and its ${refs} reference${refs === 1 ? "" : "s"}` : items[0].title;
		}
		const names = items.map((item) => (item.note === "whole doc" ? `${item.title} (whole doc)` : item.title));
		return names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
	}

	readonly notRead = "Not read: other docs, the rest of the board, the repository. Tick them in the side or add with @.";

	/** The docs as sent: whole, or by the headings of their sections. */
	get contextDocs(): { docId: string; whole: boolean; sections?: string[] }[] {
		const items = this.context;
		const out: { docId: string; whole: boolean; sections?: string[] }[] = [];
		for (const item of items) {
			if (item.id.startsWith("doc:")) out.push({ docId: item.id.slice(4), whole: true });
		}
		const bySection = new Map<string, string[]>();
		for (const item of items) {
			if (!item.id.startsWith("section:")) continue;
			const [, docId, ...rest] = item.id.split(":");
			bySection.set(docId!, [...(bySection.get(docId!) ?? []), rest.join(":")]);
		}
		for (const [docId, sections] of bySection) out.push({ docId, whole: false, sections: sections.filter(Boolean).length ? sections.filter(Boolean) : undefined });
		return out;
	}

	/** The blocks as sent: what the chip lists, and the files attached. */
	get contextBlockIds(): string[] {
		const ids = this.context.filter((item) => item.id.startsWith("block:")).map((item) => item.id.slice(6));
		return [...new Set([...ids, ...this.attachments.flatMap((a) => (a.state === "ready" && a.blockId ? [a.blockId] : []))])];
	}

	removeContext(id: string): void {
		this.excluded = new Set([...this.excluded, id]);
	}

	get placeholder(): string {
		// No doc open (all docs and projects): what is ticked is the context, or nothing is.
		const title = this.board.docId ? this.board.current?.title || "this doc" : this.context.length ? "what is ticked" : "";
		switch (this.mode) {
			case "work":
				return title ? `Say what should be done, with ${title} as context` : "Say what should be done";
			case "spec":
				return "What should the spec cover?";
			case "prototype":
				return "What should the prototype show?";
			case "refine":
				return "Ask, or an overall comment for Refine";
			default:
				if (this.context.length && !this.board.docId) return "Ask about what is ticked, or start work with it";
				return this.context.length && title ? `Ask about ${title}, or tick something to ask about it` : "Ask, or start work. Paste, drop or attach files; @ adds anything from the board.";
		}
	}

	// ── @: docs and files of the board ───────────────────────────────────

	get searchItems(): DocComposerSearchItem[] {
		const q = this.search.query.trim().toLowerCase();
		const board = this.board;
		const docs: DocComposerSearchItem[] =
			this.search.only === "repos" ? [] : board.docs.map((d) => ({ id: `doc:${d.id}`, icon: "file-text", title: d.title || "Untitled", group: "Docs · whole doc", checked: board.picked.isDoc(d.id) }));
		const blocks: DocComposerSearchItem[] = board.groups.flatMap((group) =>
			group.blocks.filter((b) => this.search.only !== "repos" || b.type === "repo").map((b) => ({ id: `block:${b.id}`, icon: blockIcon(b), title: board.titleOf(b), group: b.folder ? b.folder.split("/")[0]! : group.label, checked: board.picked.isBlock(b.id) })),
		);
		return [...docs, ...blocks].filter((item) => !q || item.title.toLowerCase().includes(q)).slice(0, 60);
	}

	openSearch(open: boolean, only: "repos" | null = null): void {
		this.search = { open, query: "", active: 0, only };
		if (open) this.attachOpen = false;
	}

	moveSearch(by: number): void {
		const count = this.searchItems.length;
		if (count) this.search = { ...this.search, active: (this.search.active + by + count) % count };
	}

	pick(id: string): void {
		if (id.startsWith("doc:")) this.board.picked.toggleDoc(id.slice(4));
		else if (id.startsWith("block:")) this.board.picked.toggleBlock(id.slice(6));
	}

	// ── Files ────────────────────────────────────────────────────────────

	get attachmentViews(): DocComposerAttachment[] {
		return this.attachments.map((a) => {
			const block = a.blockId ? this.board.canvas.byId.get(a.blockId) : undefined;
			const progress = a.blockId ? this.board.canvas.uploads.get(a.blockId) : undefined;
			const kind = extOf(a.file.name);
			const thumb = block?.type === "image" && block.file ? this.session.fileUrl(block.file) : undefined;
			const size = formatBytes(a.file.size);
			const detail =
				a.state === "too-large"
					? `Too large: ${size}, 50 MB max`
					: a.state === "failed"
						? "Upload stopped"
						: a.state === "uploading"
							? `Uploading ${Math.round((progress ?? 0) * 100)}%`
							: `${a.file.type === "" && !thumb ? kind : kind} · ${size}`;
			return { id: a.id, name: a.file.name || "file", kind, thumb, detail, state: a.state, progress };
		});
	}

	get transcribed(): boolean {
		return this.attachments.some((a) => isAudio(a.file) && a.state !== "too-large");
	}

	get uploading(): boolean {
		return this.attachments.some((a) => a.state === "uploading");
	}

	/** Attached, pasted or dropped: each file goes into Uploads at once (a file over 50 MB is refused, and stays out). */
	addFiles(files: File[]): void {
		if (this.board.readOnly) return this.board.canvas.refused();
		for (const file of files) {
			const id = `a${++this.#seq}`;
			if (file.size > MAX_ATTACHMENT) {
				this.attachments = [...this.attachments, { id, file, blockId: null, state: "too-large" }];
				continue;
			}
			this.attachments = [...this.attachments, { id, file, blockId: null, state: "uploading" }];
			this.#upload(id, file);
		}
		this.attachOpen = false;
	}

	#upload(id: string, file: File): void {
		const set = (patch: Partial<Attachment>) => (this.attachments = this.attachments.map((a) => (a.id === id ? { ...a, ...patch } : a)));
		void this.board.canvas.addFiles([file], undefined, {
			cameFrom: { via: "composer", ...(this.board.docId ? { docId: this.board.docId } : {}), mode: this.mode },
			onadded: (ids) => set({ blockId: ids[0] ?? null }),
		}).then(() => {
			const a = this.attachments.find((x) => x.id === id);
			const block = a?.blockId ? this.board.canvas.byId.get(a.blockId) : undefined;
			const ok = !!block && "file" in block && !!block.file && !("uploading" in block && block.uploading);
			set({ state: ok ? "ready" : "failed", ...(ok ? {} : { blockId: null }) });
			if (ok && isAudio(file)) void this.#transcribe(file);
		});
	}

	/** A recording attached to the message: its transcript is kept beside it in Uploads and read with it. */
	async #transcribe(file: File): Promise<void> {
		if (file.size > 20 * 1024 * 1024) return;
		try {
			const audio = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
				reader.onerror = () => reject(reader.error);
				reader.readAsDataURL(file);
			});
			const result = await unwrap(api.POST("/v1/stt/transcribe", { body: { audio, mimeType: file.type || "audio/mp4", org: this.session.workspace?.orgId } as never }));
			const text = (result as { text?: string }).text?.trim();
			if (!text) return;
			const note = this.board.canvas.addNote(undefined, `# Transcript of ${file.name}\n\n${text}\n`);
			if (!note) return;
			this.board.canvas.editBoard((doc, origin) => void updateBlock(doc, note.id, { filed: false, cameFrom: { via: "composer", ...(this.board.docId ? { docId: this.board.docId } : {}), mode: this.mode } } as Partial<Block>, origin), "transcript");
			this.board.picked.toggleBlock(note.id, true);
		} catch {
			// No transcription here: the recording itself still goes with the message.
		}
	}

	removeAttachment(id: string): void {
		this.attachments = this.attachments.filter((a) => a.id !== id);
	}

	retry(id: string): void {
		const a = this.attachments.find((x) => x.id === id);
		if (!a) return;
		this.attachments = this.attachments.map((x) => (x.id === id ? { ...x, state: "uploading", blockId: null } : x));
		this.#upload(id, a.file);
	}

	async attachFrom(kind: DocComposerAttachKind, pickFiles: () => void): Promise<void> {
		if (kind === "computer") return pickFiles();
		if (kind === "board") return this.openSearch(true);
		if (kind === "repo") return this.openSearch(true, "repos");
		if (kind === "link") {
			const url = window.prompt("A link to read with the message")?.trim();
			if (!url) return;
			const before = new Set(this.board.canvas.blocks.map((b) => b.id));
			if (!this.board.canvas.addLink(/^https?:\/\//i.test(url) ? url : `https://${url}`)) return;
			const made = this.board.canvas.blocks.find((b) => !before.has(b.id) && b.type === "link") ?? [...this.board.canvas.blocks].reverse().find((b) => b.type === "link");
			if (made) {
				this.board.canvas.editBoard((doc, origin) => void updateBlock(doc, made.id, { filed: false, cameFrom: { via: "composer", ...(this.board.docId ? { docId: this.board.docId } : {}), mode: this.mode } } as Partial<Block>, origin), "attach link");
				this.board.picked.toggleBlock(made.id, true);
			}
			this.attachOpen = false;
			return;
		}
		if (kind === "screenshot") {
			try {
				const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
				const video = document.createElement("video");
				video.srcObject = stream;
				await video.play();
				const canvas = document.createElement("canvas");
				canvas.width = video.videoWidth;
				canvas.height = video.videoHeight;
				canvas.getContext("2d")?.drawImage(video, 0, 0);
				for (const track of stream.getTracks()) track.stop();
				const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
				if (blob) this.addFiles([new File([blob], `Screenshot ${new Date().toLocaleTimeString().replace(/:/g, ".")}.png`, { type: "image/png" })]);
			} catch {
				this.session.toast("No screenshot: the screen was not shared.", "error");
			}
		}
	}

	dictate(): void {
		this.dictation.toggle((phrase) => (this.text = appendDictated(this.text, phrase)));
	}

	// ── Prototype mode ───────────────────────────────────────────────────

	get specifySummary(): string {
		const from = this.context.length ? this.chip : "your message";
		return prefsSummary(this.prefs, from);
	}

	setPrefs(prefs: DocComposerPrefs): void {
		this.prefs = { ...prefs, also: [...(prefs.also ?? [])] };
	}

	// ── Sending ──────────────────────────────────────────────────────────

	/**
	 * The chat Ask goes to, when it is there already: the chat shown, when it is on the open doc (as `chatForAsk` picks
	 * it). Null when Ask would start a new one.
	 */
	get target(): ChatController | null {
		const tab = this.chats.activeTab;
		if (tab?.kind !== "chat") return null;
		const chat = this.session.chatTabs.chats.find((c) => c.id === tab.id);
		if (!chat || (this.chats.docOf(chat) !== this.board.docId && this.chats.elsewhere)) return null;
		return this.session.chats.controller(tab.id, null);
	}

	/** A queued message of the target chat is in the box being edited: the box shows that chat's draft. */
	get editing(): boolean {
		return this.mode === "ask" && !!this.target?.editing;
	}

	/** What the box shows: the message being written, or the queued one being edited. */
	get shownText(): string {
		return this.editing ? this.target!.draft : this.text;
	}

	setText(value: string): void {
		if (this.editing) this.target!.draft = value;
		else this.text = value;
	}

	get canSend(): boolean {
		if (this.editing) return !this.board.readOnly && !!this.target!.draft.trim();
		if (this.board.readOnly || this.busy || this.uploading) return false;
		const files = this.attachments.some((a) => a.state === "ready");
		return !!this.text.trim() || files || (this.mode === "refine" && !!this.refine) || (this.mode === "spec" && this.context.length > 0);
	}

	/** While an answer is on its way: Stop, and where it answers. */
	get sending(): { line: string } | null {
		const target = this.mode === "ask" ? this.target : null;
		const id = this.sendingTo ?? (target && (target.running || target.queue.length > 0) ? target.id : null);
		if (!id) return null;
		const chat = this.session.chatTabs.chats.find((c) => c.id === id);
		return { line: `Answering in the chat · ${chat?.title || "New chat"}` };
	}

	#settle(chatId: string): void {
		if (this.sendingTo === chatId) this.sendingTo = null;
		this.chats.markStarting(chatId, false);
	}

	async stop(): Promise<void> {
		const id = this.sendingTo;
		if (!id) return void (await this.target?.stop());
		await this.session.chats.peek(id)?.stop();
		this.#settle(id);
	}

	// ── The target chat's queue ──────────────────────────────────────────

	/** "Edit" on a queued message: its words come into the box, and Send saves them in its place. */
	editQueued(itemId: string): void {
		this.target?.editQueued(itemId);
	}

	cancelEdit(): void {
		this.target?.cancelEdit();
	}

	/** Steer: what is written goes into the running turn at its next step (queued when the turn cannot take it). */
	async steer(): Promise<boolean> {
		if (this.mode !== "ask" || !this.canSend) return false;
		return this.#ask(this.text.trim(), true);
	}

	get #attachmentPaths(): string[] {
		return this.attachments.flatMap((a) => {
			const block = a.state === "ready" && a.blockId ? this.board.canvas.byId.get(a.blockId) : undefined;
			return block && "file" in block && block.file ? [block.file] : [];
		});
	}

	/** `/discard`: the message, its files and what was left out of the context, emptied. */
	discard(): void {
		this.#reset();
	}

	#reset(): void {
		this.text = "";
		this.attachments = [];
		this.excluded = new Set();
		this.contextOpen = false;
		this.attachOpen = false;
		this.specifyOpen = false;
		// Specify is for this run only: the next one starts from "Nothing set".
		this.prefs = { also: [] };
		this.queued = false;
		this.expanded = false;
	}

	/** Sends in the mode picked. Offline, the message is kept and sent when the connection is back. */
	async send(): Promise<boolean> {
		if (!this.canSend && !this.queued) return false;
		if (!this.online) {
			this.queued = true;
			this.session.toast("Offline: kept as a draft, sent when you're back.");
			return false;
		}
		if (this.editing) return this.target!.saveEdit();
		const text = this.text.trim();
		this.busy = true;
		try {
			switch (this.mode) {
				case "ask":
					return await this.#ask(text);
				case "work":
				case "spec":
					return await this.#project(text, this.mode);
				case "prototype":
					return await this.#prototype(text);
				case "refine":
					if (!this.refine) return false;
					if (await this.refine.send(text, this.#attachmentPaths)) {
						this.#reset();
						return true;
					}
					return false;
			}
		} catch (err) {
			this.session.toast(errorText(err), "error");
			return false;
		} finally {
			this.busy = false;
		}
	}

	async #ask(text: string, steer = false): Promise<boolean> {
		const chatId = await this.chats.chatForAsk();
		if (!chatId) return false;
		const chat = this.session.chats.controller(chatId, null);
		const body = text || `Here ${this.attachments.length === 1 ? "is a file" : "are some files"}.`;
		this.chats.markStarting(chatId, true);
		const options = { ...this.agent.choice, contextBlockIds: this.contextBlockIds, contextDocs: this.contextDocs, boardId: this.board.host.boardId(), ...(this.board.docId ? { docId: this.board.docId } : {}), attachments: this.#attachmentPaths };
		const ok = steer ? await chat.sendAndSteer(body, options) : await chat.send(body, options);
		if (!ok) {
			this.chats.markStarting(chatId, false);
			if (chat.problem) this.session.toast(chat.problem.message, "error");
			return false;
		}
		this.#started = false;
		this.sendingTo = chatId;
		this.#usedIn(chatId);
		this.#reset();
		return true;
	}

	/** The files that went with a message say which chat used them (the Uploads page's "Used in"). */
	#usedIn(chatId: string): void {
		const ids = this.attachments.flatMap((a) => (a.state === "ready" && a.blockId ? [a.blockId] : []));
		if (!ids.length) return;
		this.board.canvas.editBoard((doc, origin) => {
			for (const id of ids) {
				const block = this.board.canvas.byId.get(id);
				if (block?.cameFrom) updateBlock(doc, id, { cameFrom: { ...block.cameFrom, chatId } } as Partial<Block>, origin);
			}
		}, "used in a chat");
	}

	/** Work (a project that starts at once) or Spec (a project that writes its spec first): its tab shows how it goes. */
	async #project(text: string, mode: "work" | "spec"): Promise<boolean> {
		// Spec mode may go with only what is picked: the project's agent writes the spec from it.
		if (!text && (mode === "work" || !this.context.length)) return false;
		const session = this.session;
		const board = this.board;
		const sheetId = session.sheetId;
		const blocks = this.contextBlockIds.map((blockId) => ({ sheetId, blockId }));
		const docs = this.contextDocs
			.map((entry) => {
				const meta = board.docs.find((d) => d.id === entry.docId);
				const body = pageText(board.canvas.doc, entry.docId, 12_000);
				return meta && body ? `## From the doc "${meta.title || "Untitled"}"${entry.whole ? "" : ` (sections: ${(entry.sections ?? []).join(", ")})`}\n\n${body}` : "";
			})
			.filter(Boolean);
		const mounted = sourcesOf(session.workspace!.id).repos;
		const repoIds = new Set(this.contextBlockIds.flatMap((id) => {
			const b = board.canvas.byId.get(id);
			return b?.type === "repo" || b?.type === "code" ? [b.repoId] : [];
		}));
		const repos = [...repoIds].map((repoId) => ({ repoId, mode: (mounted.find((entry) => entry.repo.id === repoId)?.readOnly ? "readonly" : "worktree") as "readonly" | "worktree" }));
		const body: CreateContainerInput = {
			instructions: [text || "Write the spec from what is picked.", ...docs].join("\n\n").slice(0, 60_000),
			start: true,
			flow: mode === "work" ? "direct" : "spec",
			blockIds: [],
			...(sheetId ? { sheetId } : {}),
			blocks,
			excludedPins: [],
			repos,
			attachments: this.#attachmentPaths,
		};
		const container = await session.containerState!.create(body);
		if (!container) throw new Error(session.containerState!.error ?? "The project could not be created.");
		this.chats.show({ kind: "project", id: container.id });
		this.#reset();
		return true;
	}

	async #prototype(text: string): Promise<boolean> {
		if (text.length < 3) {
			this.session.toast("Say what the prototype should show.");
			return false;
		}
		const prefs: PrototypePrefs = {
			...(this.prefs.kind ? { kind: this.prefs.kind as PrototypePrefs["kind"] } : {}),
			...(this.prefs.directions ? { directions: this.prefs.directions as 1 | 2 | 3 } : {}),
			...(this.prefs.look ? { look: this.prefs.look as PrototypePrefs["look"] } : {}),
			...(this.prefs.also.length ? { also: this.prefs.also as NonNullable<PrototypePrefs["also"]> } : {}),
		};
		const made = await this.board.canvas.prototypes.request(text, this.contextBlockIds, {
			prefs,
			contextDocs: this.contextDocs,
			attachments: this.#attachmentPaths,
			boardId: this.board.host.boardId(),
			...(this.board.docId ? { docId: this.board.docId } : {}),
			onchat: (chatId, blockId) => this.chats.show({ kind: "block", id: blockId, chatId }),
		});
		if (!made) return false;
		this.chats.show({ kind: "block", id: made.id, chatId: null });
		this.#reset();
		return true;
	}
}
