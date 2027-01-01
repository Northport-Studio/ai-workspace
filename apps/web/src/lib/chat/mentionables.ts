/**
 * What `@` offers besides files, in a chat's composer and in the start box: everything the sidebar lists under
 * Resources (docs, prototypes, sheets, repositories, research), each as the same ref a drag of its row carries, so a
 * mention and a drop put the same thing in the context. Plain functions over the sidebar's rows.
 */
import { writeReference, type Reference, type ReferenceKind } from "@yard/shared/doc";
import type { ComposerRef, IconName, NavDoc, WorkRef } from "@yard/shared/ui";
import type { NavItemId } from "#lib/workspace/nav-tree.svelte.ts";

/** A thing `@` offers, with the ref it adds. */
export interface ResourceMention extends ComposerRef {
	ref: WorkRef;
}

/** The folders of Resources, as the sidebar names and draws them. */
export const RESOURCE_FOLDERS: Record<NavItemId, { label: string; icon: IconName }> = {
	docs: { label: "Docs", icon: "file-text" },
	prototypes: { label: "Prototypes", icon: "monitor" },
	repos: { label: "Repos", icon: "book-marked" },
	research: { label: "Research", icon: "search" },
};

/** What a sidebar row stands for, as a chip and on a drag: its own ref, else one made from its kind and id. */
export function refOfRow(item: NavDoc): WorkRef {
	if (item.ref) return item.ref;
	const kind = (item.kind ?? "doc") as WorkRef["kind"];
	// A prototype is a block of the document it is kept in.
	return { kind, id: item.id, label: item.title, ...(kind === "prototype" ? { sheetId: item.sheetId ?? null } : {}) };
}

/** The kinds a message can name inline, as a `[[kind:id]](Label)` reference. */
const INLINE_KINDS: Partial<Record<WorkRef["kind"], ReferenceKind>> = { doc: "doc", prototype: "prototype", project: "project", research: "research", canvas: "canvas", block: "block", conversation: "conversation" };

/**
 * The reference a mention writes into the text, so the message itself says what it points at (agents read it, the
 * feed draws it as a chip). None for a kind the markdown has no form for, or an id it does not take.
 */
export function referenceOfRef(ref: Pick<WorkRef, "kind" | "id" | "label">): Reference | undefined {
	const kind = INLINE_KINDS[ref.kind];
	if (!kind) return undefined;
	const reference: Reference = { kind, target: ref.id, title: ref.label };
	return writeReference(reference) ? reference : undefined;
}

/** One key per thing, whatever list it comes from: `doc:<id>`, `repo:<repoId>`. */
export const mentionKey = (ref: Pick<WorkRef, "kind" | "id" | "repoId">): string => `${ref.kind}:${ref.kind === "repo" ? (ref.repoId ?? ref.id) : ref.id}`;

export interface ResourceSource {
	/** The rows of each folder (`SidebarState.kinds`). */
	kinds: Readonly<Record<NavItemId, readonly NavDoc[]>>;
	/** The folders in the person's order (`SidebarState.folders`); the others are left out, as the sidebar does. */
	folders: readonly NavItemId[];
	/** What the person opened last, when the caller knows it: listed after the place's own, before the folders. */
	recent?: readonly NavDoc[];
}

export interface ResourceMentionOptions {
	/** The place's own things, listed first (a doc page's docs, the blocks of the canvas on screen). */
	first?: readonly ResourceMention[];
	/** Keys (`mentionKey`) never offered: the chat's own room, a doc's chat its doc. */
	skip?: Iterable<string>;
}

/**
 * Everything under Resources as `@` entries: the place's own first, then Recent, then each folder in the sidebar's
 * order. Archived rows are left out, and each thing is listed once.
 */
export function resourceMentions(source: ResourceSource | null | undefined, options: ResourceMentionOptions = {}): ResourceMention[] {
	const seen = new Set<string>(options.skip ?? []);
	const out: ResourceMention[] = [];
	const push = (entry: ResourceMention) => {
		const key = mentionKey(entry.ref);
		if (seen.has(key)) return;
		seen.add(key);
		out.push({ ...entry, id: key, reference: entry.reference ?? referenceOfRef(entry.ref) });
	};
	for (const entry of options.first ?? []) push(entry);
	if (!source) return out;
	// Which folder each row is in, for its group and icon, in the person's order.
	const rows: { item: NavDoc; folder: NavItemId }[] = [];
	const folderOf = new Map<string, NavItemId>();
	for (const folder of source.folders) {
		for (const item of source.kinds[folder] ?? []) {
			if (item.archived) continue;
			const key = mentionKey(refOfRow(item));
			if (folderOf.has(key)) continue;
			folderOf.set(key, folder);
			rows.push({ item, folder });
		}
	}
	const entry = (item: NavDoc, folder: NavItemId): ResourceMention => {
		const ref = refOfRow(item);
		const label = item.title || ref.label || "Untitled";
		return { id: mentionKey(ref), label, group: RESOURCE_FOLDERS[folder].label, icon: RESOURCE_FOLDERS[folder].icon, ref: { ...ref, label } };
	};
	for (const item of source.recent ?? []) {
		const folder = folderOf.get(mentionKey(refOfRow(item)));
		if (folder && !item.archived) push(entry(item, folder));
	}
	for (const { item, folder } of rows) push(entry(item, folder));
	return out;
}

/** By the kind's name after the mod's id (`<mod>.clip`), so a renamed copy of the Studio shows the same icons. */
const STUDIO_ICONS: Record<string, IconName> = { clip: "film", phrase: "mic", template: "copy", video: "film" };

/**
 * The Studio's assets as `@` entries, group "Studio": each an `entity` ref, so the agent can link it to the project
 * (`studio.link`) and the project's Uses from Studio lists it.
 */
export const studioMentions = (assets: readonly { id: string; kind: string; title: string }[]): ResourceMention[] =>
	assets.map((a) => ({ id: `entity:${a.id}`, label: a.title, group: "Studio", icon: STUDIO_ICONS[a.kind.slice(a.kind.indexOf(".") + 1)] ?? "film", ref: { kind: "entity", id: a.id, label: a.title } }));
