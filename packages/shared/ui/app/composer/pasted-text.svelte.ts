/**
 * Long pasted text as a file: the one paste rule of the composers that attach files (`Composer`, `CommentField`). A
 * paste of plain text the rule converts is turned into a `.txt` file for the host to attach, and a notice says so,
 * with "Insert as text" while the text would still fit in the field.
 */
import { lengthAfterPaste, pasteAsFile, pastedTextName, type PasteTextRule } from "../../../src/paste-as-file.ts";

export type { PasteTextRule };

/** What a converted paste left to undo: the text, the file's name and where it would have gone. */
export interface PastedNotice {
	chars: number;
	text: string;
	name: string;
	selection: { start: number; end: number };
	/** "Insert as text" is offered: the text fits in the field's limit. */
	canInsert: boolean;
}

/** How long the notice stays when nothing is typed. */
const NOTICE_MS = 8000;

export class PastedText {
	notice = $state<PastedNotice | null>(null);
	#timer: ReturnType<typeof setTimeout> | null = null;

	/**
	 * The file a paste becomes, or null when it pastes as text (no rule, files on the clipboard, a short paste). The
	 * caller prevents the default paste and attaches the file.
	 */
	take(event: ClipboardEvent, field: HTMLTextAreaElement | undefined, value: string, rule: PasteTextRule | null | undefined): File | null {
		if (!rule || !event.clipboardData || event.clipboardData.files.length > 0) return null;
		const text = event.clipboardData.getData("text/plain");
		const selection = { start: field?.selectionStart ?? value.length, end: field?.selectionEnd ?? value.length };
		if (pasteAsFile({ pasted: text, value, selection, ...rule }) !== "file") return null;
		const name = pastedTextName(new Date());
		const canInsert = rule.limit === null || lengthAfterPaste({ pasted: text, value, selection }) <= rule.limit;
		this.#show({ chars: text.length, text, name, selection, canInsert });
		return new File([text], name, { type: "text/plain" });
	}

	/** The field's value with the text put back where it was pasted; the notice goes. */
	inserted(value: string): { value: string; caret: number } | null {
		const notice = this.notice;
		if (!notice) return null;
		this.dismiss();
		const start = Math.min(notice.selection.start, value.length);
		const end = Math.max(start, Math.min(notice.selection.end, value.length));
		return { value: value.slice(0, start) + notice.text + value.slice(end), caret: start + notice.text.length };
	}

	dismiss(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.notice = null;
	}

	#show(notice: PastedNotice): void {
		this.dismiss();
		this.notice = notice;
		this.#timer = setTimeout(() => this.dismiss(), NOTICE_MS);
	}
}

/** The attachment a converted paste became, by its name: the newest of that name. */
export function pastedAttachment<T extends { id: string; name: string }>(items: readonly T[], name: string): T | undefined {
	// A plain loop rather than findLast: the desktop app compiles against ES2022, which lacks it.
	for (let index = items.length - 1; index >= 0; index--) {
		const item = items[index];
		if (item?.name === name) return item;
	}
	return undefined;
}
