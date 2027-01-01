/**
 * The references a `#` (or `@`) pick writes into a message that are not doc references: an item
 * (`[[item:SHED-41]](Fix the door)`), a run, a hosted app, an automation and a research example (`[[run:run_…]]`,
 * `[[app:…]]`, `[[automation:…]]`, `[[example:…]]`). `readReference` (doc references) does not read these, so the
 * markdown's reference rule asks `readObjectReference` after it. `objectReferenceChip` draws any of them, and the doc
 * kinds a pick writes too (a doc, a research, a file), as a mention chip whose key (`item:SHED-41`, `run:run_…`) the
 * hover preview (`RefHover`) opens. Links to a research example in a reply are found by `exampleMentions`. Pure.
 */
import type { IconName } from "@yard/shared/ui";
import type { MentionChipProps } from "@yard/shared/ui/mention-chip.ts";
import { kindIcon } from "#lib/shell/chip/objects.ts";

/**
 * The kinds this reader reads: those the doc references do not know, and the registry's doc, research, file,
 * prototype and canvas by their registry id (`objectRef` writes `<kind>:<refId>`), which a doc reference only takes
 * in its own id shape. The markdown asks it only when `readReference` did not read the text.
 */
export const OBJECT_REFERENCE_KINDS = ["item", "run", "app", "automation", "example", "doc", "research", "file", "prototype", "canvas"] as const;
export type ObjectReferenceKind = (typeof OBJECT_REFERENCE_KINDS)[number];

export interface ObjectReference {
	kind: ObjectReferenceKind;
	target: string;
	title: string;
}

const OPEN = /^\[\[([a-z]+):([A-Za-z0-9][A-Za-z0-9_.:-]{0,127})\]\]\(/;
const isKind = (kind: string): kind is ObjectReferenceKind => (OBJECT_REFERENCE_KINDS as readonly string[]).includes(kind);

/** `[[kind:target]](label)` at the start of `source`, for an object kind; null for anything else. */
export function readObjectReference(source: string): { ref: ObjectReference; length: number } | null {
	const open = OPEN.exec(source);
	if (!open || !isKind(open[1]!)) return null;
	let label = "";
	let depth = 0;
	let at = open[0].length;
	for (; ; at++) {
		const c = source[at];
		if (c === undefined || c === "\n") return null;
		const next = source[at + 1];
		if (c === "\\" && (next === "\\" || next === "(" || next === ")")) {
			label += next;
			at++;
		} else if (c === "(") {
			depth++;
			label += c;
		} else if (c === ")") {
			if (depth === 0) break;
			depth--;
			label += c;
		} else label += c;
	}
	return { ref: { kind: open[1] as ObjectReferenceKind, target: open[2]!, title: label.replace(/\s+/g, " ").trim() }, length: at + 1 };
}

/** Where the chips of a conversation open: its org and project (the project's key, or `all`). */
export interface ObjectChipPlace {
	org: string;
	scope?: string | null;
	/** Where a file opens in the app (the conversation's own file links); else the Files app by path. */
	fileHref?: (path: string) => string | null;
}

const KIND_LABEL: Record<string, string> = { item: "Item", run: "Run", app: "App", automation: "Automation", example: "Research example", research: "Research", doc: "Doc", file: "File", prototype: "Prototype", canvas: "Canvas" };
const ICON: Record<string, IconName> = { example: "box", research: "search" };
const ITEM_KEY = /^[A-Za-z][A-Za-z0-9]{1,9}-\d{1,9}$/;

/** The address of an object a chip names, on the route contract (`/[org]/[scope]/<app>/<id>`). */
export function objectReferenceHref(kind: string, target: string, place: ObjectChipPlace): string | null {
	const enc = encodeURIComponent;
	const scope = enc(place.scope || "all");
	const base = `/${enc(place.org)}/${scope}`;
	switch (kind) {
		case "item":
			return ITEM_KEY.test(target) ? `/${enc(place.org)}/${enc(place.scope || target.split("-")[0]!)}/items/${enc(target)}` : null;
		case "run":
			return `${base}/runs/${enc(target)}`;
		case "app":
			return `${base}/apps/${enc(target)}`;
		case "automation":
			return `${base}/automations/${enc(target)}`;
		case "example":
			return `${base}/docs/research/examples/${enc(target)}`;
		case "research":
		case "doc":
			return `${base}/docs/${enc(target)}`;
		case "prototype":
			return `${base}/prototypes/${enc(target)}`;
		case "canvas":
			return `${base}/canvas/${enc(target)}`;
		case "file":
			return place.fileHref?.(target) ?? `${base}/files/${target.split("/").map(enc).join("/")}`;
		default:
			return null;
	}
}

/**
 * The chip of an object a message names: its kind's icon and word, its label (an item's key when it has none), and
 * where it opens. Its key is `<kind>:<target>`, the key the hover preview reads.
 */
export function objectReferenceChip(ref: { kind: string; target: string; title?: string }, place: ObjectChipPlace): MentionChipProps {
	const label = ref.title?.trim() || ref.target;
	const href = objectReferenceHref(ref.kind, ref.target, place);
	const file = ref.kind === "file";
	return {
		key: `${ref.kind}:${ref.target}`,
		kind: ref.kind,
		kindLabel: KIND_LABEL[ref.kind] ?? "Object",
		icon: ICON[ref.kind] ?? kindIcon(ref.kind),
		label,
		...(href ? { href } : {}),
		...(file ? { mono: true, file: !!place.fileHref?.(ref.target) } : {}),
	};
}

const EXAMPLE_LINK = /\/docs\/research\/examples\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})(?![A-Za-z0-9_-])/g;
const EXAMPLE_REF = /\[\[example:/g;

/**
 * The research examples a reply names, in the order it names them, each once: a link to an example's page
 * (`…/docs/research/examples/<id>`) or an `[[example:<id>]](Title)` reference. The reply shows a card for each.
 */
export function exampleMentions(text: string): { id: string; title: string | null }[] {
	const found = new Map<string, { id: string; title: string | null; at: number }>();
	// The label is read as the markdown reads it, so a title with brackets in it (`Bracket (STL)`) is found too.
	for (const m of text.matchAll(EXAMPLE_REF)) {
		const ref = readObjectReference(text.slice(m.index))?.ref;
		if (ref && !found.has(ref.target)) found.set(ref.target, { id: ref.target, title: ref.title || null, at: m.index });
	}
	for (const m of text.matchAll(EXAMPLE_LINK)) if (!found.has(m[1]!)) found.set(m[1]!, { id: m[1]!, title: null, at: m.index });
	return [...found.values()].sort((a, b) => a.at - b.at).map(({ id, title }) => ({ id, title }));
}
