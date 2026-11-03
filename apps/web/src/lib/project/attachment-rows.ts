/** What a project was given, as the Attached tab's table draws it. Plain logic, so it can be tested without a page. */
import type { AttachmentsSince, ContainerAttachment } from "@yard/shared/contract";
import { entityOfFlat, type EntityRef } from "@yard/shared/entity";
import type { AttachmentTableRow, WorkRef } from "@yard/shared/ui";
import { KEPT_AS_WORDS } from "@yard/shared/ui/draft/kept-as.ts";
import type { LinkedItemRef } from "#lib/container/project-page.ts";

interface Input {
	context: readonly { key: string; kind: string; title: string; via?: string; files: string[] }[];
	files: readonly ContainerAttachment[];
	since: AttachmentsSince | null;
	links: readonly { item: LinkedItemRef; title: string; closed: string }[];
	/** The doc the project was started from, when it is not among `links`: listed first in the Docs group. */
	sourceDoc?: { id: string; title: string } | null;
	/** A doc's address, for its row's link. */
	docHref?: (id: string) => string | null;
	/** Blocks it links from a board: copied into it, and an edit there can be sent back. */
	blocks?: readonly { id: string; type: string; title: string; sub?: string; sheetId?: string | null; edited?: boolean }[];
}

/** A manifest key (`<kind>:<id>[@repo…][@sheet]`) as the thing it names. */
function refOfKey(key: string, title: string): EntityRef {
	const colon = key.indexOf(":");
	const kind = key.slice(0, colon) as EntityRef["kind"];
	const rest = key.slice(colon + 1);
	const at = rest.lastIndexOf("@");
	const id = at > 0 ? rest.slice(0, at) : rest;
	return { kind, id, label: title };
}

function sinceOf(file: ContainerAttachment, since: AttachmentsSince | null): Pick<AttachmentTableRow, "since" | "sinceTone" | "update"> {
	if (file.keptAs === "link") return { since: "" };
	if (file.keptAs === "commit") return { since: "Same", sinceTone: "ok" };
	if (!file.originPath) return { since: "" };
	const found = since?.since.find((one) => one.id === file.id);
	if (!found) return { since: "" };
	if (found.originMissing) return { since: "Origin gone", sinceTone: "danger" };
	if (found.changed && found.localEdits) return { since: "Both changed", sinceTone: "warn", update: true };
	if (found.changed) return { since: "Changed", sinceTone: "warn", update: true };
	if (found.localEdits) return { since: "Edited here", sinceTone: "warn" };
	return { since: "Same" };
}

const KEPT_OPTIONS = [
	{ value: "live", label: KEPT_AS_WORDS.live },
	{ value: "copy", label: KEPT_AS_WORDS.copy },
	{ value: "link", label: KEPT_AS_WORDS.link },
];

/** The group the linked docs are drawn in, after what was given. */
export const DOCS_GROUP = "Docs";

const docRow = (id: string, title: string, href: string | null, sub?: string, since = ""): AttachmentTableRow => ({
	key: `link:doc:${id}`,
	...(href ? { href } : {}),
	ref: { kind: "doc", id, label: title },
	label: title,
	...(sub ? { sub } : {}),
	group: DOCS_GROUP,
	keptAs: KEPT_AS_WORDS.link,
	keptValue: "link",
	since,
	sinceTone: "muted",
	data: { "data-linked-item": `doc:${id}`, "data-attached-doc": id },
});

export function attachmentRows({ context, files, since, links, blocks = [], sourceDoc = null, docHref = () => null }: Input): AttachmentTableRow[] {
	const given = context.filter((entry) => !entry.key.startsWith("block:") && entry.files.length > 0);
	const keys = new Set(given.map((entry) => entry.key));
	const under = new Map<string | null, typeof given>();
	for (const entry of given) {
		const parent = entry.via && keys.has(entry.via) && entry.via !== entry.key ? entry.via : null;
		under.set(parent, [...(under.get(parent) ?? []), entry]);
	}
	const rows: AttachmentTableRow[] = blocks.map((block) => ({
		key: `block:${block.id}`,
		ref: { kind: "block", id: block.id, blockType: block.type, label: block.title, ...(block.sheetId !== undefined ? { scope: { sheetId: block.sheetId } } : {}) },
		label: block.title,
		...(block.sub ? { sub: block.sub } : {}),
		keptAs: KEPT_AS_WORDS.copy,
		keptValue: "copy",
		since: block.edited ? "Edited here" : "",
		...(block.edited ? { sinceTone: "warn" as const } : {}),
		data: { "data-context-block": block.id, "data-context-kind": block.type },
	}));
	const walk = (parent: string | null, depth: number) => {
		for (const entry of under.get(parent) ?? []) {
			rows.push({ key: entry.key, ref: refOfKey(entry.key, entry.title), label: entry.title, depth, sub: entry.files.join(", "), keptAs: KEPT_AS_WORDS.copy, keptValue: "copy", data: { "data-context-given": entry.key } });
			walk(entry.key, depth + 1);
		}
	};
	walk(null, 0);
	// Linked docs, the project's own first: one group, where the Docs tab used to list them.
	if (sourceDoc && !links.some(({ item }) => item.kind === "doc" && item.id === sourceDoc.id)) rows.push(docRow(sourceDoc.id, sourceDoc.title, docHref(sourceDoc.id), "Started from it"));
	for (const { item, title, closed } of links) if (item.kind === "doc") rows.push(docRow(item.id, title, docHref(item.id), undefined, closed));
	for (const file of files) {
		const kept = file.keptAs === "commit" && file.pinnedRef ? `At ${file.pinnedRef.slice(0, 7)}` : KEPT_AS_WORDS[file.keptAs];
		rows.push({
			key: `attachment:${file.id}`,
			ref: { kind: "file", id: file.originPath ?? file.path, label: file.name },
			label: file.name,
			sub: file.addedBecause ?? `Attached${file.attachedBy ? ` by ${file.attachedBy.name}` : ""}`,
			keptAs: kept,
			keptValue: file.keptAs,
			...(file.originPath && file.keptAs !== "commit" ? { keptOptions: KEPT_OPTIONS } : {}),
			...sinceOf(file, since),
			data: { "data-context-attachment": file.id },
		});
	}
	for (const { item, title, closed } of links) {
		if (item.kind === "doc") continue;
		const kind = item.kind === "research" ? "research" : item.kind;
		rows.push({ key: `link:${item.kind}:${item.id}`, ref: { kind, id: item.id, label: title }, label: title, keptAs: KEPT_AS_WORDS.link, keptValue: "link", since: closed, sinceTone: closed === "Closed" ? "muted" : closed ? "ok" : "muted", data: { "data-linked-item": `${item.kind}:${item.id}` } });
	}
	return rows;
}

/** A row's thing as a draft takes it. */
export function workRefOf(ref: EntityRef, label: string): WorkRef[] {
	if (ref.kind === "message") return [];
	if (ref.kind === "file") return [{ kind: "file", id: ref.id, path: ref.id, label }];
	if (ref.kind === "doc" || ref.kind === "project" || ref.kind === "prototype" || ref.kind === "research" || ref.kind === "canvas" || ref.kind === "monitor") return [{ kind: ref.kind, id: ref.id, label }];
	return entityOfFlat({ kind: ref.kind, id: ref.id }) ? [{ kind: "file", id: ref.id, path: ref.id, label }] : [];
}
