/**
 * A new doc in a project: an entry in the project's own document of docs, with its first page. The project's computer
 * writes its file from that. Used by what makes a doc without a browser: `yard doc create` and the research library.
 */
import { addDoc, docIds, pageFragment } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { eq } from "drizzle-orm";
import { workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/** How a document's docs are kept: layout v1 files, or v2 bundles with the ones already named (a rename keeps the folder). */
export interface DocLayout {
	layout: 1 | 2;
	bundles: ReadonlyMap<string, string>;
}
export const DOC_LAYOUT_V1: DocLayout = { layout: 1, bundles: new Map() };

async function readDocIndex(deps: Pick<AppDeps, "links">, at: { workspaceId: string; runnerId: string }): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	try {
		const { content } = await deps.links.call(at.runnerId, "fs.read", { root: { workspaceId: at.workspaceId, scope: "workspace" }, path: ".yard/docs.json" });
		for (const e of JSON.parse(content) as { id?: unknown; file?: unknown }[]) if (typeof e?.id === "string" && typeof e.file === "string") out.set(e.id, e.file);
	} catch {
		// No docs yet, half written, or the computer is away: the caller falls back.
	}
	return out;
}

/**
 * The layout of the docs of a workspace's own document, for `docFilePaths`: read once per request or turn. A sheet's
 * and a project's documents stay on v1 (`DOC_LAYOUT_V1`). The project's own index decides: a project made on v2 is
 * still 1 in `layout_version` (only a move sets it), which is used when the index lists no doc.
 */
export async function docLayoutOf(deps: Pick<AppDeps, "db" | "links">, at: { workspaceId: string; runnerId: string }): Promise<DocLayout> {
	const index = await readDocIndex(deps, at);
	const bundles = new Map([...index].flatMap(([id, file]): [string, string][] => (/^\.yard\/docs\/[^/]+\.ydoc\/index\.md$/.test(file) ? [[id, file.slice(0, -"/index.md".length)]] : [])));
	if (bundles.size) return { layout: 2, bundles };
	if (index.size) return DOC_LAYOUT_V1;
	const [ws] = await deps.db.select({ layout: workspace.layoutVersion }).from(workspace).where(eq(workspace.id, at.workspaceId));
	return { layout: ws?.layout === 2 ? 2 : 1, bundles };
}

/** A doc an agent made says so in its `byId`: no person has this id. */
export const AGENT_AUTHOR = "agent:";

const FILE_WAIT_MS = 6_000;
const FILE_POLL_MS = 300;

/** The page without a first heading that only says the title again (a doc's file starts with it). */
export function pageOf(title: string, markdown: string): string {
	const text = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trimStart();
	const first = /^# +(.+?)\s*(?:\n|$)/.exec(text);
	return first && first[1]!.trim().toLowerCase() === title.trim().toLowerCase() ? text.slice(first[0].length).trimStart() : text;
}

export function makeDoc(deps: Pick<AppDeps, "rooms">, input: { workspaceId: string; runnerId: string; title: string; markdown: string; by: { id: string; name: string } }): Promise<string> {
	return deps.rooms.edit(docIds.workspace(input.workspaceId), input.runnerId, (ydoc) => {
		const meta = addDoc(ydoc, { title: input.title, by: input.by.name, byId: input.by.id });
		applyMarkdownToFragment(pageFragment(ydoc, meta.id), input.markdown, "api");
		return meta.id;
	});
}

/** Where the project's computer keeps the doc's file, once it wrote it; null when that takes too long. */
export async function docFileOf(deps: Pick<AppDeps, "links">, input: { workspaceId: string; runnerId: string; docId: string }, waitMs = FILE_WAIT_MS): Promise<string | null> {
	const until = Date.now() + waitMs;
	for (;;) {
		const file = (await readDocIndex(deps, input)).get(input.docId);
		if (file) return file;
		if (Date.now() >= until) return null;
		await new Promise((resolve) => setTimeout(resolve, FILE_POLL_MS));
	}
}
