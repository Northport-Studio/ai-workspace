/**
 * The composer's system (step F51): the text, the caret's trigger (`@`, `#`, `/`) and its suggestions, the
 * attachments from the four sources (Upload, From Files, Link object, Paste), and a draft per object. Made by a page
 * (the item's conversation, Chat, the Ask panel) and handed to `Composer.svelte` with `composerProps`. Uploads go
 * through the given `upload` (`#lib/uploads.ts`'s `uploadFile` in the app); the storage of drafts is given too.
 */
import { DraftStore, type DraftStorage } from "./drafts.ts";
import { linkTitle, readPaste, type PasteData } from "./paste.ts";
import { complete, triggerAt, type Trigger, type TriggerChar } from "./triggers.ts";
import type { ComposerAttachment, ComposerMessage, ComposerObject, ComposerSuggestion } from "./types.ts";

export interface ComposerDeps {
	/** Puts a file into the workspace; `onProgress` 0–1. */
	upload?(file: File, onProgress: (fraction: number) => void): Promise<{ path: string; size: number }>;
	/** The `@` / `#` / `/` suggestions for what is typed. */
	suggest?(char: TriggerChar, query: string): Promise<ComposerSuggestion[]> | ComposerSuggestion[];
	/** Drafts per object; none keeps no draft. */
	storage?: DraftStorage | null;
	/** An image's preview while it shows (`URL.createObjectURL` in the browser). */
	preview?(file: File): string | null;
	now?(): number;
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;
const message = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

export class ComposerState {
	value = $state("");
	attachments = $state.raw<ComposerAttachment[]>([]);
	trigger = $state.raw<Trigger | null>(null);
	suggestions = $state.raw<ComposerSuggestion[]>([]);
	/** The caret after a pick, for the field to put it back. */
	caret = $state<number | null>(null);
	sending = $state(false);
	error = $state<string | null>(null);

	#key = "";
	#drafts: DraftStore;
	#asked = 0;

	constructor(private readonly deps: ComposerDeps = {}) {
		this.#drafts = new DraftStore(deps.storage ?? null, deps.now);
	}

	get key(): string {
		return this.#key;
	}

	/** Uploads still in flight: Send waits. */
	get uploading(): boolean {
		return this.attachments.some((a) => a.kind === "upload" && !a.path && !a.error);
	}

	get empty(): boolean {
		return !this.value.trim() && !this.attachments.some((a) => a.kind !== "upload" || !!a.path);
	}

	get canSend(): boolean {
		return !this.empty && !this.uploading && !this.sending;
	}

	/** The object the draft belongs to: the draft of the one left is kept, this one's is restored. */
	setKey(key: string): void {
		if (key === this.#key) return;
		if (this.#key) this.saveDraft();
		this.#key = key;
		const draft = this.#drafts.load(key);
		this.value = draft?.text ?? "";
		this.attachments = draft?.attachments ?? [];
		this.trigger = null;
		this.suggestions = [];
	}

	saveDraft(): void {
		if (this.#key) this.#drafts.save(this.#key, { text: this.value, attachments: this.attachments });
	}

	/** The field's text and caret changed. */
	input(value: string, caret: number | null = value.length): void {
		this.value = value;
		this.caret = null;
		this.saveDraft();
		const trigger = caret == null ? null : triggerAt(value, caret);
		this.trigger = trigger;
		void this.#suggest(trigger);
	}

	async #suggest(trigger: Trigger | null): Promise<void> {
		const ask = ++this.#asked;
		if (!trigger || !this.deps.suggest) {
			this.suggestions = [];
			return;
		}
		try {
			const rows = await this.deps.suggest(trigger.char, trigger.query);
			if (ask === this.#asked) this.suggestions = rows.slice(0, 8);
		} catch {
			if (ask === this.#asked) this.suggestions = [];
		}
	}

	/** A suggestion was picked: its token replaces the trigger; a `#` object is linked too. */
	pick(s: ComposerSuggestion): void {
		const trigger = this.trigger;
		if (!trigger) return;
		const next = complete(this.value, trigger, s.token);
		this.value = next.value;
		this.caret = next.caret;
		this.trigger = null;
		this.suggestions = [];
		if (s.link) this.link(s.link);
		this.saveDraft();
	}

	dismiss(): void {
		this.trigger = null;
		this.suggestions = [];
	}

	/** Upload: files from the picker, a drop or a paste. */
	addFiles(files: File[]): void {
		for (const file of files) void this.#upload(file);
	}

	async #upload(file: File): Promise<void> {
		const id = nextId("up");
		const preview = file.type.startsWith("image/") ? (this.deps.preview?.(file) ?? null) : null;
		this.attachments = [...this.attachments, { id, kind: "upload", name: file.name || "file", size: file.size, mime: file.type, path: null, progress: 0, error: this.deps.upload ? null : "Uploads are not open here.", preview }];
		if (!this.deps.upload) return;
		const patch = (p: Partial<Extract<ComposerAttachment, { kind: "upload" }>>) => {
			this.attachments = this.attachments.map((a) => (a.id === id && a.kind === "upload" ? { ...a, ...p } : a));
		};
		try {
			const done = await this.deps.upload(file, (progress) => patch({ progress }));
			patch({ path: done.path, size: done.size, progress: 1 });
			this.saveDraft();
		} catch (err) {
			patch({ error: message(err) });
		}
	}

	/** From Files: a file already in the workspace. */
	addPath(path: string, name = path.split("/").pop() || path): void {
		if (this.attachments.some((a) => a.kind === "file" && a.path === path)) return;
		this.attachments = [...this.attachments, { id: nextId("f"), kind: "file", name, path }];
		this.saveDraft();
	}

	/** Link object (the palette, `#`), or a pasted link. */
	link(obj: ComposerObject | { type: "link"; ref: string; title: string; href?: string | null }): void {
		if (this.attachments.some((a) => a.kind === "link" && a.ref === obj.ref)) return;
		this.attachments = [...this.attachments, { id: nextId("l"), kind: "link", type: obj.type, ref: obj.ref, title: obj.title, href: obj.href ?? null }];
		this.saveDraft();
	}

	remove(id: string): void {
		this.attachments = this.attachments.filter((a) => a.id !== id);
		this.saveDraft();
	}

	/** Paste: files are uploaded, a paste of links becomes link chips. True when the paste was taken over. */
	paste(data: PasteData): boolean {
		const read = readPaste(data);
		if (read.uploads.length) this.addFiles(read.uploads);
		for (const href of read.links) this.link({ type: "link", ref: href, title: linkTitle(href), href });
		return read.text === null;
	}

	/** What Send carries. */
	message(): ComposerMessage {
		const files: string[] = [];
		const links: ComposerMessage["links"] = [];
		for (const a of this.attachments) {
			if (a.kind === "upload" && a.path) files.push(a.path);
			else if (a.kind === "file") files.push(a.path);
			else if (a.kind === "link") links.push({ type: a.type, ref: a.ref, title: a.title, href: a.href ?? null });
		}
		return { text: this.value.trim(), files, links };
	}

	/** Sends with `send`; the composer and the draft are cleared once it went. False when it did not. */
	async submit(send: (msg: ComposerMessage) => Promise<unknown> | unknown): Promise<boolean> {
		if (!this.canSend) return false;
		const msg = this.message();
		this.sending = true;
		this.error = null;
		try {
			await send(msg);
			this.clear();
			return true;
		} catch (err) {
			this.error = message(err);
			return false;
		} finally {
			this.sending = false;
		}
	}

	clear(): void {
		this.value = "";
		this.attachments = [];
		this.trigger = null;
		this.suggestions = [];
		this.#drafts.clear(this.#key);
	}
}

/** The props `Composer.svelte` takes from a `ComposerState`; the page adds placeholder, model and slots. */
export function composerProps(c: ComposerState) {
	return {
		value: c.value,
		attachments: c.attachments,
		suggestions: c.suggestions,
		trigger: c.trigger,
		caret: c.caret,
		busy: c.sending,
		ready: c.canSend,
		error: c.error,
		oninput: (value: string, caret: number | null) => c.input(value, caret),
		onfiles: (files: File[]) => c.addFiles(files),
		onpaste: (data: PasteData) => c.paste(data),
		onremove: (id: string) => c.remove(id),
		onpick: (s: ComposerSuggestion) => c.pick(s),
		ondismiss: () => c.dismiss(),
	};
}
