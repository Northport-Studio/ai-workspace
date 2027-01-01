/**
 * `container.links` (workspace block ids) and `container.linked_items` (`ProjectLink[]`) → one `item.links`. Reads a
 * bare array of either (or both mixed), the container row's two columns as `{links, linkedItems}`, or `{v:1,…}`.
 * Duplicates are dropped, first one kept.
 */
import { z } from "zod";
import { ProjectLink } from "../contract/agent.ts";
import { NormalizeError, isRecord, parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "links";

export type ItemLinksV1 = V1<{ blocks: string[]; items: ProjectLink[] }>;

const Body = z.object({ blocks: z.array(z.string().min(1)), items: z.array(ProjectLink) });
const Legacy = z.object({ links: z.array(z.string().min(1)).nullish(), linkedItems: z.array(ProjectLink).nullish() });

function dedupe(blocks: string[], items: ProjectLink[]): ItemLinksV1 {
	const seen = new Set<string>();
	return {
		v: 1,
		blocks: [...new Set(blocks)],
		items: items.filter((i) => {
			const key = `${i.kind}:${i.id}`;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		}),
	};
}

export function normalizeLinks(x: unknown): ItemLinksV1 {
	const { version, body } = unwrap(SHAPE, x);
	if (version === 1) {
		const b = parseWith(SHAPE, Body, body);
		return dedupe(b.blocks, b.items);
	}
	if (body === null || body === undefined) return { v: 1, blocks: [], items: [] };
	if (Array.isArray(body)) {
		const blocks: string[] = [];
		const items: ProjectLink[] = [];
		body.forEach((entry, i) => {
			if (typeof entry === "string") {
				if (entry.length === 0) throw new NormalizeError(SHAPE, `empty block id at ${i}`);
				blocks.push(entry);
			} else items.push(parseWith(SHAPE, ProjectLink, entry));
		});
		return dedupe(blocks, items);
	}
	if (isRecord(body)) {
		const b = parseWith(SHAPE, Legacy, body);
		return dedupe(b.links ?? [], b.linkedItems ?? []);
	}
	throw new NormalizeError(SHAPE, "not an array or object");
}
