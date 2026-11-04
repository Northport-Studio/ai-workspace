import type { components } from "@yard/shared/client";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type InvitePreview = components["schemas"]["InvitePreview"];

/** One invite link: the public preview and the accept action. Created per page. */
export class InviteState {
	status = $state<"loading" | "ready" | "invalid" | "failed">("loading");
	preview = $state<InvitePreview | null>(null);
	error = $state<string | null>(null);
	/** The organization only takes addresses at some domains, and the signed-in one is not among them (`error` names them). */
	domainRefused = $state(false);
	busy = $state(false);

	async load(token: string): Promise<void> {
		this.status = "loading";
		this.error = null;
		try {
			this.preview = await unwrap(api.GET("/v1/invites/{token}", { params: { path: { token } } }));
			this.status = "ready";
		} catch (err) {
			this.preview = null;
			// Unknown, expired, revoked and used-up invites all answer 404; a malformed token fails validation.
			const gone = err instanceof ApiRequestError && (err.status === 404 || err.status === 400);
			this.status = gone ? "invalid" : "failed";
			if (!gone) this.error = errorText(err);
		}
	}

	/** Joins the organization. Returns its slug, or null with the API's reason in `error`. */
	async accept(token: string): Promise<string | null> {
		this.busy = true;
		this.error = null;
		this.domainRefused = false;
		try {
			const accepted = await unwrap(api.POST("/v1/invites/{token}/accept", { params: { path: { token } } }));
			return accepted.org.slug;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 404) this.status = "invalid";
			else {
				this.domainRefused = err instanceof ApiRequestError && err.code === "domain_not_allowed";
				this.error = errorText(err);
			}
			return null;
		} finally {
			this.busy = false;
		}
	}
}
