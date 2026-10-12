import { api, unwrap } from "#lib/api.ts";

/**
 * A project's report (`.yard/report.md`, kept by the API), for the Report card of its page. The project says when
 * its report was last written (`reportAt`); the text is read when that changes.
 */
export class ProjectReport {
	/** The report as Markdown; null until it is read, and for a project without one. */
	text = $state<string | null>(null);
	/** The last read failed: the card says so instead of showing nothing. */
	failed = $state(false);
	/** The `reportAt` the text belongs to. */
	#at: string | null = null;
	#seq = 0;

	async load(containerId: string, reportAt: string | null): Promise<void> {
		const seq = ++this.#seq;
		if (reportAt === null) {
			this.text = null;
			this.failed = false;
			this.#at = null;
			return;
		}
		if (reportAt === this.#at && this.text !== null) return;
		try {
			const report = await unwrap(api.GET("/v1/containers/{id}/report", { params: { path: { id: containerId } } }));
			if (seq !== this.#seq) return;
			this.text = report.text;
			this.failed = false;
			this.#at = reportAt;
		} catch {
			// What was shown stays while a read fails.
			if (seq === this.#seq) this.failed = true;
		}
	}
}
