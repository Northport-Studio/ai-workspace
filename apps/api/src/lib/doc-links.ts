import { docPageText, parseDocId, readDocs } from "@yard/shared/canvas";
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import type { AppDeps } from "../deps.ts";
import { dropLinksOf, syncLinks } from "./links.ts";

/** How long a doc's writing must pause before its links (and its search text) are written. */
export const DOC_LINKS_MS = 2_000;

/** A doc's page text, as it was last saved: the search index (`search.ts`) reads it from here. */
export type DocTextListener = (db: AppDeps["db"], input: { workspaceId: string; docId: string; title: string; text: string; runnerId: string }) => Promise<void> | void;

/** Who else reads a doc's text once its writing pauses (the search index). */
export const docTextListeners: DocTextListener[] = [];

/**
 * Writes the links a workspace's docs make (`doc:<id>` → what each page references), once their writing pauses: a
 * reference added is a link, one removed is gone. A doc deleted drops what it wrote.
 */
export function registerDocLinkWriter(deps: Pick<AppDeps, "db" | "rooms">, listeners: DocTextListener[]): { flush(docId: string, runnerId: string): Promise<void> } {
	const pending = new Map<string, ReturnType<typeof setTimeout>>();
	const known = new Map<string, Set<string>>();

	const flush = async (roomId: string, runnerId: string) => {
		const ref = parseDocId(roomId);
		if (!ref || ref.container) return;
		const pages = await deps.rooms.read(roomId, runnerId, (doc) => readDocs(doc).map((meta) => ({ id: meta.id, title: meta.title ?? "", text: docPageText(doc, meta.id) })));
		const now = new Set(pages.map((page) => page.id));
		for (const gone of known.get(roomId) ?? []) if (!now.has(gone)) await dropLinksOf(deps.db, ref.workspaceId, `doc:${gone}`);
		known.set(roomId, now);
		for (const page of pages) {
			const key = `doc:${page.id}`;
			const targets = referencesOfMarkdown(page.text).map((r) => ({ key: entityKey(r) }));
			await syncLinks(deps.db, { workspaceId: ref.workspaceId, originKey: key, fromKey: key, targets });
			for (const listener of listeners) await listener(deps.db, { workspaceId: ref.workspaceId, docId: page.id, title: page.title, text: page.text, runnerId });
		}
	};

	deps.rooms.changed.push((roomId, runnerId) => {
		const ref = parseDocId(roomId);
		if (!ref || ref.container) return;
		clearTimeout(pending.get(roomId));
		const timer = setTimeout(() => {
			pending.delete(roomId);
			void flush(roomId, runnerId).catch((err) => console.error(JSON.stringify({ tag: "doc_links_failed", roomId, error: String(err instanceof Error ? err.message : err) })));
		}, DOC_LINKS_MS);
		timer.unref?.();
		pending.set(roomId, timer);
	});
	return { flush };
}
