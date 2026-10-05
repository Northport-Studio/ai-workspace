/**
 * `/open-app?url=…`: a team app's address, opened through Yard. The API
 * issues a short-lived ticket for the app's host and the browser goes on to
 * it, which sets a cookie on that host only. The signed-in layout has already
 * sent a visitor without a session to sign in and back here.
 */
import { appsApi } from "./client.ts";

export class OpenAppState {
	error = $state<string | null>(null);

	constructor(readonly url: string) {}

	async open(): Promise<void> {
		if (!/^https?:\/\//.test(this.url)) {
			this.error = "This link has no app address.";
			return;
		}
		try {
			const { redirect } = await appsApi.ticket(this.url);
			location.href = redirect;
		} catch (err) {
			const e = err as { status?: number; message?: string };
			this.error = e.status === 404 || e.status === 403 ? "You do not have access to this app, or it does not exist." : e.status === 0 ? "Cannot reach Yard. Check your connection and try again." : (e.message ?? "The app could not be opened.");
		}
	}
}
