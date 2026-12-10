import type { FeedbackKind } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Where the feedback is about: filled in by the header that opened the dialog. */
export interface FeedbackWhere {
	orgId?: string;
	workspaceId?: string;
	containerId?: string;
}

/**
 * The Feedback button's dialog, one for the whole app: the draft survives
 * closing it by accident. What page it was sent from goes along (without the
 * query string), with the app version and the window size.
 */
export class FeedbackState {
	open = $state(false);
	kind = $state<FeedbackKind>("other");
	title = $state("");
	body = $state("");
	sending = $state(false);
	error = $state<string | null>(null);
	where = $state.raw<FeedbackWhere>({});

	get page(): string {
		return typeof location === "undefined" ? "" : location.pathname;
	}

	show(where: FeedbackWhere = {}): void {
		this.where = where;
		this.error = null;
		// An empty draft starts over as general feedback; one with something typed in it keeps the kind it was given.
		if (!this.title.trim() && !this.body.trim()) this.kind = "other";
		this.open = true;
	}

	change(value: { kind?: FeedbackKind; title?: string; body?: string }): void {
		if (value.kind) this.kind = value.kind;
		if (value.title !== undefined) this.title = value.title;
		if (value.body !== undefined) this.body = value.body;
	}

	async send(): Promise<void> {
		// The title is optional; the details stand in for it. Both empty is nothing to send.
		if (this.sending || (!this.title.trim() && !this.body.trim())) return;
		this.sending = true;
		this.error = null;
		try {
			await unwrap(
				api.POST("/v1/feedback", {
					body: {
						kind: this.kind,
						title: this.title.trim().slice(0, 140),
						body: this.body.trim().slice(0, 5000),
						context: {
							path: this.page.slice(0, 300),
							...this.where,
							appVersion: (import.meta.env.VITE_APP_VERSION ?? "dev").slice(0, 40),
							viewport: { w: Math.round(window.innerWidth), h: Math.round(window.innerHeight) },
						},
					},
				}),
			);
			this.open = false;
			this.kind = "other";
			this.title = "";
			this.body = "";
			toasts.show("Feedback sent. Thanks.");
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.sending = false;
		}
	}
}

export const feedback = new FeedbackState();
