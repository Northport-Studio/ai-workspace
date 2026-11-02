import type { components } from "@yard/shared/client";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type EmailPreferences = components["schemas"]["EmailPreferences"];
export type EmailCategory = components["schemas"]["EmailCategory"];

/** The optional emails, grouped as Account → Email shows them. Codes and invites are always sent. */
export const EMAIL_GROUPS: { title: string; description: string; categories: { id: EmailCategory; label: string; description: string }[] }[] = [
	{
		title: "Security",
		description: "Changes to things that protect your account and your runners.",
		categories: [{ id: "security", label: "Security notices", description: "A runner you manage connects from another machine." }],
	},
	{
		title: "Monitors",
		description: "Outages in workspaces you can see. On unless you turn it off, so an outage reaches you.",
		categories: [{ id: "monitors", label: "Monitor alerts", description: "A flow keeps failing, a cron job is late, failed or stuck, a runner goes offline, and when they recover." }],
	},
	{
		title: "Activity",
		description: "What happens in your workspaces while you are away. Off until you turn it on; each event sends one email.",
		categories: [
			{ id: "comments", label: "Mentions and replies", description: "Someone @-mentions you, or replies in a thread you commented in." },
			{ id: "agent_input", label: "Agent needs my input", description: "An agent you started stops to ask you questions." },
			{ id: "agent_result", label: "Agent finished or failed", description: "An agent you started finishes the spec, or stops with an error." },
			{ id: "conflicts", label: "File conflicts", description: "Two changes to a file you worked on could not be merged." },
		],
	},
];

export const categoryLabel = (id: string): string | null => EMAIL_GROUPS.flatMap((g) => g.categories).find((c) => c.id === id)?.label ?? null;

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
