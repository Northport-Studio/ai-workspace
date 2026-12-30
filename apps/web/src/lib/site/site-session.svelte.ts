/**
 * What a public page reads once it runs in the browser (they are prerendered): whether someone is signed in (only when
 * this browser has signed in before, so a first visit sends no request), and the status line. A page makes one and
 * hands its values to SitePage.
 */
import { auth } from "#lib/state/auth.svelte.ts";
import { StatusStripState } from "./status-strip.svelte.ts";

export class SiteSession {
	signedIn = $state(false);
	readonly status = new StatusStripState();

	/** Call from onMount; the returned function drops answers that come after the page is gone. */
	start(): () => void {
		let gone = false;
		const stop = this.status.load();
		void auth.ensureIfSeen().then(() => {
			if (!gone) this.signedIn = auth.status === "authed";
		});
		return () => {
			gone = true;
			stop();
		};
	}
}
