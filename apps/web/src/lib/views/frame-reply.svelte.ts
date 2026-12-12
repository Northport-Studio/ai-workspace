/**
 * The app's reply box drawn over a frame's element (`yard.reply`, frame SDK 6): a project's agent is answered with the
 * composer's tools (`@` things, files, a screenshot, `/`), the same field as a comment's. What is sent goes to the
 * project's chat, this person's, with what it attaches as context, as a chat's own composer sends it.
 */
import type { CommentAttachment } from "@yard/shared/canvas";
import type { FlatRef } from "@yard/shared/entity";
import type { FrameDocAt, WorkRef } from "@yard/shared/ui";
import type { ComposerCommand } from "@yard/shared/ui/app/composer-assist.ts";
import type { FrameReply } from "@yard/shared/view";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { CommentAttachments } from "#lib/comments/comment-attachments.svelte.ts";
import { contextFields, sendContext } from "#lib/chat/send-context.ts";
import { canCaptureScreen, captureScreen } from "#lib/chat/screen-capture.ts";

/** What a reply attaches, as a chat message gives it: files by their path, docs and blocks as things. */
export function replyContext(attached: readonly CommentAttachment[]): ReturnType<typeof contextFields> {
	const refs = attached.map((a): FlatRef => (a.kind === "file" ? { kind: "file", id: a.path, path: a.path, label: a.name } : a.kind === "doc" ? { kind: "doc", id: a.id, label: a.name } : { kind: "block", id: a.id, sheetId: a.sheetId, ...(a.blockType ? { blockType: a.blockType } : {}), label: a.name }));
	return contextFields(sendContext(refs));
}

/** The text sent: what was written, or a line saying the attachments are the message. */
export const replyText = (text: string, attached: number): string => text.trim() || (attached ? `See the ${attached === 1 ? "attachment" : "attachments"}.` : "");

/** What the box says it sends to: the agent named, else the project's. */
export const replyPlaceholder = (opts: FrameReply): string => opts.placeholder || (opts.to ? `Reply to ${opts.to}… (@ to add, / for commands)` : "Reply to the agent… (@ to add, / for commands)");

export class FrameReplyShown {
	at = $state.raw<FrameDocAt | null>(null);
	text = $state("");
	busy = $state(false);
	readonly files: CommentAttachments;

	constructor(
		readonly workspaceId: string,
		readonly project: string,
		readonly opts: FrameReply,
		readonly onheight: (height: number) => void,
		private readonly toast: (text: string) => void,
		/** The box this one is drawn again in place of: what was written and attached carries over. */
		before?: FrameReplyShown,
	) {
		this.files = before?.files ?? new CommentAttachments({ workspaceId: () => workspaceId, toast });
		this.text = before?.text ?? "";
	}

	get canSend(): boolean {
		return !this.busy && (!!this.text.trim() || this.files.items.length > 0);
	}

	/** "A screenshot" and `/screenshot`, where the screen can be captured. */
	get onscreenshot(): (() => void) | undefined {
		return canCaptureScreen()
			? () =>
					void captureScreen()
						.catch(() => null)
						.then((shot) => (shot ? this.files.addFiles([shot]) : this.toast("No screenshot: the screen was not shared.")))
			: undefined;
	}

	get commands(): ComposerCommand[] {
		const shot = this.onscreenshot;
		return shot ? [{ name: "screenshot", summary: "Attach a picture of a screen, window or tab", run: shot }] : [];
	}

	attach(refs: WorkRef[]): void {
		this.files.addRefs(refs);
	}

	/** Sends the reply to the project's chat; false when it was not sent (nothing written, uploads not in, refused). */
	async send(): Promise<boolean> {
		if (!this.canSend) return false;
		const attached = this.files.ready();
		if (!attached) {
			this.toast("Wait for the files to finish uploading, or remove the ones that failed.");
			return false;
		}
		this.busy = true;
		try {
			const chat = await unwrap(api.GET("/v1/workspaces/{ws}/chat", { params: { path: { ws: this.workspaceId }, query: { container: this.project } } }));
			const context = replyContext(attached);
			await unwrap(api.POST("/v1/chats/{id}/messages", { params: { path: { id: chat.id } }, body: { text: replyText(this.text, attached.length), ...context, sheetId: null, attachments: [] } }));
			this.text = "";
			this.files.clear();
			this.toast(this.opts.to ? `Sent to ${this.opts.to}.` : "Sent to the agent.");
			return true;
		} catch (err) {
			this.toast(errorText(err));
			return false;
		} finally {
			this.busy = false;
		}
	}
}
