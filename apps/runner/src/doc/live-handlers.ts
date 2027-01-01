/**
 * `doc.export`, `doc.mark` and `doc.migrateYdoc` (plan A30, A33, A74; `live-docs@1`). The live documents themselves
 * are loaded and fed through the ordinary `doc.load` / `doc.apply` / `doc.adopt` (`DocStore` hands refs with `live` to
 * `LiveDocStore`).
 */
import { embedTitles, getDoc, labelEmbeds, pageFragment } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { type DocExport, type DocExportFormat, type DocRef, LIVE_DOCS_FEATURE } from "@yard/shared/protocol";
import { runInBox } from "../box/driver.ts";
import { markdownToDocx } from "../export/docx.ts";
import { docMarkdown, exportName } from "../export/markdown.ts";
import { markdownToPdf } from "../export/pdf.ts";
import { RpcError } from "../rpc.ts";
import type { Runner } from "../runner.ts";

/** What `capabilities.features` says this runner has (the API checks before it calls). */
export const LIVE_DOC_FEATURES = [LIVE_DOCS_FEATURE] as const;

const MIME: Record<DocExportFormat, string> = {
	md: "text/markdown; charset=utf-8",
	pdf: "application/pdf",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** A tool the box does not have: the shell's "not found" (127), or its words. */
const missingTool = (code: number, stderr: string) => code === 127 || /not found|no such file/i.test(stderr.slice(0, 500));

export function registerLiveDocHandlers(this: Runner): void {
	const r = this.registry;

	/** The doc's title and exported Markdown: from its live document once the workspace moved, else from its page there. */
	const source = async (workspaceId: string, doc: string, sheet: string | null): Promise<{ title: string; markdown: string }> => {
		const home = await this.docs.open({ workspaceId, container: null, sheet });
		const meta = getDoc(home.doc, doc);
		if (!meta) throw new RpcError("not_found", "doc does not exist");
		const live: DocRef = { workspaceId, container: null, sheet, live: { kind: "ydoc", id: doc } };
		const page = (await this.docs.live.page(live)) ?? pageFragment(home.doc, doc);
		return { title: meta.title, markdown: docMarkdown(meta.title, labelEmbeds(fragmentToMarkdown(page), embedTitles(home.doc))) };
	};

	r.method("doc.export", async (p): Promise<DocExport> => {
		const { title, markdown } = await source(p.workspaceId, p.doc, p.sheet ?? null);
		const name = exportName(title, p.format);
		if (p.format === "md") return { name, mime: MIME.md, data: Buffer.from(markdown).toString("base64") };
		if (p.format === "docx") return { name, mime: MIME.docx, data: Buffer.from(markdownToDocx(markdown, title)).toString("base64") };
		// PDF: Chromium prints it in the workspace's box, held for the length of the call.
		const account = this.account(p.workspaceId);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const release = this.boxes.hold(spec.id, { kind: "background", workspaceId: p.workspaceId, container: null });
		const boxHome = this.driver.boxPath(spec, account.home);
		try {
			const pdf = await markdownToPdf(account.home, this.owner(account), markdown, title, {
				run: async (argv) => {
					const res = await runInBox(this.driver, spec, argv, { cwd: boxHome, timeoutMs: 90_000, maxBytes: 1024 * 1024 });
					return missingTool(res.code, res.stderr) ? null : res.code;
				},
				boxPath: (rel) => `${boxHome}/${rel}`,
			});
			return { name, mime: MIME.pdf, data: pdf.toString("base64") };
		} finally {
			release();
		}
	});

	r.method("doc.mark", async (p) => {
		const ref: DocRef = { workspaceId: p.workspaceId, container: null, sheet: p.sheet ?? null, live: { kind: "ydoc", id: p.doc } };
		await this.docs.live.mark(ref, p.key, { agent: p.agent, runId: p.runId, section: p.section, for: p.for }, !!p.done);
		return { ok: true as const };
	});

	r.method("doc.migrateYdoc", (p) => this.docs.live.migrate(p.workspaceId, { dryRun: p.dryRun, rollback: p.rollback }));
}
