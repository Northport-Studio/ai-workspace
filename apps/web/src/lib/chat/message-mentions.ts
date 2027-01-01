/**
 * A person's message as the feed draws it: its text cut into words and mention chips (`@file`, `@Person`, and each
 * `[[kind:target]](label)` reference the composer wrote as an `@label` chip), and the
 * chip row of what it was sent with, grouped by kind. A file already drawn in the text is not repeated in the row.
 */
import { fileMentionKey, groupMentions, mentionSegments, refOfFile, type MentionPerson } from "@yard/shared/chat";
import type { ChatContextRef } from "@yard/shared/contract";
import type { EntityRef } from "@yard/shared/entity";
import type { Reference } from "@yard/shared/doc";
import type { ChatMessagePart, MentionChipGroup } from "@yard/shared/ui";
import { showText } from "@yard/shared/ui/app/composer/tokens.ts";
import { mentionChipOf, personChip, type MentionChipProps } from "@yard/shared/ui/mention-chip.ts";
import { objectReferenceChip, objectReferenceHref, type ObjectChipPlace } from "./object-references.ts";

export interface MessageMentionOptions {
	people?: readonly MentionPerson[];
	/** Where a file opens in the app, or null when it is not one the chat knows. */
	fileHref?: (text: string) => string | null;
	/** The chip of a thing (its link and what its card reads); else drawn from its kind alone. */
	chip?: (ref: EntityRef, extra?: Partial<MentionChipProps>) => MentionChipProps;
	/** Entity keys the row leaves out: in a doc's chat, the doc itself. */
	skip?: readonly string[];
	/** The chip of a `[[kind:target]](label)` reference in the text; null leaves it as its label. */
	reference?: (ref: Reference) => MentionChipProps | null;
	/** Where the conversation is (org and project): a doc, a research or an object reference opens there. */
	place?: ObjectChipPlace;
}

/** Plain text with its references cut out as chips (or their labels, when there is no chip for one). */
function referenceParts(text: string, options: MessageMentionOptions, inline: Set<string>): ChatMessagePart[] {
	const { tokens } = showText(text);
	if (!tokens.length) return [{ text }];
	const chipOf = options.reference ?? ((ref: Reference) => referenceChipOf(ref, options));
	const parts: ChatMessagePart[] = [];
	let at = 0;
	for (const token of tokens) {
		if (token.from > at) parts.push({ text: text.slice(at, token.from) });
		const chip = chipOf(token.ref);
		if (chip) inline.add(`${token.ref.kind}:${token.ref.target}`);
		parts.push(chip ? { chip } : { text: token.ref.title || token.ref.target });
		at = token.to;
	}
	if (at < text.length) parts.push({ text: text.slice(at) });
	return parts;
}

/** A file's chip: a link the file card shows when the chat can open it. */
function fileChip(path: string, written: string, options: MessageMentionOptions): MentionChipProps {
	const href = options.fileHref?.(written) ?? (written !== path ? (options.fileHref?.(path) ?? null) : null);
	const ref = refOfFile(path);
	const make = options.chip ?? ((r: EntityRef, extra?: Partial<MentionChipProps>) => mentionChipOf(r, { ref: r, ...extra }));
	return make(ref, { href, file: !!href });
}

export function messageMentions(message: { text: string; context: readonly ChatContextRef[]; attachments: readonly string[] }, options: MessageMentionOptions = {}): { parts?: ChatMessagePart[]; groups: MentionChipGroup[] } {
	const segments = mentionSegments(message.text, { files: message.attachments, people: options.people });
	const inline = new Set<string>();
	const parts: ChatMessagePart[] = segments.flatMap((segment): ChatMessagePart[] => {
		if (segment.kind === "text") return referenceParts(segment.text, options, inline);
		if (segment.kind === "person") return [{ chip: personChip(segment) }];
		inline.add(fileMentionKey(segment.path));
		return [{ chip: fileChip(segment.path, segment.text.slice(1), options) }];
	});
	const groups = groupMentions(message.context, message.attachments, { skip: [...inline, ...(options.skip ?? [])] }).map((group) => ({
		id: group.id,
		label: group.label,
		chips: group.items.map((item) => (item.ref.kind === "file" ? fileChip(item.ref.id, item.ref.id, options) : (options.chip?.(item.ref) ?? mentionChipOf(item.ref, { ref: item.ref })))),
	}));
	return { parts: parts.some((part) => "chip" in part) ? parts : undefined, groups };
}

/**
 * A reference in an agent reply as a chip: a block (missing when `missing` says it is gone), a doc, a prototype, a
 * file or picture the chat can open, or a web address. Null leaves it as its label.
 */
export function referenceChipOf(ref: Reference, options: MessageMentionOptions & { missing?: (ref: EntityRef) => boolean }): MentionChipProps | null {
	const make = options.chip ?? ((r: EntityRef, extra?: Partial<MentionChipProps>) => mentionChipOf(r, { ref: r, ...extra }));
	const label = ref.title || ref.target;
	switch (ref.kind) {
		case "block": {
			const entity: EntityRef = { kind: "block", id: ref.target, label };
			return make(entity, options.missing?.(entity) ? { missing: true } : {});
		}
		case "doc":
		case "prototype": {
			const href = ref.kind === "doc" && options.place ? objectReferenceHref("doc", ref.target, options.place) : null;
			return make({ kind: ref.kind, id: ref.target, label }, href ? { href } : {});
		}
		// A research, and a registry object (`[[object:obj_…]]`), as the `#` pick or a doc wrote them.
		case "research":
		case "run":
		case "app":
			return options.place ? objectReferenceChip(ref, options.place) : null;
		case "object":
			return /^obj_[A-Za-z0-9_-]{1,124}$/.test(ref.target) ? { key: `object:${ref.target}`, kind: "object", kindLabel: "Object", icon: "box", label } : null;
		case "file":
		case "image": {
			const href = options.fileHref?.(ref.target) ?? null;
			const entity: EntityRef = { kind: "file", id: ref.target, label };
			return make(entity, { href, file: !!href, mono: ref.kind === "file", ...(ref.kind === "image" ? { icon: "image" } : {}) });
		}
		case "link":
			return /^https?:\/\//i.test(ref.target) ? make({ kind: "url", id: ref.target, label }, { href: ref.target, external: true }) : null;
		default:
			return null;
	}
}

/**
 * The two chip options an agent reply renders with (`referenceChip`, `objectChip`), the same in an item's
 * conversation and in Chat: without a place, object references stay as their labels.
 */
export function replyChips(place: ObjectChipPlace | null, fileHref?: (path: string) => string | null) {
	return {
		referenceChip: (ref: Reference) => referenceChipOf(ref, { fileHref, place: place ?? undefined }),
		objectChip: (ref: { kind: string; target: string; title?: string }) => (place ? objectReferenceChip(ref, { ...place, fileHref }) : null),
	};
}
