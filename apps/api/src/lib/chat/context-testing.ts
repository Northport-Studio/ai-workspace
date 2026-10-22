/**
 * Tests' way to a turn's context: documents (one per sheet, `null` the workspace's own or a project's) read by the
 * same host, resolver and manifest the engine uses (`turnContext`).
 */
import { readBlocks } from "@yard/shared/canvas";
import { entityOfPath, type EntityRef, type Given } from "@yard/shared/entity";
import type * as Y from "yjs";
import { pinnedOf, turnContext, type PinnedElsewhere } from "./context.ts";
import { DocsHost, snapshotOf } from "./context-host.ts";

export interface ContextOfOptions {
	home?: string | null;
	picked?: string[];
	/** Nothing picked reads everything (a project, or an account set to the whole workspace) rather than the pins. */
	everything?: boolean;
	excludedPins?: string[];
	/** A project's document: everything is read, and its page's left-out pins count. */
	project?: boolean;
	/** What is pinned on the other sheets is given too. */
	elsewhere?: boolean;
	extra?: (EntityRef | Given)[];
	/** Files given by their paths, read as the things they are. */
	paths?: string[];
	names?: Record<string, string>;
	repos?: { repoId: string; slug: string }[];
	repoPath?: (slug: string) => string | null;
}

export async function contextOf(sheets: Map<string | null, Y.Doc>, options: ContextOfOptions = {}) {
	const home = options.home ?? null;
	const name = (id: string | null) => (id ? (options.names?.[id] ?? id) : "Canvas");
	const host = new DocsHost((id) => {
		const doc = sheets.get(id);
		return doc ? snapshotOf(doc, { sheetId: id, prefix: id ? `sheets/${id}/` : "", name: name(id) }) : null;
	}, { home, docSheets: [home], repos: options.repos ?? [] });
	const snap = await host.sheet(home);
	const blocks = snap ? [...snap.blocks.values()] : [];
	const elsewhere: PinnedElsewhere[] = [];
	if (options.elsewhere)
		for (const [id, doc] of sheets) if (id !== home) elsewhere.push({ sheetId: id, sheet: name(id), prefix: id ? `sheets/${id}/` : "", pins: pinnedOf(readBlocks(doc)).map(({ block, members }) => ({ block, noteText: null, members: members.map((m) => ({ block: m, noteText: null })) })) });
	const excludedPins = [...(options.project ? (snap?.excludedPins ?? []) : []), ...(options.excludedPins ?? [])];
	const lookup = await host.lookup();
	const extra = [...(options.extra ?? []), ...(options.paths ?? []).map((path) => entityOfPath(path, lookup))];
	return turnContext(host, { home: { sheetId: home, blocks }, picked: options.picked ?? [], everything: options.everything ?? !!options.project, excludedPins, elsewhere, extra }, options.repoPath ?? ((slug) => `repos/${slug}`));
}

/** One document as the workspace's own. */
export const one = (doc: Y.Doc) => new Map<string | null, Y.Doc>([[null, doc]]);

/** Whether the manifest names a block. */
export const told = (lines: string[]) => (id: string) => lines.some((line) => line.includes(`[block ${id}]`));
