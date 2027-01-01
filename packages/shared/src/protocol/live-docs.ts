/**
 * Live docs and canvases on the runner (plan A25, A26, A30, A33, A48, A74). A doc's page and an extra canvas each have
 * a Yjs document of their own; the API's replica loads and feeds it with the ordinary `doc.load` / `doc.apply` /
 * `doc.adopt`, the ref naming it with `live`. These are the rest: export, an agent's editing mark, and the move of a
 * workspace's doc pages out of the workspace document.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

/** A doc id (`doc_…`), as `canvas/model.ts` has it. */
const DocId = z.string().regex(/^doc_[0-9a-z]{6,40}$/);

const OkResult = z.object({ ok: z.literal(true) });

/** In `RunnerCapabilities.features` when a runner has the live docs (the `live` ref and the methods below). */
export const LIVE_DOCS_FEATURE = "live-docs@1";

const WorkspaceId = z.string().min(1).max(64);

/** Which live document a `DocRef` names: a doc (its id) or a `.ycanvas` bundle (its path in the home). */
export const LiveDocRef = z.object({ kind: z.enum(["ydoc", "ycanvas"]), id: z.string().min(1).max(200) });
export type LiveDocRef = z.infer<typeof LiveDocRef>;

export const DOC_EXPORT_FORMATS = ["md", "pdf", "docx"] as const;
export const DocExportFormat = z.enum(DOC_EXPORT_FORMATS);
export type DocExportFormat = z.infer<typeof DocExportFormat>;

export const DocExport = z.object({
	/** The file name to save as: the doc's title and the extension. */
	name: z.string(),
	mime: z.string(),
	/** Base64. */
	data: z.string(),
});
export type DocExport = z.infer<typeof DocExport>;

export const DocMigrateYdocResult = z.object({
	/** Each doc and what was (or, in a dry run, would be) done: its page copied, or kept (it had its own document already). */
	docs: z.array(z.object({ id: DocId, title: z.string(), action: z.enum(["copy", "keep", "restore"]) })),
	/** `settings.docsVersion` before and after. */
	from: z.number().int(),
	to: z.number().int(),
	dryRun: z.boolean(),
});
export type DocMigrateYdocResult = z.infer<typeof DocMigrateYdocResult>;

export const liveDocMethods = {
	/** A doc as a file: Markdown as it is, PDF printed by Chromium in the box, Word built here. */
	"doc.export": defineMethod(z.object({ workspaceId: WorkspaceId, doc: DocId, format: DocExportFormat, sheet: z.string().max(64).nullable().optional() }), DocExport),
	/**
	 * An agent starts on (or keeps at) a section of a doc, or is done (`done`). Everyone in the doc sees the marker; a
	 * person typing in that section is asked first (A30).
	 */
	"doc.mark": defineMethod(
		z.object({ workspaceId: WorkspaceId, doc: DocId, sheet: z.string().max(64).nullable().optional(), key: z.string().min(1).max(80), agent: z.string().min(1).max(80), runId: z.string().max(80).optional(), section: z.string().max(80).nullable(), for: z.string().max(64).optional(), done: z.boolean().optional() }),
		OkResult,
	),
	/**
	 * The `docs-to-ydoc` move (A74): every doc's page is copied from the workspace document into its own, then the
	 * workspace says so (`docsVersion` 2). Run again it copies nothing; `dryRun` only says what it would do;
	 * `rollback` copies the pages back and goes to `docsVersion` 1 (the live documents are kept).
	 */
	"doc.migrateYdoc": defineMethod(z.object({ workspaceId: WorkspaceId, dryRun: z.boolean().optional(), rollback: z.boolean().optional() }), DocMigrateYdocResult),
};
