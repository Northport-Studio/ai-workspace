import type { PublicIncidentDetail, PublicStatusHistory, PublicStatusPage, StatusSubscriptionAnswer } from "@yard/shared/contract";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";

/**
 * The public status pages in the web app (docs/public/features/status-pages.md), read from the public JSON. The API
 * serves the same pages as HTML at `<api>/status/<slug>` for visitors without JavaScript; both use the shared view
 * model in `@yard/shared/status`, so they say the same thing.
 */

type Failure = { status: number; message: string };

function failure(err: unknown): Failure {
	if (err instanceof ApiRequestError) return { status: err.status, message: err.status === 404 ? "This status page does not exist or is not published." : err.message };
	return { status: 0, message: "The status page could not be loaded. Try again in a moment." };
}

/** One public answer, loaded by key (a slug, or a slug and an incident). A failed refresh keeps what was shown. */
class Loaded<T> {
	data = $state<T | null>(null);
	error = $state<Failure | null>(null);
	loading = $state(false);
	private key: string | null = null;

	constructor(private readonly fetcher: (...args: string[]) => Promise<T>) {}

	async load(...args: string[]): Promise<void> {
		const key = args.join("/");
		if (key !== this.key) {
			this.key = key;
			this.data = null;
			this.error = null;
		}
		this.loading = true;
		try {
			const data = await this.fetcher(...args);
			if (this.key !== key) return;
			this.data = data;
			this.error = null;
		} catch (err) {
			if (this.key !== key) return;
			if (!this.data) this.error = failure(err);
		} finally {
			if (this.key === key) this.loading = false;
		}
	}
}

export const statusPage = () => new Loaded<PublicStatusPage>((slug) => unwrap(api.GET("/v1/status/{slug}", { params: { path: { slug: slug! } } })));
export const statusHistory = () => new Loaded<PublicStatusHistory>((slug) => unwrap(api.GET("/v1/status/{slug}/history", { params: { path: { slug: slug! } } })));
export const statusIncident = () => new Loaded<PublicIncidentDetail>((slug, id) => unwrap(api.GET("/v1/status/{slug}/incidents/{id}", { params: { path: { slug: slug!, id: id! } } })));
export const confirmSubscription = () => new Loaded<StatusSubscriptionAnswer>((token) => unwrap(api.GET("/v1/status/confirm/{token}", { params: { path: { token: token! } } })));
export const unsubscribe = () => new Loaded<StatusSubscriptionAnswer>((token) => unwrap(api.GET("/v1/status/unsubscribe/{token}", { params: { path: { token: token! } } })));

/** The subscribe form: one address, a confirmation email first. */
export class SubscribeForm {
	email = $state("");
	busy = $state(false);
	done = $state<string | null>(null);
	error = $state<string | null>(null);

	async submit(slug: string): Promise<void> {
		const email = this.email.trim();
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
			this.error = "Enter an email address.";
			return;
		}
		this.busy = true;
		this.error = null;
		try {
			const answer = await unwrap(api.POST("/v1/status/{slug}/subscribe", { params: { path: { slug } }, body: { email } }));
			this.done = answer.message;
			this.email = "";
		} catch (err) {
			this.error = err instanceof ApiRequestError && err.status === 429 ? "Too many attempts from here. Try again later." : err instanceof Error ? err.message : "That did not work. Try again.";
		} finally {
			this.busy = false;
		}
	}
}
