/**
 * Kinds kept in the entity store (a mod's `jira.issue`, or a core kind with no table of its own). Registering one
 * gives it every part a surface reads: found by search through its `Title`, listed in Everything, dragged as
 * context, where it becomes a Markdown file written from its components (`entityContextMarkdown`).
 */
import type { ModEntityKindDef } from "../contract/mod.ts";
import { linked } from "./becomes.ts";
import { componentType } from "./components.ts";
import { registerEntityKind, type InPlaceView, type KeptAs, type KindKey } from "./kinds.ts";
import type { EntityKind } from "./ref.ts";
export { MOD_KIND_PATTERN } from "./ref.ts";

export interface ModKindInput {
	kind: string;
	label: string;
	icon?: string;
	/** May be given as context: true unless the mod says so (its `Context` component can still turn one off). */
	contextual?: boolean;
	/** How it is kept when attached, the default first: link or copy unless the mod says so. */
	keptAs?: readonly KeptAs[];
	/** The kinds it takes when one is dropped on it: none unless the mod says so. */
	accepts?: readonly string[];
	/** How it opens over the pane it was clicked in; left out, on its own page. */
	inPlace?: InPlaceView;
}

/** A kind's name as a label when the mod gives none: `jira.epic-link` is "Epic link". */
export const humanizeKind = (kind: string): string => {
	const name = kind.split(".").pop() ?? kind;
	return name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, " ");
};

/**
 * A kind as a mod's manifest declares it (`entities`, in full: `modEntityKindDef`), as the registry takes it. What it
 * leaves out: its name as the label, the mod's own icon. The API and the web app both register from this.
 */
export function modKindInput(kind: string, def: ModEntityKindDef, modIcon?: string | null): ModKindInput & { components: string[] } {
	return {
		kind,
		components: def.components,
		label: def.label ?? humanizeKind(kind),
		icon: def.icon ?? modIcon ?? undefined,
		contextual: def.contextual,
		...(def.keptAs ? { keptAs: def.keptAs } : {}),
		...(def.accepts.length ? { accepts: def.accepts } : {}),
		...(def.inPlace ? { inPlace: def.inPlace } : {}),
	};
}

/** Registers a store kind with the registry. Returns the undo. */
export function registerModKind(input: ModKindInput): () => void {
	return registerEntityKind({
		kind: input.kind as KindKey,
		label: input.label,
		icon: input.icon ?? "box",
		accepts: (input.accepts ?? []) as EntityKind[],
		contextual: input.contextual ?? true,
		keptAs: input.keptAs ?? ["link", "copy"],
		...(input.inPlace ? { inPlace: input.inPlace } : {}),
		files: () => [],
		children: () => [],
		// The host reads the store as the person asking (`visible_to`), and writes the file.
		generate: (ref, host) => host.entity?.(ref) ?? null,
		becomes: linked,
	});
}

/** What an entity is, for `entityContextMarkdown`: its components as the reader may see them. */
export interface ContextEntity {
	id: string;
	kind: string;
	components: Record<string, { data: unknown }>;
}

/**
 * An entity as the Markdown file an agent reads: its title, body and the rest of its components as YAML-ish
 * lines. A component type marked `personal`, and fields its `PersonalData` lists, are left out unless allowed: in
 * every chat (`allowed`), or in the chat that reads it (`allowedIn`, by `chat`).
 */
export function entityContextMarkdown(entity: ContextEntity, at: { chat?: string | null } = {}): string {
	const personal = entity.components.PersonalData?.data as { fields?: string[]; allowed?: string[]; allowedIn?: { chat: string; fields: string[] }[] } | undefined;
	const allowed = new Set([...(personal?.allowed ?? []), ...(at.chat ? (personal?.allowedIn ?? []).filter((one) => one.chat === at.chat).flatMap((one) => one.fields) : [])]);
	const hidden = new Set((personal?.fields ?? []).filter((field) => !allowed.has(field)));
	const title = (entity.components.Title?.data as { text?: string } | undefined)?.text ?? entity.id;
	const lines = [`# ${title}`, "", `Kind: ${entity.kind} · Id: ${entity.id}`];
	const fields: string[] = [];
	let withheld = 0;
	for (const [type, component] of Object.entries(entity.components).sort(([a], [b]) => a.localeCompare(b))) {
		if (type === "Title" || type === "Text" || type === "PersonalData") continue;
		if (componentType(type)?.personal) {
			withheld++;
			continue;
		}
		const data = component.data;
		if (data && typeof data === "object" && !Array.isArray(data)) {
			for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
				if (hidden.has(`${type}.${field}`)) {
					withheld++;
					continue;
				}
				if (value === undefined || value === null) continue;
				fields.push(`- ${type}.${field}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
			}
		} else fields.push(`- ${type}: ${JSON.stringify(data)}`);
	}
	if (fields.length) lines.push("", ...fields);
	const text = (entity.components.Text?.data as { markdown?: string } | undefined)?.markdown;
	if (text && !hidden.has("Text.markdown")) lines.push("", text);
	else if (text) withheld++;
	if (withheld) lines.push("", `(${withheld} personal field${withheld === 1 ? "" : "s"} withheld until someone allows them for this chat.)`);
	return `${lines.join("\n")}\n`;
}
