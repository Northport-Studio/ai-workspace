/**
 * A composer's draft per object (step F51): the text and the attachments that are settled (uploaded files, files
 * picked from Files, linked objects) are kept under the object's key, so leaving an item and coming back finds the
 * message as it was. Uploads still in flight are not kept. The storage is given (localStorage in the app, a map in
 * tests).
 */
import type { ComposerAttachment } from "./types.ts";

export interface DraftStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface Draft {
	text: string;
	attachments: ComposerAttachment[];
}

const PREFIX = "yard.draft.";
/** Drafts older than this are dropped when read. */
const MAX_AGE = 30 * 24 * 3600 * 1000;

const settled = (a: ComposerAttachment) => a.kind !== "upload" || (!!a.path && !a.error);

export class DraftStore {
	constructor(
		private readonly storage: DraftStorage | null,
		private readonly now: () => number = Date.now,
	) {}

	load(key: string): Draft | null {
		if (!this.storage || !key) return null;
		try {
			const raw = this.storage.getItem(PREFIX + key);
			if (!raw) return null;
			const parsed = JSON.parse(raw) as Partial<Draft> & { at?: number };
			if (typeof parsed.at === "number" && this.now() - parsed.at > MAX_AGE) {
				this.storage.removeItem(PREFIX + key);
				return null;
			}
			const text = typeof parsed.text === "string" ? parsed.text : "";
			const attachments = Array.isArray(parsed.attachments) ? parsed.attachments.filter((a) => a && typeof a === "object" && typeof a.id === "string") : [];
			return text || attachments.length ? { text, attachments } : null;
		} catch {
			return null;
		}
	}

	/** Keeps the draft; an empty one is removed. */
	save(key: string, draft: Draft): void {
		if (!this.storage || !key) return;
		const attachments = draft.attachments.filter(settled).map((a) => (a.kind === "upload" ? { ...a, preview: null, progress: 1 } : a));
		try {
			if (!draft.text.trim() && !attachments.length) this.storage.removeItem(PREFIX + key);
			else this.storage.setItem(PREFIX + key, JSON.stringify({ text: draft.text, attachments, at: this.now() }));
		} catch {
			// A full or blocked storage loses the draft, not the message.
		}
	}

	clear(key: string): void {
		try {
			this.storage?.removeItem(PREFIX + key);
		} catch {
			// as above
		}
	}
}
