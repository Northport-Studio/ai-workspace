/**
 * Yard for desktop's downloads on a public page (the docs), the system behind `DesktopDownloadsLive.svelte`. The page
 * is prerendered, so the links are read in the browser once it runs. No account needed: `GET /v1/runner/releases` and
 * the installers are public, and the request goes without cookies, so it is the same signed in or out.
 * `GET /v1/desktop/latest` says which version the links serve and when it was released; without it (a Yard whose
 * installers live elsewhere, DESKTOP_DOWNLOAD_URL) the buttons show alone.
 */
import { API_URL } from "#lib/env.ts";
import type { RunnerReleases } from "#lib/state/runners.svelte.ts";
import { type DesktopRelease, desktopDownloads } from "./register-steps.ts";

export type DesktopDownloadsPhase = "loading" | "ready" | "none";

export class DesktopDownloadsLiveState {
	phase = $state<DesktopDownloadsPhase>("loading");
	downloads = $state.raw<ReturnType<typeof desktopDownloads>>(null);
	/** The version the links serve now; null until read, or when this Yard does not say. */
	release = $state.raw<DesktopRelease | null>(null);

	/** Reads the releases once; the returned function drops an answer that comes after the page is gone. */
	load(userAgent: string, get: typeof fetch = fetch): () => void {
		let gone = false;
		void (async () => {
			try {
				const res = await get(`${API_URL}/v1/desktop/latest`, { credentials: "omit" });
				const release = res.ok ? ((await res.json()) as DesktopRelease) : null;
				if (!gone && release?.version) this.release = release;
			} catch {
				// The version is extra: the buttons do without it.
			}
		})();
		void (async () => {
			try {
				const res = await get(`${API_URL}/v1/runner/releases`, { credentials: "omit" });
				if (!res.ok) throw new Error(String(res.status));
				const releases = (await res.json()) as RunnerReleases;
				if (gone) return;
				this.downloads = desktopDownloads(releases.desktop, userAgent);
				this.phase = this.downloads ? "ready" : "none";
			} catch {
				if (!gone) this.phase = "none";
			}
		})();
		return () => (gone = true);
	}
}
