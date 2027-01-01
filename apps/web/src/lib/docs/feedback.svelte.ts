/**
 * "Was this page useful?" under a docs page. Someone signed in sends the answer to the people who build Yard (the same
 * inbox as the app's Feedback button); someone signed out is asked to sign in, since the API takes feedback from
 * accounts only. One answer per page view: the answer resets when the page changes.
 */
import { api, unwrap } from "#lib/api.ts";

/** The context the docs layout shares with the article: who is reading (the Ask and feedback links) and the feedback. */
export const DOCS_CHROME = Symbol("docs-chrome");
export interface DocsChrome {
	readonly signedIn: boolean;
	readonly feedback: DocFeedback;
}

export type DocAnswer = "yes" | "no";
/** `sent`: it went through. `signin`: signed out, nothing was sent. `failed`: it could not be sent. */
export type DocAnswerStatus = "idle" | "sending" | "sent" | "signin" | "failed";

export class DocFeedback {
	answer = $state<DocAnswer | null>(null);
	status = $state<DocAnswerStatus>("idle");
	#page = "";

	/** A new page is shown: forget the last page's answer. */
	reset(page: string): void {
		if (page === this.#page) return;
		this.#page = page;
		this.answer = null;
		this.status = "idle";
	}

	async send(answer: DocAnswer, signedIn: boolean): Promise<void> {
		if (this.status === "sending") return;
		this.answer = answer;
		if (!signedIn) {
			this.status = "signin";
			return;
		}
		this.status = "sending";
		const path = this.#page;
		try {
			await unwrap(
				api.POST("/v1/feedback", {
					body: { kind: "other", title: `Docs: ${answer === "yes" ? "useful" : "not useful"}`.slice(0, 140), body: `Was this page useful? ${answer === "yes" ? "Yes" : "No"}: ${path}`, context: { path: path.slice(0, 300) } },
				}),
			);
			if (path === this.#page) this.status = "sent";
		} catch {
			if (path === this.#page) this.status = "failed";
		}
	}
}
