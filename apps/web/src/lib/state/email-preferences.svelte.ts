import type { components } from "@yard/shared/client";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { categoryLabel } from "#lib/format/email-preferences.ts";
export { EMAIL_GROUPS, categoryLabel } from "#lib/format/email-preferences.ts";

export type EmailPreferences = components["schemas"]["EmailPreferences"];
export type EmailCategory = components["schemas"]["EmailCategory"];

/** The signed-in person's email switches. Each change is saved at once. Created per page. */
export class EmailPreferencesState {
	prefs = $state<EmailPreferences | null>(null);
	error = $state<string | null>(null);
	/** The category being saved. */
	saving = $state<EmailCategory | null>(null);

	async load(): Promise<void> {
		this.error = null;
		try {
			this.prefs = await unwrap(api.GET("/v1/auth/email-preferences"));
		} catch (err) {
			this.error = errorText(err);
		}
	}

	/** Shows the change at once, and puts it back if the API refuses it. */
	async set(id: EmailCategory, on: boolean): Promise<boolean> {
		if (!this.prefs) return false;
		const before = this.prefs;
		this.prefs = { ...before, [id]: on };
		this.saving = id;
		this.error = null;
		try {
			this.prefs = await unwrap(api.PUT("/v1/auth/email-preferences", { body: { [id]: on } }));
			return true;
		} catch (err) {
			this.prefs = before;
			this.error = errorText(err);
			return false;
		} finally {
			this.saving = null;
		}
	}
}

/** The link in an email: turns one category off without signing in. Created per page. */
export class UnsubscribeState {
	status = $state<"working" | "done" | "invalid" | "failed">("working");
	category = $state<EmailCategory | null>(null);
	error = $state<string | null>(null);

	async run(params: { get(name: string): string | null }): Promise<void> {
		const u = params.get("u") ?? "";
		const c = params.get("c") ?? "";
		const t = params.get("t") ?? "";
		this.status = "working";
		if (!u || !t || !categoryLabel(c)) {
			this.status = "invalid";
			return;
		}
		try {
			this.category = (await unwrap(api.POST("/v1/email/unsubscribe", { params: { query: { u, c: c as EmailCategory, t } } }))).category;
			this.status = "done";
		} catch (err) {
			// A tampered or foreign link answers 400 and changes nothing.
			const invalid = err instanceof ApiRequestError && err.status === 400;
			this.status = invalid ? "invalid" : "failed";
			if (!invalid) this.error = errorText(err);
		}
	}
}
