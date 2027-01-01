/**
 * The "All systems normal" line of the public site (the mega menu's foot and the footer), read from Yard's own public
 * status page: `GET /v1/status/{slug}/summary.json`, public and read only, sent without cookies so it is the same
 * signed in or out. The page's slug comes from `VITE_PUBLIC_STATUS_SLUG`. The pages are prerendered, so the line is
 * read in the browser once it runs. A build without the setting has no status page of its own to read (a self-hosted
 * Yard), so nothing is asked and the line is only a link to `/status/yard`; an answer other than 200 is the same.
 */
import type { ComponentState } from "@yard/shared/status";
import { API_URL } from "#lib/env.ts";

export type StatusTone = "ok" | "warning" | "danger" | "muted";

export interface StatusLine {
	/** What the line says: "All systems normal", "Partial outage", … */
	label: string;
	tone: StatusTone;
	/** Where the line links: the status page. */
	href: string;
}

const CONFIGURED_SLUG = (import.meta.env?.VITE_PUBLIC_STATUS_SLUG as string | undefined) || null;
export const STATUS_SLUG = CONFIGURED_SLUG ?? "yard";

/** The line for a page's overall state; "unknown" (and no answer at all) says only "Status". */
export function statusLine(state: ComponentState | null, slug = STATUS_SLUG): StatusLine {
	const href = `/status/${slug}`;
	switch (state) {
		case "operational":
			return { label: "All systems normal", tone: "ok", href };
		case "degraded":
			return { label: "Some systems degraded", tone: "warning", href };
		case "down":
			return { label: "Partial outage", tone: "danger", href };
		case "maintenance":
			return { label: "Maintenance under way", tone: "warning", href };
		default:
			return { label: "Status", tone: "muted", href };
	}
}

export class StatusStripState {
	state = $state<ComponentState | null>(null);
	readonly slug: string;
	/** Whether there is a page to read: a slug was given, or the build names one. */
	readonly readable: boolean;

	constructor(slug: string | null = CONFIGURED_SLUG) {
		this.slug = slug ?? STATUS_SLUG;
		this.readable = slug !== null;
	}

	/** The line to show; reactive through `state`. */
	get line(): StatusLine {
		return statusLine(this.state, this.slug);
	}

	/** Reads the summary once; the returned function drops an answer that comes after the page is gone. */
	load(get: typeof fetch = fetch): () => void {
		let gone = false;
		if (!this.readable) return () => {};
		void (async () => {
			try {
				const res = await get(`${API_URL}/v1/status/${encodeURIComponent(this.slug)}/summary.json`, { credentials: "omit" });
				if (!res.ok) return;
				const summary = (await res.json()) as { status?: ComponentState };
				if (!gone && summary.status) this.state = summary.status;
			} catch {
				// The line is extra: without an answer it stays a plain link.
			}
		})();
		return () => {
			gone = true;
		};
	}
}
