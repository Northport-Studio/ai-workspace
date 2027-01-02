/**
 * What a list of docs shows of each besides its name: how it opens, who made it, when it last changed and whether it is
 * research. One query each for the whole list, over what is kept already: the search index's text (`search_document`),
 * `doc_meta` and `research`; the people come from the project's own list of docs (`DocMeta.by`).
 */
import { docIds, docPageText, readDocs } from "@yard/shared/canvas";
import type { ObjectAuthor } from "@yard/shared/contract";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { docMeta, research, searchDocument, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { AGENT_AUTHOR } from "./make-doc.ts";

/** How much of a doc's Markdown its card gets. */
export const DOC_EXCERPT = 600;

export interface DocFacts {
	excerpt: string | null;
	author: ObjectAuthor | null;
	updatedAt: Date | null;
	research: boolean;
}

/** The start of a doc's Markdown, cut at a line where there is one. */
export function excerptOf(markdown: string): string {
	const text = markdown.trim();
	if (text.length <= DOC_EXCERPT) return text;
	const cut = text.slice(0, DOC_EXCERPT);
	const line = cut.lastIndexOf("\n");
	return (line > DOC_EXCERPT / 2 ? cut.slice(0, line) : cut).trimEnd();
}

/** The facts of `docs` (their ids) of one project, as `userId` may see them. */
export async function docFacts(deps: { db: Db; rooms: Pick<AppDeps["rooms"], "read"> }, input: { projectId: string; runnerId: string; userId: string; docs: string[] }): Promise<Map<string, DocFacts>> {
	const { db, rooms } = deps;
	const { projectId, docs } = input;
	const out = new Map<string, DocFacts>();
	if (!docs.length) return out;
	const keys = docs.map((id) => `doc:${id}`);
	const [texts, metas, filed] = await Promise.all([
		db
			.select({ key: searchDocument.entityKey, body: sql<string | null>`left(${searchDocument.body}, ${DOC_EXCERPT + 200})`, visibleTo: searchDocument.visibleTo })
			.from(searchDocument)
			.where(and(eq(searchDocument.workspaceId, projectId), inArray(searchDocument.entityKey, keys))),
		db.select({ id: docMeta.docId, sheet: docMeta.sheetId, updatedAt: docMeta.updatedAt }).from(docMeta).where(and(eq(docMeta.workspaceId, projectId), inArray(docMeta.docId, docs))),
		db.select({ id: research.docId, madeBy: research.madeBy }).from(research).where(and(eq(research.homeProjectId, projectId), inArray(research.docId, docs))),
	]);
	const text = new Map(texts.map((t) => [t.key.slice(4), t]));
	const meta = new Map(metas.map((m) => [m.id, m]));
	const made = new Map(filed.map((r) => [r.id, r.madeBy]));
	// Who made each, and the opening of a doc the index does not have yet (just made, or from before search).
	const listed = await rooms
		.read(docIds.workspace(projectId), input.runnerId, (doc) => new Map(readDocs(doc).map((d) => [d.id, { by: d.by, byId: d.byId, text: text.has(d.id) ? null : docPageText(doc, d.id) }])))
		.catch(() => new Map<string, { by?: string; byId?: string; text: string | null }>());
	const people = new Set<string>();
	for (const id of docs) {
		const by = listed.get(id)?.byId ?? made.get(id);
		if (by?.startsWith("usr_")) people.add(by);
	}
	const names = new Map((people.size ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, [...people])) : []).map((u) => [u.id, u.name]));
	for (const id of docs) {
		const own = listed.get(id);
		const indexed = text.get(id);
		// A doc of a sheet, or one kept to some people, is opened to be read: its card says only its name.
		const hidden = !!meta.get(id)?.sheet || !!(indexed?.visibleTo && !indexed.visibleTo.includes(input.userId));
		const agent = made.get(id);
		const person = own?.byId ?? (agent?.startsWith("usr_") ? agent : undefined);
		out.set(id, {
			excerpt: hidden ? null : excerptOf(indexed?.body ?? own?.text ?? ""),
			author: own?.byId?.startsWith(AGENT_AUTHOR)
				? { kind: "agent", id: null, name: own.by ?? "Agent" }
				: agent && !agent.startsWith("usr_")
					? { kind: "agent", id: null, name: agent }
					: person && names.has(person)
						? { kind: "person", id: person, name: names.get(person)! }
						: own?.by
							? { kind: "person", id: null, name: own.by }
							: null,
			updatedAt: meta.get(id)?.updatedAt ?? null,
			research: made.has(id),
		});
	}
	return out;
}
