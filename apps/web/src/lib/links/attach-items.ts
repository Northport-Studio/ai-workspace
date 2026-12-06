/**
 * What the attach picker offers: everything under Resources (the same list `@` offers), and the place's own things
 * (a plan's tasks and cycles), each as an `AttachItem` keyed by its entity key. Plain functions.
 */
import { entityKey, entityKindOf, entityOfFlat } from "@yard/shared/entity";
import type { AttachItem, IconName } from "@yard/shared/ui";
import type { ResourceMention } from "#lib/chat/mentionables.ts";

/** Resources as attach items; a ref that is not an entity is left out. */
export function resourceItems(resources: readonly ResourceMention[]): AttachItem[] {
	return resources.flatMap((mention): AttachItem[] => {
		const entity = entityOfFlat(mention.ref);
		if (!entity) return [];
		const kind = entityKindOf(entity.kind);
		return [{ key: entityKey(entity), title: mention.label, label: kind?.label ?? entity.kind, icon: (mention.icon ?? kind?.icon ?? "dot") as IconName, group: mention.group }];
	});
}

/** Things of one kind (`task`, `cycle`) as attach items under `group`. */
export function kindItems(kind: string, group: string, things: readonly { id: string; title: string }[]): AttachItem[] {
	const known = entityKindOf(kind);
	return things.map((thing) => ({ key: `${kind}:${thing.id}`, title: thing.title, label: known?.label ?? kind, icon: (known?.icon ?? "dot") as IconName, group }));
}

/**
 * The place's own things first, then the rest, each listed once, without `self` (a thing is not attached to itself).
 */
export function attachItems(own: readonly AttachItem[], rest: readonly AttachItem[], self?: string): AttachItem[] {
	const seen = new Set<string>(self ? [self] : []);
	const out: AttachItem[] = [];
	for (const item of [...own, ...rest]) {
		if (seen.has(item.key)) continue;
		seen.add(item.key);
		out.push(item);
	}
	return out;
}

/** A title for each key the items know, for the Linked panel's rows. */
export const titleIn =
	(items: readonly AttachItem[]) =>
	(key: string): string | undefined =>
		items.find((item) => item.key === key)?.title;
