/**
 * The reports of a workspace's projects as a report block shows them (on a doc and on a canvas): the report's title
 * and its body as HTML, with its pictures read from the project's directory and its file names opening in Files, as
 * the Report card of the project's page draws them. One read per project, read again when its `reportAt` changes.
 */
import { reportParts } from "@yard/shared";
import { fileHref } from "#lib/chat/file-links.svelte.ts";
import { renderMarkdown } from "#lib/chat/markdown.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { ProjectReport } from "./project-report.svelte.ts";

export interface ReportView {
	/** The project's title, then the report's own `# Title` once it is read. */
	title: string;
	/** The report's body as HTML; null until it is read. */
	html: string | null;
	state: "loading" | "read" | "error" | "none";
	/** When the agent last wrote it (ISO). */
	at: string | null;
	/** The project's page, at its report. */
	href: string;
}

/** A plain path inside the project's directory: nothing absolute, nothing that climbs out. */
export const insideProject = (path: string) => !!path && !/^[a-z][a-z0-9+.-]*:/i.test(path) && !path.startsWith("/") && !path.startsWith("~") && !path.split("/").includes("..");

/** Where a report's picture loads from: the project's directory, or the workspace's archive once it is closed. */
export function reportSrc(fileUrl: (path: string, container?: string) => string, container: Pick<ContainerDto, "slug" | "closedAt">): (text: string) => string | null {
	return (text) => {
		const path = text.replace(/^(\.\/)+/, "");
		if (!insideProject(path)) return null;
		return container.closedAt ? fileUrl(`.archived/${container.slug}/${path}`) : fileUrl(path, container.slug);
	};
}

export class ReportReader {
	// Plain maps: what a block shows follows the reports' own state, not these.
	readonly #reports = new Map<string, ProjectReport>();
	readonly #asked = new Map<string, string>();

	constructor(
		private readonly containers: () => ContainerDto[],
		private readonly fileUrl: (path: string, container?: string) => string,
		/** The workspace's address: `/<org>/w/<workspace>`. */
		private readonly base: () => string,
	) {}

	view(containerId: string, fallbackTitle: string): ReportView {
		const container = this.containers().find((c) => c.id === containerId);
		const base = this.base();
		const href = container ? `${base}/c/${container.slug}#report` : base;
		if (!container?.reportAt) return { title: container?.title ?? fallbackTitle, html: null, state: container ? "none" : "loading", at: null, href };
		const report = this.#report(container.id, container.reportAt);
		if (!report.text) return { title: container.title, html: null, state: report.failed ? "error" : "loading", at: container.reportAt, href };
		const parts = reportParts(report.text);
		const slug = container.slug;
		// A file it names opens in Files; a closed project has none left to open.
		const hrefOf = container.closedAt ? undefined : (text: string) => (insideProject(text) && /\.[a-z0-9]+$/i.test(text) ? fileHref(base, slug, { root: "", path: text.replace(/^(\.\/)+/, "") }) : null);
		const html = renderMarkdown(parts.body, { fileHref: hrefOf, workspaceUrl: reportSrc(this.fileUrl, container) });
		return { title: parts.title ?? container.title, html, state: "read", at: container.reportAt, href };
	}

	#report(id: string, at: string): ProjectReport {
		let report = this.#reports.get(id);
		if (!report) {
			report = new ProjectReport();
			this.#reports.set(id, report);
		}
		if (this.#asked.get(id) !== at) {
			this.#asked.set(id, at);
			// Read once the block is drawn, not in the middle of it.
			const current = report;
			queueMicrotask(() => void current.load(id, at));
		}
		return report;
	}
}
