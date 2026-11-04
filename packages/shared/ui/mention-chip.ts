/**
 * A mention inside a chat message, drawn as a chip: a file, a doc, a block, a repository, a monitor or a person. The
 * same look as markup (agent replies are HTML) and as a component (`MentionChip`). Its data attributes say what it is,
 * so the feed shows the hover card for it: `data-mention-key` is the thing's entity key, `data-file-link` a file the
 * file card shows.
 */
import { entityKey, type EntityRef } from "../src/entity/index.ts";
import { ICONS, type IconName } from "./icons.ts";
import { resourceView } from "./resource/view.ts";

export interface MentionChipProps {
	/** The entity key of what it names, or `person:<id>`. */
	key: string;
	/** The entity kind (`doc`, `block`, `file`, …) or `person`. */
	kind: string;
	/** What it is, in a word: "Note", "Doc", "File". */
	kindLabel: string;
	icon: IconName;
	label: string;
	/** Where a click goes; null: the chip only shows its card. */
	href?: string | null;
	/** Opens in a new tab (a web address). */
	external?: boolean;
	/** A file the app opens: the feed's file card shows it, and it opens like any file link. */
	file?: boolean;
	/** What it names is gone. */
	missing?: boolean;
	/** The name is a path or a branch. */
	mono?: boolean;
	/** A person's colour, 1–6: the hue of their avatar. */
	hue?: number;
	/** What it names, carried on the chip (`data-mention-ref`) so its card can look it up. */
	ref?: EntityRef;
}

/** The chip of a reference, from its kind (the registry says its icon and what it is called). */
export function mentionChipOf(ref: EntityRef, extra: Partial<MentionChipProps> = {}): MentionChipProps {
	const view = resourceView(ref, ref.label);
	return { key: entityKey(ref), kind: ref.kind, kindLabel: ref.kind === "monitor" && ref.blockType ? monitorLabel(ref.blockType) : view.kindLabel, icon: view.icon, label: view.label, mono: view.mono, ...extra };
}

const MONITOR_LABELS: Record<string, string> = { flow: "Flow", cron: "Cron monitor", environment: "Environment", insight: "Insight board" };
const monitorLabel = (type: string) => MONITOR_LABELS[type] ?? "Monitor";

/** The same hue as the person's avatar (`avatarColor`). */
export function personHue(seed: string): number {
	let h = 0;
	for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
	return (h % 6) + 1;
}

/** A person named with `@Name`. */
export const personChip = (person: { id: string; name: string }): MentionChipProps => ({ key: `person:${person.id}`, kind: "person", kindLabel: "Person", icon: "user", label: person.name, hue: personHue(person.id) });

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What a screen reader says for the chip: "Note: Launch plan". */
export const mentionChipName = (p: Pick<MentionChipProps, "kindLabel" | "label" | "missing">): string => `${p.kindLabel}: ${p.label}${p.missing ? " (missing)" : ""}`;

/** The attributes of the chip, as `name → value` (`""` for a bare attribute). Shared by the markup and the component. */
export function mentionChipAttrs(p: MentionChipProps): Record<string, string> {
	const attrs: Record<string, string> = { class: "mention-chip", "data-mention": "", "data-mention-key": p.key, "data-mention-kind": p.kind, "aria-label": mentionChipName(p) };
	if (p.mono) attrs["data-mention-mono"] = "";
	if (p.missing) attrs["data-mention-missing"] = "";
	if (p.hue) attrs["data-mention-hue"] = String(p.hue);
	if (p.ref) attrs["data-mention-ref"] = JSON.stringify({ kind: p.ref.kind, id: p.ref.id, label: p.ref.label, ...(p.ref.blockType ? { blockType: p.ref.blockType } : {}), ...(p.ref.scope ? { scope: p.ref.scope } : {}) });
	if (p.href && !p.missing) {
		attrs.href = p.href;
		if (p.file) attrs["data-file-link"] = "";
		if (p.external) Object.assign(attrs, { target: "_blank", rel: "noopener noreferrer" });
	} else {
		Object.assign(attrs, { role: "button", tabindex: "0" });
	}
	return attrs;
}

/** The glyph, as markup (the same drawing as `<Icon>`). */
export function mentionIcon(icon: IconName, size = 14): string {
	return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${(1.5 * 24) / size}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[icon] ?? ICONS.file}</svg>`;
}

/** The chip as markup, for text rendered to HTML (agent replies). */
export function mentionChipHtml(p: MentionChipProps): string {
	const attrs = mentionChipAttrs(p);
	const tag = attrs.href ? "a" : "span";
	const list = Object.entries(attrs)
		.map(([name, value]) => (value === "" ? name : `${name}="${escape(value)}"`))
		.join(" ");
	const text = p.kind === "person" ? `@${p.label}` : p.label;
	return `<${tag} ${list}>${p.kind === "person" ? "" : mentionIcon(p.icon)}<span class="mention-chip-text">${escape(text)}</span></${tag}>`;
}
